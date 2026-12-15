import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Check,
  CheckSquare,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  Square,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import type { AppSettings, AuthUser, Employee, Office, PkwtListItem } from '../types';
import { formatLongDate, formatRupiah, formatShortDate, formatSisaKontrak } from '../utils/format';
import { PremiumDropdown } from './PremiumDropdown';

export type PdfReportDataset = 'active' | 'resigned' | 'all' | 'pkwt' | 'offices';

interface PdfReportModalProps {
  open: boolean;
  initialDataset?: PdfReportDataset;
  employees: Employee[];
  offices: Office[];
  pkwtList: PkwtListItem[];
  settings?: AppSettings | null;
  authUser?: AuthUser | null;
  onClose: () => void;
}

interface ColumnDef<T> {
  key: string;
  label: string;
  defaultChecked?: boolean;
  align?: 'left' | 'right' | 'center';
  render: (row: T) => string;
  badgeType?: (row: T) => 'green' | 'amber' | 'red' | 'blue' | 'gray' | null;
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '-')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const EMPLOYEE_COLUMNS: ColumnDef<Employee>[] = [
  { key: 'nib', label: 'NIB / ID', defaultChecked: true, render: (e) => e.nib || '-' },
  { key: 'nama_karyawan', label: 'Nama Karyawan', defaultChecked: true, render: (e) => e.nama_karyawan || '-' },
  { key: 'jabatan', label: 'Jabatan', defaultChecked: true, render: (e) => e.jabatan || '-' },
  { key: 'nama_area', label: 'Area / Penempatan', defaultChecked: true, render: (e) => e.nama_area || '-' },
  { key: 'note', label: 'Sumber (BSM/Handover)', defaultChecked: true, align: 'center', render: (e) => e.note || '-', badgeType: (e) => (e.note === 'BSM' ? 'blue' : 'gray') },
  { key: 'join_date', label: 'Join Date', defaultChecked: true, render: (e) => formatShortDate(e.join_date) },
  { key: 'masa_kerja', label: 'Masa Kerja', defaultChecked: false, render: (e) => e.masa_kerja || '-' },
  { key: 'pkwt', label: 'PKWT Aktif', defaultChecked: true, align: 'center', render: (e) => e.current_pkwt_label || '-' },
  { key: 'nomor_surat', label: 'Nomor Surat PKWT', defaultChecked: false, render: (e) => e.current_pkwt?.nomor_surat || '-' },
  { key: 'tgl_mulai', label: 'Mulai Kontrak', defaultChecked: false, render: (e) => formatShortDate(e.current_tanggal_mulai) },
  { key: 'tgl_selesai', label: 'Berakhir Kontrak', defaultChecked: true, render: (e) => formatShortDate(e.current_tanggal_selesai) },
  {
    key: 'sisa_kontrak',
    label: 'Sisa Kontrak',
    defaultChecked: true,
    align: 'center',
    render: (e) => (e.status_karyawan === 'keluar' ? 'Arsip Keluar' : formatSisaKontrak(e.sisa_kontrak_hari)),
    badgeType: (e) =>
      e.status_karyawan === 'keluar'
        ? 'gray'
        : e.status_sisa_kontrak === 'merah'
          ? 'red'
          : e.status_sisa_kontrak === 'kuning'
            ? 'amber'
            : 'green',
  },
  { key: 'upah_pokok', label: 'Upah Pokok (Rp.)', defaultChecked: true, align: 'right', render: (e) => formatRupiah(e.current_pkwt?.upah_pokok ?? 0) },
  { key: 'uang_makan', label: 'Uang Makan (Rp.)', defaultChecked: false, align: 'right', render: (e) => formatRupiah(e.current_pkwt?.uang_makan ?? 0) },
  { key: 'no_ktp', label: 'No. KTP (NIK)', defaultChecked: false, render: (e) => e.no_ktp || '-' },
  { key: 'ttl', label: 'Tempat, Tgl Lahir', defaultChecked: false, render: (e) => `${e.tempat_lahir || '-'}, ${formatShortDate(e.tanggal_lahir)}` },
  { key: 'jenis_kelamin', label: 'Jenis Kelamin', defaultChecked: false, render: (e) => e.jenis_kelamin || '-' },
  { key: 'no_hp', label: 'No. HP / WA', defaultChecked: false, render: (e) => e.no_hp || '-' },
  { key: 'alamat', label: 'Alamat Domisili', defaultChecked: false, render: (e) => e.alamat || '-' },
  { key: 'bank_rek', label: 'Bank & No. Rekening', defaultChecked: false, render: (e) => `${e.bank || '-'} · ${e.no_rekening || '-'}` },
  { key: 'bpjs_tk', label: 'No. KPK BPJSTK', defaultChecked: false, render: (e) => e.no_kpk_bpjstk || '-' },
  { key: 'bpjs_kes', label: 'No. JKN BPJS KES', defaultChecked: false, render: (e) => e.no_jkn_bpjs_kes || '-' },
];

const RESIGNED_EXTRA_COLUMNS: ColumnDef<Employee>[] = [
  { key: 'kategori_keluar', label: 'Kategori Keluar', defaultChecked: true, align: 'center', render: (e) => e.kategori_keluar || '-', badgeType: () => 'red' },
  { key: 'tanggal_resign', label: 'Tanggal Keluar', defaultChecked: true, render: (e) => formatShortDate(e.tanggal_resign) },
  { key: 'alasan_keluar', label: 'Alasan Keluar', defaultChecked: true, render: (e) => e.alasan_keluar || '-' },
  { key: 'keterangan_keluar', label: 'Keterangan Tambahan', defaultChecked: false, render: (e) => e.keterangan_keluar || e.resignation?.keterangan_tambahan || '-' },
];

const PKWT_COLUMNS: ColumnDef<PkwtListItem>[] = [
  { key: 'nomor_surat', label: 'Nomor Surat PKWT', defaultChecked: true, render: (p) => p.nomor_surat || '-' },
  { key: 'employee_nib', label: 'NIB', defaultChecked: true, render: (p) => p.employee_nib || '-' },
  { key: 'employee_nama', label: 'Nama Karyawan', defaultChecked: true, render: (p) => p.employee_nama || '-' },
  { key: 'employee_jabatan', label: 'Jabatan', defaultChecked: true, render: (p) => p.employee_jabatan || '-' },
  { key: 'nama_area', label: 'Area', defaultChecked: true, render: (p) => p.nama_area || '-' },
  { key: 'pkwt_ke', label: 'Tahap PKWT', defaultChecked: true, align: 'center', render: (p) => `PKWT ${p.pkwt_ke}`, badgeType: () => 'blue' },
  { key: 'tanggal_mulai', label: 'Tanggal Mulai', defaultChecked: true, render: (p) => formatShortDate(p.tanggal_mulai) },
  { key: 'durasi_bulan', label: 'Durasi', defaultChecked: true, align: 'center', render: (p) => `${p.durasi_bulan} Bln` },
  { key: 'tanggal_selesai', label: 'Tanggal Berakhir', defaultChecked: true, render: (p) => formatShortDate(p.tanggal_selesai) },
  { key: 'upah_pokok', label: 'Upah Pokok (Rp.)', defaultChecked: true, align: 'right', render: (p) => formatRupiah(p.upah_pokok ?? 0) },
  { key: 'uang_makan', label: 'Uang Makan (Rp.)', defaultChecked: true, align: 'right', render: (p) => formatRupiah(p.uang_makan ?? 0) },
  { key: 'keterangan', label: 'Keterangan', defaultChecked: false, render: (p) => p.keterangan || '-' },
];

const OFFICE_COLUMNS: ColumnDef<Office>[] = [
  { key: 'kode_kantor', label: 'Kode Kantor', defaultChecked: true, render: (o) => o.kode_kantor || '-' },
  { key: 'nama_area', label: 'Nama Area', defaultChecked: true, render: (o) => o.nama_area || '-' },
  { key: 'nama_kantor', label: 'Nama Kantor / Cabang', defaultChecked: true, render: (o) => o.nama_kantor || '-' },
  { key: 'alamat_lengkap', label: 'Alamat Lengkap', defaultChecked: true, render: (o) => `${o.nama_jalan} ${o.nomor_jalan}, ${o.desa}, Kec. ${o.kecamatan}, ${o.kab_kota} ${o.kode_pos}` },
  { key: 'nama_pimpinan', label: 'Pimpinan / Kacab', defaultChecked: true, render: (o) => o.nama_pimpinan || '-' },
  { key: 'no_telp_kacab', label: 'Telepon Kacab', defaultChecked: true, render: (o) => o.no_telp_kacab || '-' },
  { key: 'total_aktif', label: 'Karyawan Aktif', defaultChecked: true, align: 'center', render: (o) => String(o.total_aktif ?? 0), badgeType: () => 'green' },
  { key: 'total_resign', label: 'Arsip Keluar', defaultChecked: true, align: 'center', render: (o) => String(o.total_resign ?? 0), badgeType: () => 'gray' },
];

const DATASET_META: Array<{ id: PdfReportDataset; label: string; title: string; icon: React.ReactNode }> = [
  { id: 'active', label: 'Karyawan Aktif', title: 'Laporan Database Karyawan Aktif', icon: <Users className="h-3.5 w-3.5" /> },
  { id: 'resigned', label: 'Karyawan Keluar', title: 'Laporan Arsip Karyawan Keluar / Offboarding', icon: <UserMinus className="h-3.5 w-3.5" /> },
  { id: 'all', label: 'Semua Karyawan', title: 'Laporan Master Seluruh Karyawan', icon: <FileSpreadsheet className="h-3.5 w-3.5" /> },
  { id: 'pkwt', label: 'Daftar PKWT', title: 'Laporan Rekapitulasi Kontrak PKWT', icon: <FileText className="h-3.5 w-3.5" /> },
  { id: 'offices', label: 'Kantor & Area', title: 'Laporan Database Kantor Cabang & Area', icon: <Building2 className="h-3.5 w-3.5" /> },
];

export const PdfReportModal: React.FC<PdfReportModalProps> = ({
  open,
  initialDataset = 'active',
  employees,
  offices,
  pkwtList,
  settings,
  authUser,
  onClose,
}) => {
  const [dataset, setDataset] = useState<PdfReportDataset>(initialDataset);
  const [officeFilter, setOfficeFilter] = useState<string>('ALL');
  const [contractFilter, setContractFilter] = useState<string>('ALL');
  const [orientation, setOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const [reportTitle, setReportTitle] = useState<string>('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

  useEffect(() => {
    if (open) {
      setDataset(initialDataset);
      setOfficeFilter('ALL');
      setContractFilter('ALL');
    }
  }, [open, initialDataset]);

  const availableColumns = useMemo<ColumnDef<any>[]>(() => {
    if (dataset === 'active') return EMPLOYEE_COLUMNS;
    if (dataset === 'resigned') {
      return [
        ...EMPLOYEE_COLUMNS.filter((c) => !['sisa_kontrak', 'tgl_mulai', 'tgl_selesai'].includes(c.key)),
        ...RESIGNED_EXTRA_COLUMNS,
      ];
    }
    if (dataset === 'all') {
      return [
        ...EMPLOYEE_COLUMNS,
        ...RESIGNED_EXTRA_COLUMNS.slice(0, 3).map((c) => ({ ...c, defaultChecked: false })),
      ];
    }
    if (dataset === 'pkwt') return PKWT_COLUMNS;
    return OFFICE_COLUMNS;
  }, [dataset]);

  useEffect(() => {
    const meta = DATASET_META.find((d) => d.id === dataset);
    setReportTitle(meta?.title || 'Laporan Database HRIS BSM');
    setSelectedKeys(availableColumns.filter((c) => c.defaultChecked).map((c) => c.key));
  }, [dataset, availableColumns]);

  const filteredRows = useMemo<any[]>(() => {
    if (dataset === 'offices') {
      if (officeFilter === 'ALL') return offices;
      return offices.filter((o) => String(o.id) === officeFilter);
    }
    if (dataset === 'pkwt') {
      return pkwtList.filter((p) => officeFilter === 'ALL' || String(p.office_id) === officeFilter);
    }
    return employees.filter((e) => {
      if (dataset === 'active' && e.status_karyawan !== 'aktif') return false;
      if (dataset === 'resigned' && e.status_karyawan !== 'keluar') return false;
      if (officeFilter !== 'ALL' && String(e.office_id) !== officeFilter) return false;
      if (dataset === 'active' && contractFilter !== 'ALL' && e.status_sisa_kontrak !== contractFilter) return false;
      return true;
    });
  }, [dataset, employees, offices, pkwtList, officeFilter, contractFilter]);

  if (!open) return null;

  const toggleColumn = (key: string) => {
    setSelectedKeys((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  };

  const selectAll = () => setSelectedKeys(availableColumns.map((c) => c.key));
  const selectDefault = () => setSelectedKeys(availableColumns.filter((c) => c.defaultChecked).map((c) => c.key));

  const chosenColumns = availableColumns.filter((c) => selectedKeys.includes(c.key));

  const handleGeneratePdf = () => {
    if (chosenColumns.length === 0) return;

    const companyName = settings?.company_name || settings?.app_name || 'HRIS Enterprise';
    const appName = settings?.app_name || 'Data Karyawan';
    const now = new Date();
    const dateLabel = formatLongDate(now.toISOString().slice(0, 10));
    const timeLabel = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    const officeName =
      officeFilter === 'ALL'
        ? 'Semua Area / Kantor Cabang'
        : offices.find((o) => String(o.id) === officeFilter)?.nama_area || '-';
    const logoUrl = `${window.location.origin}/logo-bsm.png`;

    const badgeStyle = (type: string | null) => {
      if (type === 'green') return 'background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;';
      if (type === 'amber') return 'background:#fffbeb;color:#b45309;border:1px solid #fde68a;';
      if (type === 'red') return 'background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;';
      if (type === 'blue') return 'background:#eff6ff;color:#1d4ed8;border:1px solid #bfdbfe;';
      return 'background:#f1f5f9;color:#475569;border:1px solid #e2e8f0;';
    };

    const theadCells = [
      '<th style="width:32px;text-align:center;">No</th>',
      ...chosenColumns.map(
        (col) => `<th style="text-align:${col.align || 'left'};">${escapeHtml(col.label)}</th>`
      ),
    ].join('');

    const tbodyRows =
      filteredRows.length === 0
        ? `<tr><td colspan="${chosenColumns.length + 1}" style="text-align:center;padding:24px;color:#64748b;">Tidak ada data yang cocok dengan filter terpilih.</td></tr>`
        : filteredRows
            .map((row, idx) => {
              const cells = chosenColumns
                .map((col) => {
                  const val = escapeHtml(col.render(row));
                  const bt = col.badgeType ? col.badgeType(row) : null;
                  const inner = bt
                    ? `<span style="display:inline-block;padding:2px 7px;border-radius:999px;font-size:9px;font-weight:700;white-space:nowrap;${badgeStyle(bt)}">${val}</span>`
                    : val;
                  return `<td style="text-align:${col.align || 'left'};${col.align === 'right' ? 'font-variant-numeric:tabular-nums;white-space:nowrap;' : ''}">${inner}</td>`;
                })
                .join('');
              return `<tr><td style="text-align:center;color:#64748b;font-variant-numeric:tabular-nums;">${idx + 1}</td>${cells}</tr>`;
            })
            .join('');

    const uniqueAreasCount =
      dataset === 'offices'
        ? filteredRows.length
        : new Set(filteredRows.map((r) => r.nama_area || r.office_id)).size;

    const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(reportTitle)} - ${escapeHtml(companyName)}</title>
  <style>
    @page {
      size: A4 ${orientation};
      margin: 12mm 11mm 14mm 11mm;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: 'Segoe UI', Inter, Arial, sans-serif;
      color: #0f172a;
      background: #ffffff;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      font-size: 10px;
      line-height: 1.4;
    }
    .report-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 14px 18px;
      border-radius: 16px;
      background: linear-gradient(135deg, #f8fbff 0%, #eff6ff 100%);
      border: 1px solid #cfe0f7;
      margin-bottom: 12px;
    }
    .brand-block {
      display: flex;
      align-items: center;
      gap: 14px;
    }
    .brand-block img {
      height: 44px;
      width: auto;
      object-fit: contain;
    }
    .report-title {
      margin: 0;
      font-size: 15.5px;
      font-weight: 800;
      color: #0b2a66;
      letter-spacing: -0.02em;
    }
    .report-sub {
      margin: 3px 0 0;
      font-size: 10px;
      color: #475569;
    }
    .meta-right {
      text-align: right;
      font-size: 9.5px;
      color: #475569;
      line-height: 1.55;
      background: #ffffff;
      border: 1px solid #dbe7f6;
      border-radius: 12px;
      padding: 7px 12px;
    }
    .meta-right strong { color: #0f172a; }
    .summary-strip {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 14px;
    }
    .summary-card {
      background: #ffffff;
      border: 1px solid #dbe5f2;
      border-radius: 14px;
      padding: 9px 13px;
    }
    .summary-label {
      font-size: 8.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #64748b;
    }
    .summary-value {
      margin-top: 2px;
      font-size: 13px;
      font-weight: 800;
      color: #0042a6;
      font-variant-numeric: tabular-nums;
    }
    .table-card {
      border: 1px solid #cbd5e1;
      border-radius: 14px;
      overflow: hidden;
      background: #ffffff;
    }
    table {
      width: 100%;
      border-collapse: separate;
      border-spacing: 0;
    }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    th {
      background: linear-gradient(180deg, #0b3d91 0%, #0042a6 100%);
      color: #ffffff;
      font-weight: 700;
      font-size: 9px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      padding: 8px 8px;
      border-right: 1px solid rgba(255,255,255,0.14);
      white-space: nowrap;
    }
    th:first-child { border-top-left-radius: 13px; }
    th:last-child { border-right: none; border-top-right-radius: 13px; }
    td {
      padding: 6.5px 8px;
      border-bottom: 1px solid #e7eef6;
      border-right: 1px solid #f1f5f9;
      font-size: 9.5px;
      color: #1e293b;
      vertical-align: top;
    }
    td:last-child { border-right: none; }
    tbody tr:nth-child(even) td { background: #f8fbff; }
    tbody tr:last-child td { border-bottom: none; }
    tbody tr:last-child td:first-child { border-bottom-left-radius: 13px; }
    tbody tr:last-child td:last-child { border-bottom-right-radius: 13px; }
    .footer-note {
      margin-top: 14px;
      padding: 9px 14px;
      border-radius: 12px;
      background: #f8fafc;
      border: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      font-size: 9px;
      color: #64748b;
    }
    .print-toolbar {
      position: sticky;
      top: 0;
      z-index: 10;
      background: #0b1936;
      color: #ffffff;
      padding: 11px 18px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12px;
      margin-bottom: 14px;
    }
    .print-toolbar button {
      background: linear-gradient(135deg, #0056d6 0%, #0284c7 100%);
      color: #fff;
      border: none;
      padding: 8px 16px;
      border-radius: 999px;
      font-weight: 700;
      cursor: pointer;
      font-size: 12px;
    }
    .page-wrap { padding: 0 20px 26px; }
    @media print {
      .print-toolbar { display: none !important; }
      .page-wrap { padding: 0 !important; }
    }
  </style>
</head>
<body>
  <div class="print-toolbar">
    <div><strong>Pratinjau Laporan PDF</strong> · Pilih <em>Save as PDF / Simpan sebagai PDF</em> pada dialog cetak.</div>
    <button onclick="window.print()">Download / Simpan PDF</button>
  </div>
  <div class="page-wrap">
    <div class="report-header">
      <div class="brand-block">
        <img src="${logoUrl}" alt="BSM" />
        <div>
          <h1 class="report-title">${escapeHtml(reportTitle)}</h1>
          <p class="report-sub">${escapeHtml(companyName)} · ${escapeHtml(appName)}</p>
        </div>
      </div>
      <div class="meta-right">
        <div>Dicetak: <strong>${escapeHtml(dateLabel)}, ${escapeHtml(timeLabel)} WIB</strong></div>
        <div>Filter Area: <strong>${escapeHtml(officeName)}</strong></div>
        <div>Oleh: <strong>${escapeHtml(authUser?.name || 'Admin BSM')}</strong> (${escapeHtml((authUser?.role || 'admin').toUpperCase())})</div>
      </div>
    </div>

    <div class="summary-strip">
      <div class="summary-card">
        <div class="summary-label">Total Baris Data</div>
        <div class="summary-value">${filteredRows.length} Data</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">Area Tercakup</div>
        <div class="summary-value">${uniqueAreasCount} Area</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">Kolom Ditampilkan</div>
        <div class="summary-value">${chosenColumns.length} Kolom</div>
      </div>
      <div class="summary-card">
        <div class="summary-label">Format Kertas</div>
        <div class="summary-value">A4 ${orientation === 'landscape' ? 'Landscape' : 'Portrait'}</div>
      </div>
    </div>

    <div class="table-card">
      <table>
        <thead><tr>${theadCells}</tr></thead>
        <tbody>${tbodyRows}</tbody>
      </table>
    </div>

    <div class="footer-note">
      <span>Dokumen ini dihasilkan otomatis oleh sistem ${escapeHtml(appName)} (${escapeHtml(companyName)}).</span>
      <span>Confidential — Internal HRIS Report</span>
    </div>
  </div>
  <script>
    window.onload = function() {
      setTimeout(function() { window.print(); }, 350);
    };
  </script>
</body>
</html>`;

    const printWin = window.open('', '_blank', 'width=1120,height=780');
    if (!printWin) {
      window.alert('Browser memblokir popup. Izinkan popup untuk mengunduh/mencetak laporan PDF.');
      return;
    }
    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
  };

  return (
    <div className="bsm-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fl-panel bsm-modal-panel flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden !rounded-3xl"
        style={{ borderColor: 'var(--line-strong)' }}
      >
        <div
          className="flex items-center justify-between px-6 py-4"
          style={{ borderBottom: '1px solid var(--line)' }}
        >
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-2xl"
              style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}
            >
              <Download className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold" style={{ color: 'var(--text)' }}>
                Download Laporan Database (PDF)
              </h3>
              <p className="text-xs" style={{ color: 'var(--text-3)' }}>
                Pilih jenis database, filter area, lalu ceklis kolom yang ingin ditampilkan dalam dokumen PDF.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="fl-btn fl-btn-ghost !rounded-xl !p-2">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          <div>
            <label className="mb-2 block text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
              1. Pilih Sumber Database
            </label>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              {DATASET_META.map((item) => {
                const active = dataset === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDataset(item.id)}
                    className="flex flex-col items-center gap-1.5 rounded-2xl px-3 py-3 text-center text-xs font-semibold transition cursor-pointer"
                    style={{
                      background: active ? 'var(--brand-blue-soft)' : 'var(--surface-2)',
                      color: active ? 'var(--brand-blue)' : 'var(--text-2)',
                      border: active ? '1.5px solid var(--brand-blue)' : '1px solid var(--line)',
                    }}
                  >
                    {item.icon}
                    <span className="leading-tight">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-6">
              <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                Judul Laporan PDF<span className="ml-0.5 font-bold text-red-500">*</span>
              </label>
              <input
                value={reportTitle}
                onChange={(e) => setReportTitle(e.target.value)}
                className="fl-input"
                placeholder="Judul laporan pada header PDF"
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                Filter Area / Kantor
              </label>
              <PremiumDropdown
                value={officeFilter}
                onChange={setOfficeFilter}
                searchable
                options={[
                  { value: 'ALL', label: 'Semua Area' },
                  ...offices.map((o) => ({ value: String(o.id), label: o.nama_area, sublabel: o.kode_kantor })),
                ]}
              />
            </div>
            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                Orientasi Kertas
              </label>
              <PremiumDropdown
                value={orientation}
                onChange={(v) => setOrientation(v as 'landscape' | 'portrait')}
                options={[
                  { value: 'landscape', label: 'A4 Landscape', sublabel: 'Cocok tabel lebar' },
                  { value: 'portrait', label: 'A4 Portrait', sublabel: 'Cocok 4–6 kolom' },
                ]}
              />
            </div>
            {dataset === 'active' && (
              <div className="sm:col-span-6">
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
                  Filter Status Kontrak PKWT
                </label>
                <PremiumDropdown
                  value={contractFilter}
                  onChange={setContractFilter}
                  options={[
                    { value: 'ALL', label: 'Semua Status Kontrak' },
                    { value: 'merah', label: 'Kritis / Merah (Segera Habis)' },
                    { value: 'kuning', label: 'Peringatan / Kuning' },
                    { value: 'hijau', label: 'Aman / Hijau' },
                  ]}
                />
              </div>
            )}
          </div>

          <div>
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>
                  2. Ceklis Kolom yang Ingin Dimasukkan ({chosenColumns.length} / {availableColumns.length} kolom)
                </label>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={selectDefault}
                  className="fl-btn fl-btn-secondary !px-2.5 !py-1 !text-[11px]"
                >
                  Preset Ringkas
                </button>
                <button
                  type="button"
                  onClick={selectAll}
                  className="fl-btn fl-btn-secondary !px-2.5 !py-1 !text-[11px]"
                >
                  <CheckSquare className="h-3 w-3" /> Pilih Semua
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedKeys([])}
                  className="fl-btn fl-btn-ghost !px-2 !py-1 !text-[11px]"
                >
                  <Square className="h-3 w-3" /> Kosongkan
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {availableColumns.map((col) => {
                const checked = selectedKeys.includes(col.key);
                return (
                  <button
                    key={col.key}
                    type="button"
                    onClick={() => toggleColumn(col.key)}
                    className="flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left text-xs font-medium transition cursor-pointer"
                    style={{
                      background: checked ? 'var(--brand-blue-soft)' : 'var(--surface-2)',
                      color: checked ? 'var(--brand-blue)' : 'var(--text-2)',
                      border: checked ? '1.5px solid var(--brand-blue)' : '1px solid var(--line)',
                    }}
                  >
                    <span
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-md transition"
                      style={{
                        background: checked ? 'var(--brand-blue)' : 'var(--surface)',
                        border: checked ? '1px solid var(--brand-blue)' : '1px solid var(--line-strong)',
                        color: '#ffffff',
                      }}
                    >
                      {checked && <Check className="h-3 w-3 stroke-[3]" />}
                    </span>
                    <span className="truncate">{col.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-3 px-6 py-4"
          style={{ borderTop: '1px solid var(--line)', background: 'var(--surface-2)' }}
        >
          <div className="text-xs" style={{ color: 'var(--text-2)' }}>
            Siap cetak <strong className="font-mono-num" style={{ color: 'var(--text)' }}>{filteredRows.length}</strong> baris data ·{' '}
            <strong className="font-mono-num" style={{ color: 'var(--brand-blue)' }}>{chosenColumns.length}</strong> kolom terpilih
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="fl-btn fl-btn-secondary !rounded-xl">
              Tutup
            </button>
            <button
              type="button"
              onClick={handleGeneratePdf}
              disabled={chosenColumns.length === 0}
              className="fl-btn fl-btn-primary !rounded-xl"
            >
              <Printer className="h-4 w-4" />
              Download / Cetak Laporan PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
