CREATE TABLE IF NOT EXISTS offices (
    id              SERIAL PRIMARY KEY,
    kode_kantor     VARCHAR(16)  NOT NULL UNIQUE,
    nama_area       VARCHAR(120) NOT NULL UNIQUE,
    nama_kantor     VARCHAR(200) NOT NULL,
    nama_user       VARCHAR(180) NOT NULL DEFAULT 'PT. BPR BKK Jateng (Perseroda)',
    alamat_user     TEXT         NOT NULL DEFAULT 'Jl. Tanjung no 11A Sekayu Kota Semarang',
    nama_jalan      VARCHAR(240) NOT NULL,
    nomor_jalan     VARCHAR(60)  NOT NULL,
    desa            VARCHAR(120) NOT NULL,
    kecamatan       VARCHAR(120) NOT NULL,
    kab_kota        VARCHAR(120) NOT NULL,
    kode_pos        VARCHAR(15)  NOT NULL,
    nama_pimpinan   VARCHAR(140) NOT NULL,
    no_telp_kacab   VARCHAR(40)  NOT NULL,
    latitude        DOUBLE PRECISION NOT NULL DEFAULT -6.9667,
    longitude       DOUBLE PRECISION NOT NULL DEFAULT 110.4167,
    min_manpower    INTEGER NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE offices ADD COLUMN IF NOT EXISTS min_manpower INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS positions (
    id              SERIAL PRIMARY KEY,
    nama_jabatan    VARCHAR(120) NOT NULL UNIQUE,
    departemen      VARCHAR(80)  NOT NULL DEFAULT 'Operasional',
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS religions (
    id              SERIAL PRIMARY KEY,
    nama_agama      VARCHAR(60)  NOT NULL UNIQUE,
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS employees (
    id                  SERIAL PRIMARY KEY,
    office_id           INTEGER      NOT NULL REFERENCES offices(id) ON UPDATE CASCADE ON DELETE RESTRICT,
    nama_karyawan       VARCHAR(150) NOT NULL,
    jabatan             VARCHAR(120) NOT NULL,
    nib                 VARCHAR(40)  NOT NULL UNIQUE,
    no_ktp              VARCHAR(30)  NOT NULL,
    tempat_lahir        VARCHAR(120) NOT NULL,
    tanggal_lahir       DATE         NOT NULL,
    alamat              TEXT         NOT NULL,
    no_hp               VARCHAR(40)  NOT NULL,
    jenis_kelamin       VARCHAR(20)  NOT NULL CHECK (jenis_kelamin IN ('Laki-laki', 'Perempuan')),
    agama               VARCHAR(40)  NOT NULL,
    status_pernikahan   VARCHAR(40)  NOT NULL,
    bank                VARCHAR(60)  NOT NULL,
    no_rekening         VARCHAR(60)  NOT NULL,
    rekening_pribadi    VARCHAR(120) NOT NULL DEFAULT '',
    note                VARCHAR(20)  NOT NULL DEFAULT 'BSM' CHECK (note IN ('BSM', 'Handover')),
    no_kpk_bpjstk       VARCHAR(50)  NOT NULL DEFAULT '',
    no_jkn_bpjs_kes     VARCHAR(50)  NOT NULL DEFAULT '',
    status_karyawan     VARCHAR(20)  NOT NULL DEFAULT 'aktif' CHECK (status_karyawan IN ('aktif', 'keluar')),
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_no_ktp_key;

CREATE INDEX IF NOT EXISTS idx_employees_office_id ON employees(office_id);
CREATE INDEX IF NOT EXISTS idx_employees_status    ON employees(status_karyawan);
CREATE INDEX IF NOT EXISTS idx_employees_ktp       ON employees(no_ktp);

CREATE TABLE IF NOT EXISTS pkwt_contracts (
    id                  SERIAL PRIMARY KEY,
    employee_id         INTEGER      NOT NULL REFERENCES employees(id) ON UPDATE CASCADE ON DELETE CASCADE,
    pkwt_ke             INTEGER      NOT NULL CHECK (pkwt_ke >= 1),
    nomor_surat         VARCHAR(160) NOT NULL,
    tanggal_mulai       DATE         NOT NULL,
    durasi_bulan        INTEGER      NOT NULL CHECK (durasi_bulan >= 1),
    tanggal_selesai     DATE         NOT NULL,
    upah_pokok          NUMERIC(14,0) NOT NULL DEFAULT 2386305,
    uang_makan          NUMERIC(14,0) NOT NULL DEFAULT 20000,
    keterangan          TEXT         NOT NULL DEFAULT '',
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    UNIQUE (employee_id, pkwt_ke)
);

CREATE INDEX IF NOT EXISTS idx_pkwt_employee_id     ON pkwt_contracts(employee_id);
CREATE INDEX IF NOT EXISTS idx_pkwt_nomor_surat     ON pkwt_contracts(nomor_surat);
CREATE INDEX IF NOT EXISTS idx_pkwt_tanggal_selesai ON pkwt_contracts(tanggal_selesai);

CREATE TABLE IF NOT EXISTS resignations (
    id                  SERIAL PRIMARY KEY,
    employee_id         INTEGER      NOT NULL UNIQUE REFERENCES employees(id) ON UPDATE CASCADE ON DELETE CASCADE,
    kategori_keluar     VARCHAR(60)  NOT NULL CHECK (kategori_keluar IN ('Resign', 'Mengundurkan Diri', 'Dikeluarkan', 'Habis Kontrak', 'Berhenti Sebelum Habis Kontrak')),
    tanggal_resign      DATE         NOT NULL,
    alasan              TEXT         NOT NULL DEFAULT '',
    keterangan_tambahan TEXT         NOT NULL DEFAULT '',
    diproses_oleh       VARCHAR(100) NOT NULL DEFAULT 'HR Admin',
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS resignation_history (
    id                  SERIAL PRIMARY KEY,
    employee_id         INTEGER      NOT NULL REFERENCES employees(id) ON UPDATE CASCADE ON DELETE CASCADE,
    kategori_keluar     VARCHAR(60)  NOT NULL,
    tanggal_resign      DATE         NOT NULL,
    alasan              TEXT         NOT NULL DEFAULT '',
    keterangan_tambahan TEXT         NOT NULL DEFAULT '',
    status_riwayat      VARCHAR(20)  NOT NULL DEFAULT 'aktif_keluar' CHECK (status_riwayat IN ('aktif_keluar', 'dibatalkan')),
    dibatalkan_pada     TIMESTAMPTZ,
    alasan_pembatalan   TEXT         NOT NULL DEFAULT '',
    diproses_oleh       VARCHAR(100) NOT NULL DEFAULT 'HR Admin',
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_resign_hist_emp ON resignation_history(employee_id);

CREATE TABLE IF NOT EXISTS activity_logs (
    id            SERIAL PRIMARY KEY,
    event_type    VARCHAR(50)  NOT NULL,
    entity_type   VARCHAR(40)  NOT NULL DEFAULT 'employee',
    entity_id     INTEGER,
    employee_name VARCHAR(150) NOT NULL DEFAULT '',
    employee_nib  VARCHAR(40)  NOT NULL DEFAULT '',
    actor         VARCHAR(100) NOT NULL DEFAULT 'HR Admin',
    summary       VARCHAR(255) NOT NULL,
    details       TEXT         NOT NULL DEFAULT '',
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_logs(created_at DESC);

CREATE TABLE IF NOT EXISTS app_settings (
    setting_key   VARCHAR(80) PRIMARY KEY,
    setting_value TEXT        NOT NULL DEFAULT '',
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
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

CREATE TABLE IF NOT EXISTS sessions (
    token         VARCHAR(128) PRIMARY KEY,
    user_id       INTEGER      NOT NULL REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE,
    expires_at    TIMESTAMPTZ  NOT NULL,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

GRANT USAGE ON SCHEMA public TO service_role, authenticated, anon;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO service_role;
