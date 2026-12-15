# Database Data Karyawan BSM — Real Data PT BPR BKK Jateng (Perseroda)

Seluruh file SQL di folder ini berisi **100% data real** hasil sinkronisasi dari file Excel `Master_Dakar_PT_BPR_BKK_Jateng_(Perseroda).xlsx` (tanpa data dummy, tanpa sheet Dashboard Excel).

## Ringkasan Isi Database

| Tabel | Jumlah Baris | Sumber Sheet Excel |
|---|---|---|
| `offices` | **33** kantor & area | `Alamat Kantor BPR BKK` (28 Cabang + 4 Kanwil) + `Cabang Bodeh - Pemalang` |
| `positions` | **7** jabatan | `Pengaturan` kolom Jabatan |
| `religions` | **7** agama | `Pengaturan` kolom Agama |
| `employees` (Aktif) | **88** karyawan | `Data Karyawan` |
| `employees` (Keluar/Resign) | **110** karyawan | `Data Karyawan Resign` |
| `pkwt_contracts` | **522** kontrak SPKWT | `Data Karyawan` (PKWT 1–6) diselaraskan dengan sheet `2025` (Nomor Surat, UMK & Uang Makan resmi) |
| `resignations` | **110** data keluar | `Data Karyawan Resign` |
| `resignation_history` | **110** log audit | `Data Karyawan Resign` |
| `app_settings` | **16** konfigurasi | Pengaturan perusahaan & default SPKWT |
| `users` | **1** akun | Akun Master #1 (`developer`, password ter-hash `scrypt`) |

## Cara Upload / Import

### 1. PostgreSQL / Supabase SQL Editor (Direkomendasikan)
Buka SQL Editor lalu jalankan file:
- **[`database/bsm_hris_postgres.sql`](./bsm_hris_postgres.sql)** — sudah termasuk skema tabel, `TRUNCATE` aman (menghapus data dummy lama), seluruh data real Excel, dan sinkronisasi sequence `setval`.

Atau via CLI `psql`:
```bash
psql "postgresql://USER:PASSWORD@HOST:5432/DATABASE" -f database/bsm_hris_postgres.sql
```

### 2. MySQL 8 / MariaDB / phpMyAdmin
Import langsung file:
- **[`database/bsm_hris_mysql.sql`](./bsm_hris_mysql.sql)**

Atau via CLI `mysql`:
```bash
mysql -u root -p < database/bsm_hris_mysql.sql
```

### 3. SQLite Lokal Aplikasi
Database lokal aplikasi [`data/bsm_hris.db`](../data/bsm_hris.db) sudah langsung terisi dengan dataset real yang identik 100%. Backup database sebelumnya disimpan di `data/bsm_hris.backup-pre-excel.db`.
