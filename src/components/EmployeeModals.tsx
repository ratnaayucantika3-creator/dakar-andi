import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  History,
  Printer,
  RefreshCw,
  RotateCcw,
  Trash2,
  Type,
  UserMinus,
  X,
} from 'lucide-react';
import { api } from '../api';
import type { AppSettings, Employee, ExitCategory, Office, PkwtContract, PkwtDocFont, PkwtSignerConfig, PositionItem, ReligionItem } from '../types';
import {
  addMonthsDate,
  formatLongDate,
  formatRupiah,
  formatShortDate,
  formatSisaKontrak,
  maskSensitive,
  nextDayISO,
  toRoman,
} from '../utils/format';
import { PkwtDocumentSheet } from './PkwtDocumentSheet';
import { PremiumDropdown } from './PremiumDropdown';
import { RupiahInput } from './RupiahInput';

const Req: React.FC = () => <span className="ml-0.5 font-bold text-red-500">*</span>;

function buildSuggestedNomorSurat(kabKota: string | undefined, startIso: string, settings?: AppSettings | null): string {
  const dt = startIso ? new Date(startIso) : new Date();
  const monthRoman = toRoman((dt.getMonth() || 0) + 1);
  const year = dt.getFullYear() || new Date().getFullYear();
  const loc = (kabKota || 'KOTA.SEMARANG').trim().toUpperCase().replace(/\s+/g, '.').replace(/\.+/g, '.');
  const seq = String(Math.floor(1500 + Math.random() * 499)).padStart(4, '0');
  const prefix = settings?.pkwt_number_prefix || 'SHRD-SPKWT';
  const userCode = settings?.default_user_code || 'USER';
  return `${seq}/${loc}/${prefix}/${userCode}/${monthRoman}/${year}`;
}

interface EmployeeFormModalProps {
  open: boolean;
  editing: Employee | null;
  offices: Office[];
  positions?: PositionItem[];
  religions?: ReligionItem[];
  settings?: AppSettings | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

const AGAMA_OPTIONS = ['Islam', 'Kristen', 'Budha', 'Hindu', 'Kristen Protestan', 'Konghucu', 'Katholik'];
const STATUS_OPTIONS = ['Belum Menikah', 'Menikah', 'Cerai Hidup', 'Cerai Mati'];
const BANK_OPTIONS = ['BCA', 'Mandiri', 'BRI', 'BNI', 'BSI', 'Bank Jateng', 'CIMB Niaga', 'Danamon', 'Permata', 'Lainnya'];

export const EmployeeFormModal: React.FC<EmployeeFormModalProps> = ({
  open,
  editing,
  offices,
  positions = [],
  religions = [],
  settings,
  onClose,
  onSaved,
}) => {
  const defUpah = settings?.default_upah_pokok ?? 0;
  const defMakan = settings?.default_uang_makan ?? 0;
  const todayIso = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({
    office_id: offices[0]?.id || 1,
    nama_karyawan: '',
    jabatan: '',
    nib: '',
    no_ktp: '',
    tempat_lahir: '',
    tanggal_lahir: '1995-01-01',
    alamat: '',
    no_hp: '',
    jenis_kelamin: 'Laki-laki',
    agama: 'Islam',
    status_pernikahan: 'Belum Menikah',
    bank: 'BCA',
    no_rekening: '',
    rekening_pribadi: '',
    note: 'BSM',
    no_kpk_bpjstk: '',
    no_jkn_bpjs_kes: '',
    pkwt1_tanggal_mulai: todayIso,
    pkwt1_durasi_bulan: 6,
    pkwt1_tanggal_selesai: addMonthsDate(todayIso, 6),
    pkwt1_nomor_surat: '',
    pkwt1_upah_pokok: defUpah,
    pkwt1_uang_makan: defMakan,
    pkwt1_keterangan: 'Kontrak Awal PKWT 1',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editing) {
      setForm({
        office_id: editing.office_id,
        nama_karyawan: editing.nama_karyawan,
        jabatan: editing.jabatan,
        nib: editing.nib,
        no_ktp: editing.no_ktp,
        tempat_lahir: editing.tempat_lahir,
        tanggal_lahir: editing.tanggal_lahir,
        alamat: editing.alamat,
        no_hp: editing.no_hp,
        jenis_kelamin: editing.jenis_kelamin,
        agama: editing.agama,
        status_pernikahan: editing.status_pernikahan,
        bank: editing.bank,
        no_rekening: editing.no_rekening,
        rekening_pribadi: editing.rekening_pribadi,
        note: editing.note,
        no_kpk_bpjstk: editing.no_kpk_bpjstk,
        no_jkn_bpjs_kes: editing.no_jkn_bpjs_kes,
        pkwt1_tanggal_mulai: editing.join_date || todayIso,
        pkwt1_durasi_bulan: editing.current_durasi_bulan || 6,
        pkwt1_tanggal_selesai: editing.current_tanggal_selesai || addMonthsDate(todayIso, 6),
        pkwt1_nomor_surat: '',
        pkwt1_upah_pokok: editing.current_pkwt?.upah_pokok ?? defUpah,
        pkwt1_uang_makan: editing.current_pkwt?.uang_makan ?? defMakan,
        pkwt1_keterangan: '',
      });
    } else {
      const defOffice = offices[0];
      setForm({
        office_id: defOffice?.id || 1,
        nama_karyawan: '',
        jabatan: '',
        nib: '',
        no_ktp: '',
        tempat_lahir: '',
        tanggal_lahir: '1996-01-01',
        alamat: '',
        no_hp: '',
        jenis_kelamin: 'Laki-laki',
        agama: 'Islam',
        status_pernikahan: 'Belum Menikah',
        bank: 'BCA',
        no_rekening: '',
        rekening_pribadi: '',
        note: 'BSM',
        no_kpk_bpjstk: '',
        no_jkn_bpjs_kes: '',
        pkwt1_tanggal_mulai: todayIso,
        pkwt1_durasi_bulan: 6,
        pkwt1_tanggal_selesai: addMonthsDate(todayIso, 6),
        pkwt1_nomor_surat: buildSuggestedNomorSurat(defOffice?.kab_kota, todayIso, settings),
        pkwt1_upah_pokok: defUpah,
        pkwt1_uang_makan: defMakan,
        pkwt1_keterangan: 'Kontrak Awal PKWT 1',
      });
    }
  }, [open, editing, offices, settings, defUpah, defMakan]);

  if (!open) return null;

  const updatePkwtDates = (start: string, durasi: number) => {
    setForm((prev) => ({
      ...prev,
      pkwt1_tanggal_mulai: start,
      pkwt1_durasi_bulan: durasi,
      pkwt1_tanggal_selesai: addMonthsDate(start, durasi),
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanKtp = form.no_ktp.trim();
    const cleanNib = form.nib.trim();
    if (!/^\d+$/.test(cleanKtp)) {
      setError('No. KTP (NIK) wajib berisi angka saja.');
      return;
    }
    if (!/^\d+([.-]\d+)*$/.test(cleanNib)) {
      setError('NIB / NIK Kerja wajib berupa angka (contoh: 20260401.0802).');
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (editing) {
        await api.updateEmployee(editing.id, form);
      } else {
        await api.createEmployee(form);
      }
      await onSaved();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan data karyawan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bsm-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fl-panel bsm-modal-panel max-h-[94vh] w-full max-w-4xl overflow-y-auto" style={{ borderColor: 'var(--line-strong)' }}>
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4" style={{ background: 'var(--surface)', borderBottom: '1px solid var(--line)' }}>
          <div>
            <h3 className="font-display text-base font-bold" style={{ color: 'var(--text)' }}>
              {editing ? `Edit Data Karyawan — ${editing.nama_karyawan}` : 'Input Data Karyawan Baru & PKWT 1'}
            </h3>
            <p className="text-xs" style={{ color: 'var(--text-3)' }}>
              Tanggal mulai PKWT 1 otomatis menjadi Join Date untuk menghitung Masa Kerja &amp; Grafik Join vs Resign.
            </p>
          </div>
          <button type="button" onClick={onClose} className="fl-btn fl-btn-ghost !p-1.5">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-5">
          {error && <div className="badge-merah rounded-md px-3 py-2 text-xs">{error}</div>}

          <div>
            <div className="mb-3 text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--brand-cyan)' }}>
              1. Area Penempatan &amp; Biodata Karyawan
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Nama Area / Kantor<Req /></label>
                <PremiumDropdown
                  options={offices.map((o) => ({
                    value: String(o.id),
                    label: `[${o.kode_kantor}] ${o.nama_area}`,
                    sublabel: o.kab_kota,
                  }))}
                  value={String(form.office_id)}
                  onChange={(v) => setForm({ ...form, office_id: Number(v) })}
                  searchable
                  searchPlaceholder="Cari area..."
                  className="w-full !py-2"
                  minWidth={180}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Nama Karyawan<Req /></label>
                <input
                  required
                  value={form.nama_karyawan}
                  onChange={(e) => setForm({ ...form, nama_karyawan: e.target.value })}
                  placeholder="Nama lengkap sesuai KTP"
                  className="fl-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Jabatan (Master Pengaturan)<Req /></label>
                {positions.length > 0 ? (
                  <PremiumDropdown
                    options={[
                      ...(form.jabatan && !positions.some((p) => p.nama_jabatan === form.jabatan)
                        ? [{ value: form.jabatan, label: form.jabatan, sublabel: 'Jabatan saat ini' }]
                        : []),
                      ...positions.map((p) => ({
                        value: p.nama_jabatan,
                        label: p.nama_jabatan,
                        sublabel: p.departemen,
                      })),
                    ]}
                    value={form.jabatan}
                    onChange={(v) => setForm({ ...form, jabatan: v })}
                    placeholder="Pilih jabatan..."
                    searchable
                    searchPlaceholder="Cari jabatan..."
                    className="w-full !py-2"
                    minWidth={180}
                  />
                ) : (
                  <input
                    required
                    value={form.jabatan}
                    onChange={(e) => setForm({ ...form, jabatan: e.target.value })}
                    placeholder="Security Guard / AO Dana / Admin..."
                    className="fl-input"
                  />
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>NIB / NIK Kerja (Angka)<Req /></label>
                <input
                  required
                  inputMode="decimal"
                  value={form.nib}
                  onChange={(e) => setForm({ ...form, nib: e.target.value.replace(/[^0-9.-]/g, '') })}
                  placeholder="20260401.0802"
                  className="fl-input font-mono-num"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>No. KTP / NIK (Wajib Angka)<Req /></label>
                <input
                  required
                  inputMode="numeric"
                  maxLength={16}
                  value={form.no_ktp}
                  onChange={(e) => setForm({ ...form, no_ktp: e.target.value.replace(/\D/g, '') })}
                  placeholder="16 digit angka NIK"
                  className="fl-input font-mono-num"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>No. HP (Angka)<Req /></label>
                <input
                  required
                  inputMode="numeric"
                  value={form.no_hp}
                  onChange={(e) => setForm({ ...form, no_hp: e.target.value.replace(/[^0-9+]/g, '') })}
                  placeholder="0812xxxxxxxx"
                  className="fl-input font-mono-num"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Tempat Lahir<Req /></label>
                <input
                  required
                  value={form.tempat_lahir}
                  onChange={(e) => setForm({ ...form, tempat_lahir: e.target.value })}
                  placeholder="Semarang"
                  className="fl-input"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Tanggal Lahir<Req /></label>
                <input
                  required
                  type="date"
                  value={form.tanggal_lahir}
                  onChange={(e) => setForm({ ...form, tanggal_lahir: e.target.value })}
                  className="fl-input font-mono-num"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Jenis Kelamin<Req /></label>
                <PremiumDropdown
                  options={[
                    { value: 'Laki-laki', label: 'Laki-laki' },
                    { value: 'Perempuan', label: 'Perempuan' },
                  ]}
                  value={form.jenis_kelamin}
                  onChange={(v) => setForm({ ...form, jenis_kelamin: v })}
                  className="w-full !py-2"
                  minWidth={150}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Agama<Req /></label>
                <PremiumDropdown
                  options={(() => {
                    const list = religions.length > 0 ? religions.map((r) => r.nama_agama) : AGAMA_OPTIONS;
                    const merged = form.agama && !list.includes(form.agama) ? [form.agama, ...list] : list;
                    return merged.map((a) => ({ value: a, label: a }));
                  })()}
                  value={form.agama}
                  onChange={(v) => setForm({ ...form, agama: v })}
                  searchable
                  searchPlaceholder="Cari agama..."
                  className="w-full !py-2"
                  minWidth={150}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Status<Req /></label>
                <PremiumDropdown
                  options={STATUS_OPTIONS.map((s) => ({ value: s, label: s }))}
                  value={form.status_pernikahan}
                  onChange={(v) => setForm({ ...form, status_pernikahan: v })}
                  className="w-full !py-2"
                  minWidth={150}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Note (BSM / Handover)<Req /></label>
                <PremiumDropdown
                  options={[
                    { value: 'BSM', label: 'BSM' },
                    { value: 'Handover', label: 'Handover' },
                  ]}
                  value={form.note}
                  onChange={(v) => setForm({ ...form, note: v })}
                  className="w-full !py-2"
                  minWidth={150}
                />
              </div>

              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Alamat Lengkap<Req /></label>
                <textarea
                  required
                  rows={2}
                  value={form.alamat}
                  onChange={(e) => setForm({ ...form, alamat: e.target.value })}
                  placeholder="Jl. ..., RT/RW, Kel/Desa, Kecamatan, Kota/Kab"
                  className="fl-input"
                />
              </div>
            </div>
          </div>

          <div className="pt-2" style={{ borderTop: '1px solid var(--line)' }}>
            <div className="mb-3 text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--brand-blue)' }}>
              2. Data Bank, Rekening Pribadi &amp; Kepesertaan BPJS
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Bank Payroll<Req /></label>
                <PremiumDropdown
                  options={BANK_OPTIONS.map((b) => ({ value: b, label: b }))}
                  value={form.bank}
                  onChange={(v) => setForm({ ...form, bank: v })}
                  searchable
                  searchPlaceholder="Cari bank..."
                  className="w-full !py-2"
                  minWidth={150}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>No. Rekening<Req /></label>
                <input
                  required
                  value={form.no_rekening}
                  onChange={(e) => setForm({ ...form, no_rekening: e.target.value })}
                  placeholder="Nomor rekening payroll"
                  className="fl-input font-mono-num"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Rekening Pribadi</label>
                <input
                  value={form.rekening_pribadi}
                  onChange={(e) => setForm({ ...form, rekening_pribadi: e.target.value })}
                  placeholder="Misal: BRI - 0083010xxxx"
                  className="fl-input font-mono-num"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>NO KPK BPJSTK</label>
                <input
                  value={form.no_kpk_bpjstk}
                  onChange={(e) => setForm({ ...form, no_kpk_bpjstk: e.target.value })}
                  placeholder="Nomor KPJ / KPK BPJS Ketenagakerjaan"
                  className="fl-input font-mono-num"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>NO JKN BPJS KES</label>
                <input
                  value={form.no_jkn_bpjs_kes}
                  onChange={(e) => setForm({ ...form, no_jkn_bpjs_kes: e.target.value })}
                  placeholder="Nomor Kartu JKN BPJS Kesehatan (13 digit)"
                  className="fl-input font-mono-num"
                />
              </div>
            </div>
          </div>

          {!editing && (
            <div className="fl-panel-muted space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--brand-cyan)' }}>
                  3. Data Kontrak Awal — PKWT 1 (Sumber Join Date)
                </div>
                <div className="flex gap-1">
                  {[3, 6, 12].map((bln) => (
                    <button
                      key={bln}
                      type="button"
                      onClick={() => updatePkwtDates(form.pkwt1_tanggal_mulai, bln)}
                      className={`rounded px-2 py-0.5 text-[11px] font-semibold font-mono-num cursor-pointer ${
                        form.pkwt1_durasi_bulan === bln ? 'fl-btn-primary' : 'fl-btn-secondary'
                      }`}
                    >
                      {bln} Bulan
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-3">
                  <div className="mb-1 flex items-center justify-between">
                    <label className="block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Nomor Surat PKWT 1<Req /></label>
                    <button
                      type="button"
                      onClick={() => {
                        const off = offices.find((o) => o.id === form.office_id);
                        setForm({ ...form, pkwt1_nomor_surat: buildSuggestedNomorSurat(off?.kab_kota, form.pkwt1_tanggal_mulai, settings) });
                      }}
                      className="text-[11px] font-semibold hover:underline cursor-pointer"
                      style={{ color: 'var(--brand-blue)' }}
                    >
                      Auto-Format Nomor BSM
                    </button>
                  </div>
                  <input
                    required
                    value={form.pkwt1_nomor_surat}
                    onChange={(e) => setForm({ ...form, pkwt1_nomor_surat: e.target.value })}
                    placeholder="Contoh: 1549/KAB.REMBANG/SHRD-SPKWT/BPRBKKJATENG/XII/2026"
                    className="fl-input font-mono-num"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Mulai PKWT 1 (Join Date)<Req /></label>
                  <input
                    required
                    type="date"
                    value={form.pkwt1_tanggal_mulai}
                    onChange={(e) => updatePkwtDates(e.target.value, form.pkwt1_durasi_bulan)}
                    className="fl-input font-mono-num"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Durasi (Bulan)<Req /></label>
                  <input
                    required
                    type="number"
                    min={1}
                    max={60}
                    value={form.pkwt1_durasi_bulan}
                    onChange={(e) => updatePkwtDates(form.pkwt1_tanggal_mulai, Math.max(1, Number(e.target.value)))}
                    className="fl-input font-mono-num"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Selesai Kontrak<Req /></label>
                  <input
                    required
                    type="date"
                    value={form.pkwt1_tanggal_selesai}
                    onChange={(e) => setForm({ ...form, pkwt1_tanggal_selesai: e.target.value })}
                    className="fl-input font-mono-num"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Upah Pokok<Req /></label>
                  <RupiahInput
                    required
                    value={form.pkwt1_upah_pokok}
                    onChange={(v) => setForm({ ...form, pkwt1_upah_pokok: v })}
                    suffix="/ bln"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Uang Makan<Req /></label>
                  <RupiahInput
                    required
                    value={form.pkwt1_uang_makan}
                    onChange={(v) => setForm({ ...form, pkwt1_uang_makan: v })}
                    suffix="/ hari"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Keterangan</label>
                  <input
                    value={form.pkwt1_keterangan}
                    onChange={(e) => setForm({ ...form, pkwt1_keterangan: e.target.value })}
                    className="fl-input"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2" style={{ borderTop: '1px solid var(--line)' }}>
            <button type="button" onClick={onClose} className="fl-btn fl-btn-secondary">
              Batal
            </button>
            <button type="submit" disabled={saving} className="fl-btn fl-btn-primary">
              {saving ? 'Menyimpan...' : editing ? 'Simpan Perubahan Data' : 'Simpan Karyawan & PKWT 1'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface ExtendPkwtModalProps {
  employee: Employee | null;
  settings?: AppSettings | null;
  onClose: () => void;
  onExtended: (updatedEmp: Employee, openPreviewAfter: boolean) => Promise<void>;
}

export const ExtendPkwtModal: React.FC<ExtendPkwtModalProps> = ({ employee, settings, onClose, onExtended }) => {
  const defUpah = settings?.default_upah_pokok ?? 0;
  const defMakan = settings?.default_uang_makan ?? 0;
  const [startDate, setStartDate] = useState('');
  const [durasi, setDurasi] = useState(6);
  const [endDate, setEndDate] = useState('');
  const [nomorSurat, setNomorSurat] = useState('');
  const [upahPokok, setUpahPokok] = useState(defUpah);
  const [uangMakan, setUangMakan] = useState(defMakan);
  const [keterangan, setKeterangan] = useState('');
  const [openSuratAfter, setOpenSuratAfter] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!employee) return;
    const nextKe = (employee.current_pkwt_ke || 0) + 1;
    const defStart = nextDayISO(employee.current_tanggal_selesai);
    setStartDate(defStart);
    setDurasi(6);
    setEndDate(addMonthsDate(defStart, 6));
    setNomorSurat(buildSuggestedNomorSurat(employee.office?.kab_kota, defStart, settings));
    setUpahPokok(employee.current_pkwt?.upah_pokok ?? defUpah);
    setUangMakan(employee.current_pkwt?.uang_makan ?? defMakan);
    setKeterangan(`Perpanjangan PKWT ${nextKe}`);
    setError('');
  }, [employee, settings, defUpah, defMakan]);

  if (!employee) return null;

  const nextKe = (employee.current_pkwt_ke || 0) + 1;

  const applyDates = (s: string, d: number) => {
    setStartDate(s);
    setDurasi(d);
    setEndDate(addMonthsDate(s, d));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nomorSurat.trim()) {
      setError('Nomor Surat PKWT wajib diisi terlebih dahulu.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await api.extendPkwt(employee.id, {
        tanggal_mulai: startDate,
        durasi_bulan: durasi,
        tanggal_selesai: endDate,
        nomor_surat: nomorSurat.trim(),
        upah_pokok: upahPokok,
        uang_makan: uangMakan,
        keterangan,
      });
      await onExtended(res.employee, openSuratAfter);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memperpanjang PKWT.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bsm-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fl-panel bsm-modal-panel w-full max-w-lg" style={{ borderColor: 'var(--line-strong)' }}>
        <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-md"
              style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-cyan)' }}
            >
              <RefreshCw className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold" style={{ color: 'var(--text)' }}>
                Perpanjang ke PKWT {nextKe} (PKWT {toRoman(nextKe)})
              </h3>
              <p className="text-xs" style={{ color: 'var(--text-3)' }}>
                {employee.nama_karyawan} ({employee.nib}) · {employee.nama_area}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="fl-btn fl-btn-ghost !p-1.5">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error && <div className="badge-merah rounded-md px-3 py-2 text-xs">{error}</div>}

          <div className="fl-panel-muted grid grid-cols-2 gap-3 p-3 text-xs">
            <div>
              <div style={{ color: 'var(--text-3)' }}>Kontrak Saat Ini</div>
              <div className="font-mono-num font-bold" style={{ color: 'var(--text)' }}>
                {employee.current_pkwt_label} ({employee.current_durasi_bulan} bln)
              </div>
              <div className="font-mono-num text-[11px]" style={{ color: 'var(--text-3)' }}>
                Berakhir: {formatShortDate(employee.current_tanggal_selesai)}
              </div>
            </div>
            <div>
              <div style={{ color: 'var(--text-3)' }}>Join Date (PKWT 1)</div>
              <div className="font-mono-num font-bold" style={{ color: 'var(--text)' }}>
                {formatShortDate(employee.join_date)}
              </div>
              <div className="font-mono-num text-[11px]" style={{ color: 'var(--text-3)' }}>
                Masa kerja: {employee.masa_kerja}
              </div>
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="block text-xs font-semibold" style={{ color: 'var(--brand-cyan)' }}>
                1. Input Nomor Surat PKWT {nextKe} (Wajib — Masuk ke Menu Cetak PKWT)<Req />
              </label>
              <button
                type="button"
                onClick={() => setNomorSurat(buildSuggestedNomorSurat(employee.office?.kab_kota, startDate, settings))}
                className="text-[11px] font-semibold hover:underline cursor-pointer"
                style={{ color: 'var(--brand-cyan)' }}
              >
                Generate Format BSM
              </button>
            </div>
            <input
              required
              value={nomorSurat}
              onChange={(e) => setNomorSurat(e.target.value)}
              placeholder="Contoh: 1549/KAB.REMBANG/SHRD-SPKWT/BPRBKKJATENG/XII/2026"
              className="fl-input font-mono-num"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
              2. Pilih Tambahan Durasi PKWT {nextKe}
            </label>
            <div className="grid grid-cols-4 gap-2">
              {[3, 6, 12, 24].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => applyDates(startDate, m)}
                  className={`rounded-md py-2 text-xs font-mono-num font-semibold cursor-pointer ${
                    durasi === m ? 'fl-btn-primary' : 'fl-btn-secondary'
                  }`}
                >
                  +{m} Bulan
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Mulai PKWT {nextKe}<Req /></label>
              <input
                required
                type="date"
                value={startDate}
                onChange={(e) => applyDates(e.target.value, durasi)}
                className="fl-input font-mono-num"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Durasi (Bln)<Req /></label>
              <input
                required
                type="number"
                min={1}
                max={60}
                value={durasi}
                onChange={(e) => applyDates(startDate, Math.max(1, Number(e.target.value)))}
                className="fl-input font-mono-num"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Selesai Kontrak<Req /></label>
              <input
                required
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="fl-input font-mono-num"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Upah Pokok<Req /></label>
              <RupiahInput value={upahPokok} onChange={setUpahPokok} suffix="/ bln" required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Uang Makan<Req /></label>
              <RupiahInput value={uangMakan} onChange={setUangMakan} suffix="/ hari" required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>Keterangan</label>
              <input
                value={keterangan}
                onChange={(e) => setKeterangan(e.target.value)}
                className="fl-input"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer" style={{ color: 'var(--text-2)' }}>
            <input
              type="checkbox"
              checked={openSuratAfter}
              onChange={(e) => setOpenSuratAfter(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#0056d6]"
            />
            Buka Preview &amp; Download File Surat PKWT {nextKe} (.docx) otomatis setelah disimpan
          </label>

          <div className="flex justify-end gap-2 pt-2" style={{ borderTop: '1px solid var(--line)' }}>
            <button type="button" onClick={onClose} className="fl-btn fl-btn-secondary">
              Batal
            </button>
            <button type="submit" disabled={saving} className="fl-btn fl-btn-primary">
              {saving ? 'Memproses...' : `Simpan Perpanjangan PKWT ${nextKe}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface ResignModalProps {
  targets: Employee[];
  onClose: () => void;
  onProcessed: () => Promise<void>;
}

const EXIT_CATEGORIES: Array<{ value: ExitCategory; label: string; hint: string }> = [
  {
    value: 'Berhenti Sebelum Habis Kontrak',
    label: 'Berhenti Sebelum Habis Kontrak',
    hint: 'Pemberhentian dini saat masa PKWT masih aktif',
  },
  { value: 'Dikeluarkan', label: 'Dikeluarkan / PHK', hint: 'Pelanggaran SOP / evaluasi kinerja' },
  { value: 'Resign', label: 'Resign', hint: 'Pengunduran diri karyawan' },
  { value: 'Mengundurkan Diri', label: 'Mengundurkan Diri', hint: 'Permohonan resmi tertulis' },
  { value: 'Habis Kontrak', label: 'Habis Kontrak', hint: 'Tidak diperpanjang setelah PKWT selesai' },
];

const QUICK_REASONS = [
  'Evaluasi kinerja tidak memenuhi target User/Mitra',
  'Pelanggaran SOP / indisipliner (SP / mangkir)',
  'Permintaan penghentian dari User / Klien',
  'Efisiensi / pengurangan kuota penempatan',
  'Mengundurkan diri sebelum masa kontrak berakhir',
];

export const ResignModal: React.FC<ResignModalProps> = ({ targets, onClose, onProcessed }) => {
  const hasActiveContract = targets.some((t) => (t.sisa_kontrak_hari ?? 0) > 0);
  const [kategori, setKategori] = useState<ExitCategory>('Berhenti Sebelum Habis Kontrak');
  const [tanggalResign, setTanggalResign] = useState(new Date().toISOString().slice(0, 10));
  const [alasan, setAlasan] = useState('');
  const [keteranganTambahan, setKeteranganTambahan] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (targets.length > 0) {
      setKategori(hasActiveContract ? 'Berhenti Sebelum Habis Kontrak' : 'Habis Kontrak');
      setTanggalResign(new Date().toISOString().slice(0, 10));
      setAlasan('');
      setKeteranganTambahan('');
      setError('');
    }
  }, [targets, hasActiveContract]);

  if (targets.length === 0) return null;

  const isReasonRequired = kategori === 'Berhenti Sebelum Habis Kontrak' || kategori === 'Dikeluarkan';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isReasonRequired && !alasan.trim()) {
      setError('Alasan pemberhentian wajib diisi agar tercatat jelas di database arsip.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.processResign({
        employee_ids: targets.map((t) => t.id),
        kategori_keluar: kategori,
        tanggal_resign: tanggalResign,
        alasan: alasan.trim(),
        keterangan_tambahan: keteranganTambahan.trim(),
      });
      await onProcessed();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memproses pemberhentian karyawan.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bsm-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fl-panel bsm-modal-panel max-h-[92vh] w-full max-w-xl overflow-y-auto" style={{ borderColor: 'var(--red-border)' }}>
        <div
          className="flex items-center justify-between px-5 py-4"
          style={{ background: 'var(--red-bg)', borderBottom: '1px solid var(--red-border)' }}
        >
          <div className="flex items-center gap-2.5">
            <UserMinus className="h-5 w-5" style={{ color: 'var(--red)' }} />
            <div>
              <h3 className="font-display text-base font-bold" style={{ color: 'var(--red-text)' }}>
                Berhentikan Karyawan / Proses Keluar
              </h3>
              <p className="text-xs" style={{ color: 'var(--text-2)' }}>
                {targets.length === 1
                  ? `${targets[0].nama_karyawan} (${targets[0].nib}) akan dipindahkan ke Arsip Keluar.`
                  : `${targets.length} karyawan dipilih akan dipindahkan ke Database Arsip Keluar.`}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="fl-btn fl-btn-ghost !p-1.5">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error && <div className="badge-merah rounded-md px-3 py-2 text-xs font-medium">{error}</div>}

          <div className="fl-panel-muted max-h-36 overflow-y-auto p-3 space-y-2">
            {targets.map((emp) => {
              const masihAktif = (emp.sisa_kontrak_hari ?? 0) > 0;
              return (
                <div key={emp.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold" style={{ color: 'var(--text)' }}>{emp.nama_karyawan}</span>
                    <span className="ml-1.5 text-[11px]" style={{ color: 'var(--text-3)' }}>
                      {emp.nib} · {emp.nama_area}
                    </span>
                  </div>
                  <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${masihAktif ? 'badge-kuning' : 'badge-merah'}`}>
                    {masihAktif
                      ? `Sisa ${emp.sisa_kontrak_hari} hari (s.d. ${formatShortDate(emp.current_tanggal_selesai)})`
                      : `Kontrak ${formatSisaKontrak(emp.sisa_kontrak_hari)}`}
                  </span>
                </div>
              );
            })}
          </div>

          {hasActiveContract && (
            <div className="badge-kuning flex items-start gap-2 rounded-lg px-3 py-2.5 text-xs">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <strong>Pemberhentian Sebelum Habis Kontrak:</strong> Karyawan masih memiliki sisa masa kontrak aktif. Pastikan tanggal efektif keluar dan alasan tertulis diisi dengan lengkap.
              </div>
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
              1. Pilih Kategori Pemberhentian / Keluar<Req />
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {EXIT_CATEGORIES.map((opt) => {
                const selected = kategori === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setKategori(opt.value)}
                    className={`rounded-lg px-3 py-2 text-left transition cursor-pointer ${
                      opt.value === 'Berhenti Sebelum Habis Kontrak' ? 'sm:col-span-2' : ''
                    } ${selected ? 'badge-merah ring-1 ring-[var(--red)]' : 'fl-btn-secondary'}`}
                  >
                    <div className="text-xs font-bold">{opt.label}</div>
                    <div className="text-[11px] opacity-80">{opt.hint}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
              2. Tanggal Efektif Berhenti / Resign<Req />
            </label>
            <input
              required
              type="date"
              value={tanggalResign}
              onChange={(e) => setTanggalResign(e.target.value)}
              className="fl-input font-mono-num"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
              3. Alasan Pemberhentian / Keterangan Arsip {isReasonRequired ? <Req /> : '(Opsional)'}
            </label>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {QUICK_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAlasan(preset)}
                  className="rounded-full px-2.5 py-1 text-[11px] font-medium transition hover:border-[var(--brand-blue)] cursor-pointer"
                  style={{
                    background: alasan === preset ? 'var(--brand-blue-soft)' : 'var(--surface-2)',
                    color: alasan === preset ? 'var(--brand-blue)' : 'var(--text-2)',
                    border: '1px solid var(--line)',
                  }}
                >
                  + {preset}
                </button>
              ))}
            </div>
            <textarea
              rows={3}
              required={isReasonRequired}
              value={alasan}
              onChange={(e) => setAlasan(e.target.value)}
              placeholder="Tuliskan alasan detail pemberhentian sebelum kontrak berakhir / resign / evaluasi..."
              className="fl-input"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
              4. Keterangan Tambahan (Opsional — mis. serah terima ID Card / seragam)
            </label>
            <input
              value={keteranganTambahan}
              onChange={(e) => setKeteranganTambahan(e.target.value)}
              placeholder="Contoh: Seragam & ID Card telah dikembalikan lengkap"
              className="fl-input"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2" style={{ borderTop: '1px solid var(--line)' }}>
            <button type="button" onClick={onClose} className="fl-btn fl-btn-secondary">
              Batal
            </button>
            <button type="submit" disabled={saving} className="fl-btn fl-btn-danger">
              {saving ? 'Memproses...' : 'Simpan & Pindahkan ke Arsip Keluar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface EditResignModalProps {
  employee: Employee | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export const EditResignModal: React.FC<EditResignModalProps> = ({ employee, onClose, onSaved }) => {
  const [kategori, setKategori] = useState<ExitCategory>('Resign');
  const [tanggalResign, setTanggalResign] = useState('');
  const [alasan, setAlasan] = useState('');
  const [keteranganTambahan, setKeteranganTambahan] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!employee) return;
    setKategori(employee.kategori_keluar || 'Resign');
    setTanggalResign(employee.tanggal_resign || new Date().toISOString().slice(0, 10));
    setAlasan(employee.alasan_keluar || '');
    setKeteranganTambahan(employee.keterangan_keluar || employee.resignation?.keterangan_tambahan || '');
    setError('');
  }, [employee]);

  if (!employee) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tanggalResign) {
      setError('Tanggal keluar wajib diisi.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.updateResignation(employee.id, {
        kategori_keluar: kategori,
        tanggal_resign: tanggalResign,
        alasan: alasan.trim(),
        keterangan_tambahan: keteranganTambahan.trim(),
      });
      await onSaved();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui data keluar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bsm-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fl-panel bsm-modal-panel max-h-[92vh] w-full max-w-lg overflow-y-auto" style={{ borderColor: 'var(--line-strong)' }}>
        <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--line)' }}>
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg" style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}>
              <Edit3 className="h-4 w-4" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold" style={{ color: 'var(--text)' }}>
                Edit Data Karyawan Keluar
              </h3>
              <p className="text-xs" style={{ color: 'var(--text-3)' }}>
                {employee.nama_karyawan} ({employee.nib}) · {employee.nama_area}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="fl-btn fl-btn-ghost !p-1.5">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          {error && <div className="badge-merah rounded-lg px-3 py-2 text-xs font-medium">{error}</div>}

          <div>
            <label className="mb-1.5 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
              Kategori Keluar<Req />
            </label>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {EXIT_CATEGORIES.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setKategori(opt.value)}
                  className={`rounded-lg px-3 py-2 text-left text-xs font-semibold transition cursor-pointer ${
                    opt.value === 'Berhenti Sebelum Habis Kontrak' ? 'sm:col-span-2' : ''
                  } ${kategori === opt.value ? 'badge-merah ring-1 ring-[var(--red)]' : 'fl-btn-secondary'}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
              Tanggal Keluar / Resign<Req />
            </label>
            <input
              required
              type="date"
              value={tanggalResign}
              onChange={(e) => setTanggalResign(e.target.value)}
              className="fl-input font-mono-num"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
              Alasan Keluar
            </label>
            <textarea
              rows={3}
              value={alasan}
              onChange={(e) => setAlasan(e.target.value)}
              placeholder="Perbarui alasan pengunduran diri / pemberhentian..."
              className="fl-input"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
              Keterangan Tambahan
            </label>
            <input
              value={keteranganTambahan}
              onChange={(e) => setKeteranganTambahan(e.target.value)}
              placeholder="Catatan administrasi, serah terima aset, dll."
              className="fl-input"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2" style={{ borderTop: '1px solid var(--line)' }}>
            <button type="button" onClick={onClose} className="fl-btn fl-btn-secondary">
              Batal
            </button>
            <button type="submit" disabled={saving} className="fl-btn fl-btn-primary">
              {saving ? 'Menyimpan...' : 'Simpan Perubahan Data Keluar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface CancelResignModalProps {
  employee: Employee | null;
  onClose: () => void;
  onConfirmed: (emp: Employee) => Promise<void>;
}

export const CancelResignModal: React.FC<CancelResignModalProps> = ({ employee, onClose, onConfirmed }) => {
  const [alasanPembatalan, setAlasanPembatalan] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (employee) {
      setAlasanPembatalan('');
      setError('');
    }
  }, [employee]);

  if (!employee) return null;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.restoreEmployee(employee.id, alasanPembatalan.trim() || 'Pembatalan status keluar oleh HR Admin');
      await onConfirmed(employee);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal membatalkan status keluar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bsm-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fl-panel bsm-modal-panel w-full max-w-lg overflow-hidden" style={{ borderColor: 'var(--green-border)' }}>
        <div
          className="flex items-center justify-between px-5 py-4"
          style={{ background: 'var(--green-bg)', borderBottom: '1px solid var(--green-border)' }}
        >
          <div className="flex items-center gap-2.5">
            <RotateCcw className="h-5 w-5" style={{ color: 'var(--green)' }} />
            <div>
              <h3 className="font-display text-base font-bold" style={{ color: 'var(--green-text)' }}>
                Batalkan Status Keluar &amp; Aktifkan Kembali
              </h3>
              <p className="text-xs" style={{ color: 'var(--text-2)' }}>
                Konfirmasi pengembalian {employee.nama_karyawan} ({employee.nib}) ke Data Karyawan Aktif.
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="fl-btn fl-btn-ghost !p-1.5">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="space-y-4 p-5">
          {error && <div className="badge-merah rounded-lg px-3 py-2 text-xs">{error}</div>}

          <div className="fl-panel-muted space-y-2 p-3.5 text-xs" style={{ color: 'var(--text-2)' }}>
            <div className="font-semibold" style={{ color: 'var(--text)' }}>Konsekuensi tindakan ini:</div>
            <ul className="list-disc space-y-1 pl-4">
              <li>Status karyawan diubah kembali menjadi <strong>Aktif</strong> dan muncul di daftar Data Karyawan Aktif.</li>
              <li>ID asli dan NIB (<strong>{employee.nib}</strong>) dipertahankan utuh <strong>tanpa membuat duplikasi</strong>.</li>
              <li>Riwayat keluar sebelumnya ({employee.kategori_keluar} · {formatShortDate(employee.tanggal_resign)}) tetap tersimpan di <strong>Riwayat Audit</strong>.</li>
              <li>KPI Dashboard, grafik manpower, sebaran peta, dan Live Report langsung diperbarui otomatis.</li>
            </ul>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--text-2)' }}>
              Catatan / Alasan Pembatalan Status Keluar
            </label>
            <textarea
              rows={2}
              value={alasanPembatalan}
              onChange={(e) => setAlasanPembatalan(e.target.value)}
              placeholder="Contoh: Karyawan membatalkan pengunduran diri / kesalahan input offboarding..."
              className="fl-input"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2" style={{ borderTop: '1px solid var(--line)' }}>
            <button type="button" onClick={onClose} className="fl-btn fl-btn-secondary">
              Batal
            </button>
            <button type="submit" disabled={saving} className="fl-btn fl-btn-primary">
              <RotateCcw className="h-3.5 w-3.5" />
              {saving ? 'Memproses...' : 'Ya, Batalkan Status Keluar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface EmployeeDetailDrawerProps {
  employee: Employee | null;
  onClose: () => void;
  onOpenEdit?: (emp: Employee) => void;
  onOpenExtend: (emp: Employee) => void;
  onOpenTerminate?: (emp: Employee) => void;
  onOpenEditResign?: (emp: Employee) => void;
  onOpenCancelResign?: (emp: Employee) => void;
  onOpenPkwtPreview: (emp: Employee, pkwt?: PkwtContract) => void;
  onDeletePkwt: (pkwtId: number, employeeId: number) => Promise<void>;
}

export const EmployeeDetailDrawer: React.FC<EmployeeDetailDrawerProps> = ({
  employee,
  onClose,
  onOpenEdit,
  onOpenExtend,
  onOpenTerminate,
  onOpenEditResign,
  onOpenCancelResign,
  onOpenPkwtPreview,
  onDeletePkwt,
}) => {
  const [hideSensitive, setHideSensitive] = useState(true);

  useEffect(() => {
    setHideSensitive(true);
  }, [employee?.id]);

  useEffect(() => {
    if (!employee) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [employee, onClose]);

  if (!employee) return null;

  const rows: Array<[string, string]> = [
    ['Area Penempatan', `${employee.nama_area} (${employee.nama_kantor})`],
    ['NIB / NIK Kerja', hideSensitive ? maskSensitive(employee.nib, 4) : employee.nib],
    ['No. KTP (NIK)', hideSensitive ? maskSensitive(employee.no_ktp, 4) : employee.no_ktp],
    ['Jabatan', employee.jabatan],
    ['Note', employee.note],
    ['Tempat, Tgl Lahir', `${employee.tempat_lahir}, ${formatLongDate(employee.tanggal_lahir)}`],
    ['Jenis Kelamin', employee.jenis_kelamin],
    ['Agama', employee.agama],
    ['Status', employee.status_pernikahan],
    ['No. HP', employee.no_hp],
    ['Alamat', employee.alamat],
    ['Bank & No. Rekening', `${employee.bank} — ${hideSensitive ? maskSensitive(employee.no_rekening, 4) : employee.no_rekening}`],
    ['Rekening Pribadi', employee.rekening_pribadi ? (hideSensitive ? maskSensitive(employee.rekening_pribadi, 4) : employee.rekening_pribadi) : '-'],
    ['NO KPK BPJSTK', employee.no_kpk_bpjstk ? (hideSensitive ? maskSensitive(employee.no_kpk_bpjstk, 4) : employee.no_kpk_bpjstk) : '-'],
    ['NO JKN BPJS KES', employee.no_jkn_bpjs_kes ? (hideSensitive ? maskSensitive(employee.no_jkn_bpjs_kes, 4) : employee.no_jkn_bpjs_kes) : '-'],
    ['Join Date (PKWT 1)', formatLongDate(employee.join_date)],
    ['Masa Kerja', employee.masa_kerja],
  ];

  const auditHistory = employee.resignation_history || [];

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="bsm-modal-backdrop fixed inset-0" onClick={onClose} />
      <aside
        className="bsm-drawer-panel relative z-10 flex h-full w-full max-w-2xl flex-col shadow-2xl"
        style={{ background: 'var(--surface)', borderLeft: '1px solid var(--line-strong)' }}
      >
        <div
          className="flex shrink-0 items-center justify-between gap-3 px-5 py-4"
          style={{ background: 'var(--surface)', borderBottom: '1px solid var(--line)' }}
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display truncate text-base font-bold" style={{ color: 'var(--text)' }}>
                {employee.nama_karyawan}
              </h3>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold uppercase ${
                  employee.status_karyawan === 'keluar'
                    ? 'badge-merah'
                    : employee.status_sisa_kontrak === 'merah'
                    ? 'badge-merah'
                    : employee.status_sisa_kontrak === 'kuning'
                    ? 'badge-kuning'
                    : 'badge-hijau'
                }`}
              >
                {employee.status_karyawan === 'keluar'
                  ? `KELUAR · ${employee.kategori_keluar}`
                  : `AKTIF · ${formatSisaKontrak(employee.sisa_kontrak_hari)}`}
              </span>
            </div>
            <p className="font-mono-num mt-0.5 text-xs" style={{ color: 'var(--text-3)' }}>
              {hideSensitive ? maskSensitive(employee.nib, 4) : employee.nib} · {employee.jabatan} · {employee.nama_area}
            </p>
          </div>
          <button type="button" onClick={onClose} className="fl-btn fl-btn-ghost !p-1.5" aria-label="Tutup Drawer">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          className="flex shrink-0 flex-wrap items-center gap-2 px-5 py-3"
          style={{ background: 'var(--surface-2)', borderBottom: '1px solid var(--line)' }}
        >
          <button
            type="button"
            onClick={() => setHideSensitive((v) => !v)}
            className="fl-btn fl-btn-secondary !py-1.5 !text-xs"
            title={hideSensitive ? 'Tampilkan NIB, KTP, No. Rekening & BPJS' : 'Sembunyikan NIB, KTP, No. Rekening & BPJS'}
          >
            {hideSensitive ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            {hideSensitive ? 'Tampilkan ID' : 'Sensor ID'}
          </button>
          {employee.status_karyawan === 'aktif' ? (
            <>
              {onOpenEdit && (
                <button type="button" onClick={() => onOpenEdit(employee)} className="fl-btn fl-btn-secondary !py-1.5 !text-xs">
                  <Edit3 className="h-3.5 w-3.5" /> Edit Profil
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenExtend(employee);
                }}
                className="fl-btn fl-btn-primary !py-1.5 !text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Perpanjang ke PKWT {employee.current_pkwt_ke + 1}
              </button>
              {onOpenTerminate && (
                <button type="button" onClick={() => onOpenTerminate(employee)} className="fl-btn fl-btn-danger ml-auto !py-1.5 !text-xs">
                  <UserMinus className="h-3.5 w-3.5" /> Berhentikan
                </button>
              )}
            </>
          ) : (
            <>
              {onOpenEditResign && (
                <button type="button" onClick={() => onOpenEditResign(employee)} className="fl-btn fl-btn-secondary !py-1.5 !text-xs">
                  <Edit3 className="h-3.5 w-3.5" /> Edit Data Keluar
                </button>
              )}
              {onOpenCancelResign && (
                <button type="button" onClick={() => onOpenCancelResign(employee)} className="fl-btn fl-btn-primary !py-1.5 !text-xs">
                  <RotateCcw className="h-3.5 w-3.5" /> Batalkan Status Keluar
                </button>
              )}
            </>
          )}
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {employee.status_karyawan === 'keluar' && (
            <div className="badge-merah rounded-xl p-3.5 text-xs space-y-1">
              <div className="font-bold">Status Keluar — {employee.kategori_keluar}</div>
              <div className="font-mono-num">Tanggal Efektif Keluar: <strong>{formatLongDate(employee.tanggal_resign)}</strong></div>
              <div>Alasan: {employee.alasan_keluar || '-'}</div>
              {(employee.keterangan_keluar || employee.resignation?.keterangan_tambahan) && (
                <div>Keterangan Tambahan: {employee.keterangan_keluar || employee.resignation?.keterangan_tambahan}</div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {rows.map(([label, val]) => (
              <div key={label} className="fl-panel-muted px-3 py-2 text-xs">
                <div className="text-[10.5px] font-medium uppercase tracking-wider" style={{ color: 'var(--text-3)' }}>{label}</div>
                <div className="mt-0.5 font-medium" style={{ color: 'var(--text)' }}>{val}</div>
              </div>
            ))}
          </div>

          <div>
            <div className="mb-2.5">
              <h4 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                Riwayat Kontrak PKWT ({employee.pkwt_history.length} Tahap)
              </h4>
              <p className="text-xs" style={{ color: 'var(--text-3)' }}>
                Klik Preview atau Unduh .DOCX untuk mencetak surat kontrak resmi.
              </p>
            </div>

            <div className="space-y-2">
              {employee.pkwt_history.map((p) => {
                const isLatest = p.pkwt_ke === employee.current_pkwt_ke;
                return (
                  <div
                    key={p.id}
                    className="fl-panel-muted flex flex-wrap items-center justify-between gap-3 p-3 text-xs"
                    style={isLatest ? { borderColor: 'var(--brand-blue)' } : undefined}
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold" style={{ color: 'var(--brand-blue)' }}>
                          PKWT {p.pkwt_ke} (PKWT {toRoman(p.pkwt_ke)})
                        </span>
                        {p.pkwt_ke === 1 && (
                          <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ background: 'var(--brand-blue-soft)', color: 'var(--brand-blue)' }}>
                            JOIN DATE
                          </span>
                        )}
                        {isLatest && (
                          <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ background: 'var(--brand-blue)', color: '#fff' }}>
                            TERBARU
                          </span>
                        )}
                      </div>
                      <div className="font-mono-num text-[11.5px]" style={{ color: 'var(--text)' }}>
                        <Calendar className="mr-1 inline h-3 w-3" />
                        {formatShortDate(p.tanggal_mulai)} s.d. {formatShortDate(p.tanggal_selesai)} · <strong>{p.durasi_bulan} Bulan</strong>
                      </div>
                      <div className="font-mono-num text-[11px]" style={{ color: 'var(--text-3)' }}>
                        No. {p.nomor_surat} · {formatRupiah(p.upah_pokok ?? 2386305)}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenPkwtPreview(employee, p)}
                        className="fl-btn fl-btn-secondary !px-2.5 !py-1 !text-[11px]"
                      >
                        <FileText className="h-3 w-3" /> Preview
                      </button>
                      <a href={api.getPkwtDownloadUrl(p.id)} className="fl-btn fl-btn-primary !px-2.5 !py-1 !text-[11px]">
                        <Download className="h-3 w-3" /> .DOCX
                      </a>
                      {p.pkwt_ke > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeletePkwt(p.id, employee.id)}
                          className="fl-btn fl-btn-ghost !p-1.5 hover:!text-[var(--red)]"
                          title="Hapus PKWT ini"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {auditHistory.length > 0 && (
            <div>
              <div className="mb-2 flex items-center gap-2">
                <History className="h-4 w-4" style={{ color: 'var(--text-3)' }} />
                <h4 className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                  Riwayat Audit Keluar &amp; Pembatalan ({auditHistory.length})
                </h4>
              </div>
              <div className="space-y-2">
                {auditHistory.map((h) => (
                  <div key={h.id} className="fl-panel-muted p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold" style={{ color: 'var(--text)' }}>
                        {h.kategori_keluar} · {formatShortDate(h.tanggal_resign)}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${h.status_riwayat === 'dibatalkan' ? 'badge-hijau' : 'badge-merah'}`}>
                        {h.status_riwayat === 'dibatalkan' ? 'Dibatalkan (Aktif Kembali)' : 'Aktif Keluar'}
                      </span>
                    </div>
                    {h.alasan && <div style={{ color: 'var(--text-2)' }}>Alasan keluar: {h.alasan}</div>}
                    {h.keterangan_tambahan && <div style={{ color: 'var(--text-3)' }}>Catatan: {h.keterangan_tambahan}</div>}
                    {h.status_riwayat === 'dibatalkan' && (
                      <div className="pt-1 text-[11px] font-medium" style={{ color: 'var(--green-text)' }}>
                        Catatan pembatalan: {h.alasan_pembatalan || '-'}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};

export const EmployeeDetailModal = EmployeeDetailDrawer;

interface PkwtPreviewModalProps {
  employee: Employee | null;
  initialPkwt: PkwtContract | null;
  signer: PkwtSignerConfig;
  settings?: AppSettings | null;
  docFont: PkwtDocFont;
  onChangeDocFont: (font: PkwtDocFont) => void;
  onClose: () => void;
}

export const PkwtPreviewModal: React.FC<PkwtPreviewModalProps> = ({
  employee,
  initialPkwt,
  signer,
  settings,
  docFont,
  onChangeDocFont,
  onClose,
}) => {
  const [selectedPkwtId, setSelectedPkwtId] = useState<number | null>(null);

  useEffect(() => {
    if (!employee) return;
    if (initialPkwt) {
      setSelectedPkwtId(initialPkwt.id);
    } else if (employee.current_pkwt) {
      setSelectedPkwtId(employee.current_pkwt.id);
    }
  }, [employee, initialPkwt]);

  if (!employee) return null;

  const pkwt =
    employee.pkwt_history.find((p) => p.id === selectedPkwtId) ||
    employee.current_pkwt ||
    employee.pkwt_history[0];

  if (!pkwt) return null;

  return (
    <div className="bsm-modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fl-panel bsm-modal-panel flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden" style={{ borderColor: 'var(--line-strong)' }}>
        <div
          className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
          style={{ background: 'var(--surface)', borderBottom: '1px solid var(--line)' }}
        >
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4" style={{ color: 'var(--brand-cyan)' }} />
              <span className="font-display text-sm font-bold" style={{ color: 'var(--text)' }}>
                SPKWT — {employee.nama_karyawan}
              </span>
            </div>
            <PremiumDropdown
              options={employee.pkwt_history.map((item) => ({
                value: String(item.id),
                label: `PKWT ${item.pkwt_ke} · ${item.nomor_surat}`,
              }))}
              value={String(pkwt.id)}
              onChange={(v) => setSelectedPkwtId(Number(v))}
              minWidth={240}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="flex items-center gap-1 rounded-lg p-0.5"
              style={{ background: 'var(--surface-2)', border: '1px solid var(--line)' }}
            >
              <Type className="ml-1.5 h-3.5 w-3.5" style={{ color: 'var(--text-3)' }} />
              {(['Calibri', 'Times New Roman'] as PkwtDocFont[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => onChangeDocFont(f)}
                  className="rounded-md px-2 py-1 text-[11px] font-semibold cursor-pointer"
                  style={{
                    background: docFont === f ? 'var(--brand-blue)' : 'transparent',
                    color: docFont === f ? '#ffffff' : 'var(--text-2)',
                  }}
                >
                  {f}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="fl-btn fl-btn-secondary !py-1.5 !text-xs"
            >
              <Printer className="h-3.5 w-3.5" /> Cetak / PDF
            </button>
            <a
              href={api.getPkwtDownloadUrl(pkwt.id, signer, docFont)}
              className="fl-btn fl-btn-primary !py-1.5 !text-xs"
            >
              <Download className="h-3.5 w-3.5" /> Download Word (.DOCX)
            </a>
            <button type="button" onClick={onClose} className="fl-btn fl-btn-ghost !p-1.5">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-5 sm:p-8" style={{ background: 'var(--bg-subtle)' }}>
          <PkwtDocumentSheet employee={employee} pkwt={pkwt} signer={signer} settings={settings} docFont={docFont} />
        </div>
      </div>
    </div>
  );
};
