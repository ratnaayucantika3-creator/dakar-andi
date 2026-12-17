-- ============================================================================
-- MIGRATION SQL UNTUK CLOUDFLARE PAGES + SUPABASE (ONE BSM HRIS & PKWT)
-- Jalankan 1x di Supabase Dashboard -> SQL Editor (aman dijalankan ulang / idempoten)
-- ============================================================================

-- 1. Pastikan kolom min_manpower tersedia di tabel offices
ALTER TABLE public.offices
  ADD COLUMN IF NOT EXISTS min_manpower INTEGER NOT NULL DEFAULT 0;

-- 2. Pastikan no_ktp tidak memiliki constraint UNIQUE lama (karena karyawan keluar bisa masuk lagi)
ALTER TABLE public.employees
  DROP CONSTRAINT IF EXISTS employees_no_ktp_key;

-- 3. Tabel master jabatan (positions)
CREATE TABLE IF NOT EXISTS public.positions (
  id            SERIAL PRIMARY KEY,
  nama_jabatan  VARCHAR(120) NOT NULL UNIQUE,
  departemen    VARCHAR(80)  NOT NULL DEFAULT 'Operasional',
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- 4. Tabel master agama (religions)
CREATE TABLE IF NOT EXISTS public.religions (
  id            SERIAL PRIMARY KEY,
  nama_agama    VARCHAR(60)  NOT NULL UNIQUE,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- 5. Tabel pengguna (users)
CREATE TABLE IF NOT EXISTS public.users (
  id            SERIAL PRIMARY KEY,
  email         VARCHAR(160) NOT NULL UNIQUE,
  name          VARCHAR(140) NOT NULL,
  avatar_url    TEXT         NOT NULL DEFAULT '',
  password_hash TEXT         NOT NULL DEFAULT '',
  auth_provider VARCHAR(20)  NOT NULL DEFAULT 'email' CHECK (auth_provider IN ('google', 'email')),
  google_sub    VARCHAR(120) NOT NULL DEFAULT '',
  role          VARCHAR(20)  NOT NULL DEFAULT 'admin' CHECK (role IN ('master', 'admin')),
  status        VARCHAR(20)  NOT NULL DEFAULT 'pending' CHECK (status IN ('active', 'pending', 'disabled')),
  approved_by   VARCHAR(140) NOT NULL DEFAULT '',
  approved_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- 6. Tabel sesi login (sessions)
CREATE TABLE IF NOT EXISTS public.sessions (
  token         VARCHAR(128) PRIMARY KEY,
  user_id       INTEGER      NOT NULL REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE,
  expires_at    TIMESTAMPTZ  NOT NULL,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON public.sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON public.sessions(expires_at);

-- 7. Seed default positions & gabungkan jabatan yang sudah ada di tabel employees
INSERT INTO public.positions (nama_jabatan, departemen)
VALUES
  ('AO Dana', 'Operasional'),
  ('AO Remidial', 'Operasional'),
  ('AO Kredit', 'Operasional'),
  ('Analis Kredit dan Apraisal', 'Operasional'),
  ('Analis Kredit', 'Operasional'),
  ('Customer Service', 'Operasional'),
  ('Teller', 'Operasional')
ON CONFLICT (nama_jabatan) DO NOTHING;

INSERT INTO public.positions (nama_jabatan, departemen)
SELECT DISTINCT TRIM(jabatan), 'Operasional'
FROM public.employees
WHERE jabatan IS NOT NULL AND TRIM(jabatan) <> ''
ON CONFLICT (nama_jabatan) DO NOTHING;

-- 8. Seed default religions
INSERT INTO public.religions (nama_agama)
VALUES
  ('Islam'),
  ('Kristen'),
  ('Budha'),
  ('Hindu'),
  ('Kristen Protestan'),
  ('Konghucu'),
  ('Katholik')
ON CONFLICT (nama_agama) DO NOTHING;

-- 9. Sinkronkan sequence ID agar INSERT baru tidak bentrok dengan data yang sudah di-import
SELECT setval(pg_get_serial_sequence('public.offices', 'id'), COALESCE((SELECT MAX(id) FROM public.offices), 1), true);
SELECT setval(pg_get_serial_sequence('public.employees', 'id'), COALESCE((SELECT MAX(id) FROM public.employees), 1), true);
SELECT setval(pg_get_serial_sequence('public.pkwt_contracts', 'id'), COALESCE((SELECT MAX(id) FROM public.pkwt_contracts), 1), true);
SELECT setval(pg_get_serial_sequence('public.resignations', 'id'), COALESCE((SELECT MAX(id) FROM public.resignations), 1), true);
SELECT setval(pg_get_serial_sequence('public.resignation_history', 'id'), COALESCE((SELECT MAX(id) FROM public.resignation_history), 1), true);
SELECT setval(pg_get_serial_sequence('public.activity_logs', 'id'), COALESCE((SELECT MAX(id) FROM public.activity_logs), 1), true);
SELECT setval(pg_get_serial_sequence('public.positions', 'id'), COALESCE((SELECT MAX(id) FROM public.positions), 1), true);
SELECT setval(pg_get_serial_sequence('public.religions', 'id'), COALESCE((SELECT MAX(id) FROM public.religions), 1), true);
SELECT setval(pg_get_serial_sequence('public.users', 'id'), COALESCE((SELECT MAX(id) FROM public.users), 1), true);

-- 10. Izin akses khusus untuk service_role (backend Cloudflare Pages Functions)
--     Dan cabut akses langsung dari anon/authenticated agar database tidak bisa diakses langsung dari browser
GRANT USAGE ON SCHEMA public TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO service_role;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

-- 11. Tabel transaksi database & snapshot rollback (undo delete/update/insert)
CREATE TABLE IF NOT EXISTS public.db_transactions (
  id               SERIAL PRIMARY KEY,
  tx_id            VARCHAR(64)  NOT NULL UNIQUE,
  action_type      VARCHAR(24)  NOT NULL,
  entity_type      VARCHAR(40)  NOT NULL,
  entity_id        INTEGER,
  actor            VARCHAR(140) NOT NULL DEFAULT 'HR Admin',
  summary          TEXT         NOT NULL DEFAULT '',
  before_snapshot  JSONB,
  after_snapshot   JSONB,
  rolled_back      BOOLEAN      NOT NULL DEFAULT FALSE,
  rolled_back_at   TIMESTAMPTZ,
  rolled_back_by   VARCHAR(140) NOT NULL DEFAULT '',
  archived_to_file VARCHAR(255) NOT NULL DEFAULT '',
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_db_tx_created ON public.db_transactions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_db_tx_entity ON public.db_transactions(entity_type, entity_id);

-- 12. Tabel sync_state (1 baris) untuk ETag / conditional fetch agar request hemat
--     Setiap perubahan di tabel inti otomatis menaikkan version lewat trigger Postgres
CREATE TABLE IF NOT EXISTS public.sync_state (
  id         INTEGER PRIMARY KEY DEFAULT 1,
  version    BIGINT      NOT NULL DEFAULT 1,
  last_table VARCHAR(60) NOT NULL DEFAULT 'init',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.sync_state (id, version, last_table)
VALUES (1, 1, 'init')
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.bsm_bump_sync_version()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
BEGIN
  INSERT INTO public.sync_state (id, version, last_table, updated_at)
  VALUES (1, 2, TG_TABLE_NAME, NOW())
  ON CONFLICT (id) DO UPDATE
    SET version = public.sync_state.version + 1,
        last_table = TG_TABLE_NAME,
        updated_at = NOW();
  RETURN NULL;
END;
$$;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'offices',
    'employees',
    'pkwt_contracts',
    'resignations',
    'resignation_history',
    'positions',
    'religions',
    'app_settings'
  ]
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_bsm_sync_%I ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE TRIGGER trg_bsm_sync_%I AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH STATEMENT EXECUTE FUNCTION public.bsm_bump_sync_version();',
      tbl, tbl
    );
  END LOOP;
END;
$$;

GRANT ALL ON TABLE public.db_transactions, public.sync_state TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.db_transactions_id_seq TO service_role;
REVOKE ALL ON TABLE public.db_transactions, public.sync_state FROM anon, authenticated;

