import React from 'react';
import type { AppSettings, Employee, PkwtContract, PkwtDocFont, PkwtSignerConfig } from '../types';
import { formatLongDate } from '../utils/format';

interface PkwtDocumentSheetProps {
  employee: Employee;
  pkwt: PkwtContract;
  signer: PkwtSignerConfig;
  settings?: AppSettings | null;
  docFont?: PkwtDocFont;
}

function formatSlashDate(iso?: string | null): string {
  if (!iso) return '-';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

function formatNumId(num?: number | null): string {
  const n = Math.max(0, Math.round(Number(num) || 0));
  return n.toLocaleString('id-ID');
}

function mapGenderCode(jk?: string): string {
  return String(jk || '').toLowerCase().startsWith('p') ? 'P' : 'L';
}

function mapStatusCode(st?: string): string {
  const s = String(st || '').toLowerCase();
  if (s.includes('belum')) return 'BK';
  if (s.includes('cerai hidup')) return 'CH';
  if (s.includes('cerai mati')) return 'CM';
  if (s.includes('menikah') || s === 'kw') return 'KW';
  return st || '-';
}

const Clause: React.FC<{ num: string; children: React.ReactNode }> = ({ num, children }) => (
  <div className="mb-2 flex gap-3 text-justify">
    <span className="w-9 shrink-0 font-normal">{num}</span>
    <div className="flex-1">{children}</div>
  </div>
);

export const PkwtDocumentSheet: React.FC<PkwtDocumentSheetProps> = ({
  employee,
  pkwt,
  signer,
  settings,
  docFont = 'Calibri',
}) => {
  const office = employee.office;
  const companyName = settings?.company_name || '';
  const userName = office?.nama_user || settings?.default_user_name || '';
  const userAddress = office?.alamat_user || settings?.default_user_address || '';
  const alamatCabang = office
    ? `${office.nama_jalan} ${office.nomor_jalan} ${office.desa} Kec. ${office.kecamatan} ${office.kab_kota} ${office.kode_pos}`.replace(/\s+/g, ' ').trim()
    : '-';
  const dibuatDi = office?.kab_kota || 'Kota Semarang';
  const tahunUmk = pkwt.tanggal_mulai ? pkwt.tanggal_mulai.slice(0, 4) : String(new Date().getFullYear());
  const upahPokok = pkwt.upah_pokok ?? settings?.default_upah_pokok ?? 0;
  const uangMakan = pkwt.uang_makan ?? settings?.default_uang_makan ?? 0;

  const fontStack =
    docFont === 'Times New Roman'
      ? '"Times New Roman", Times, Georgia, serif'
      : 'Calibri, "Segoe UI", Arial, sans-serif';
  const baseFontSize = docFont === 'Times New Roman' ? '13px' : '12.5px';

  return (
    <div
      id="pkwt-print-sheet"
      className="mx-auto max-w-[794px] rounded bg-white p-8 text-[#0f172a] shadow-md sm:p-12"
      style={{ fontFamily: fontStack, fontSize: baseFontSize, lineHeight: 1.48 }}
    >
      <div className="mb-3 flex items-center justify-center gap-5">
        <img
          src="/logo-bsm-emblem.png"
          alt="BSM"
          className="h-14 w-auto object-contain"
        />
        <div
          className="tracking-tight select-none"
          style={{ fontFamily: 'Calibri, Arial, sans-serif', fontSize: '23px', lineHeight: 1.1 }}
        >
          <span className="font-extrabold" style={{ color: '#47A8F5' }}>PT BINTANG </span>
          <span className="font-extrabold italic" style={{ color: '#000000' }}>SERVICE MANAGEMENT</span>
        </div>
      </div>

      <div className="mb-4 text-center">
        <div className="text-[13.5px] font-bold uppercase underline underline-offset-4">
          SURAT PERJANJIAN KERJA WAKTU TERTENTU
        </div>
        <div className="mt-1 text-[13px] font-bold">
          No &nbsp;:&nbsp;&nbsp;{pkwt.nomor_surat}
        </div>
      </div>

      <p className="mb-2">Yang bertanda tangan dibawah ini :</p>

      <div className="mb-3">
        <table className="w-full" style={{ fontSize: baseFontSize }}>
          <tbody>
            <tr>
              <td className="w-6 py-0.5 align-top">1.</td>
              <td className="w-40 py-0.5 align-top">Nama</td>
              <td className="w-4 py-0.5 align-top">:</td>
              <td className="py-0.5 uppercase">{signer.nama}</td>
            </tr>
            <tr>
              <td />
              <td className="py-0.5 align-top">Jabatan</td>
              <td className="py-0.5 align-top">:</td>
              <td className="py-0.5">{signer.jabatan}</td>
            </tr>
            <tr>
              <td />
              <td className="py-0.5 align-top">Alamat</td>
              <td className="py-0.5 align-top">:</td>
              <td className="py-0.5">{signer.alamat}</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-1.5 pl-6 text-justify">
          Yang dalam hal ini bertindak untuk dan atas nama {companyName} beralamat di {signer.alamat} , dan selanjutnya disebut PIHAK PERTAMA.
        </p>
      </div>

      <div className="mb-4">
        <table className="w-full" style={{ fontSize: baseFontSize }}>
          <tbody>
            <tr>
              <td className="w-6 py-0.5 align-top">2.</td>
              <td className="w-40 py-0.5 align-top">Nama</td>
              <td className="w-4 py-0.5 align-top">:</td>
              <td className="py-0.5 text-[13.5px] font-medium uppercase">{employee.nama_karyawan}</td>
            </tr>
            <tr>
              <td />
              <td className="py-0.5 align-top">Tempat, tanggal lahir</td>
              <td className="py-0.5 align-top">:</td>
              <td className="py-0.5">
                {employee.tempat_lahir}, {formatSlashDate(employee.tanggal_lahir)}
              </td>
            </tr>
            <tr>
              <td />
              <td className="py-0.5 align-top">No KTP</td>
              <td className="py-0.5 align-top">:</td>
              <td className="py-0.5">
                <span>{employee.no_ktp}</span>
                <span className="ml-8">Jenis Kelamin : &nbsp;{mapGenderCode(employee.jenis_kelamin)}</span>
                <span className="ml-8">Status : &nbsp;{mapStatusCode(employee.status_pernikahan)}</span>
              </td>
            </tr>
            <tr>
              <td />
              <td className="py-0.5 align-top">Alamat</td>
              <td className="py-0.5 align-top">:</td>
              <td className="py-0.5">{employee.alamat}</td>
            </tr>
            <tr>
              <td />
              <td className="py-0.5 align-top">No. Phone / WA</td>
              <td className="py-0.5 align-top">:</td>
              <td className="py-0.5">{employee.no_hp}</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-1.5 pl-6 text-justify">
          Yang dalam hal ini bertindak untuk dan atas diri sendiri, yang selanjutnya disebut PIHAK KEDUA.
        </p>
      </div>

      <p className="mb-4 text-justify">
        Setelah masing-masing pihak dengan penuh kesadaran dan mempertimbangkan dengan sungguh-sungguh, maka dicapailah kesepakatan untuk mengadakan Perjanjian Kerja Waktu Tertentu tanpa adanya tekanan atau paksaan dari manapun juga, yang diatur dalam pasal-pasal sebagai berikut :
      </p>

      <div className="mt-4 mb-2.5 text-center">
        <div className="font-bold">Pasal 1</div>
        <div className="mt-1 font-normal">JANGKA WAKTU PERJANJIAN KERJA</div>
      </div>
      <Clause num="1.1">
        <strong>
          Perjanjian ini dibuat dan berlaku untuk jangka waktu &nbsp;&nbsp;{pkwt.durasi_bulan} Bulan&nbsp;&nbsp; terhitung sejak tanggal &nbsp;&nbsp;{formatLongDate(pkwt.tanggal_mulai)}&nbsp;&nbsp; dan berakhir tanggal &nbsp;&nbsp;{formatLongDate(pkwt.tanggal_selesai)}
        </strong>
      </Clause>
      <Clause num="1.2">
        Apabila masa Perjanjian Kerja yang diatur dalam Surat Perjanjian Kerja Waktu Tertentu ini telah berakhir, maka masing-masing pihak tidak dapat memaksakan kehendaknya untuk terus melanjutkan hubungan kerja. (Dan bilamana lewat tanggal tersebut ternyata PIHAK KEDUA masih dipekerjakan dan / atau bekerja maka masing-masing pihak sepakat hal tersebut dianggap sebagai Perpanjangan Kontrak dan akan dibuatkan Surat Perpanjangan Perjanjian Kerja Waktu Tertentu).
      </Clause>
      <Clause num="1.3">
        PIHAK PERTAMA menyatakan Surat Perjanjian Kerja ini berlaku secara efektif setelah Surat Perjanjian Kerja ini di tandatangani oleh kedua belah pihak.
      </Clause>

      <div className="mt-5 mb-2.5 text-center">
        <div className="font-bold">Pasal 2</div>
        <div className="mt-1 font-normal">STATUS, JABATAN, DAN LOKASI KERJA</div>
      </div>
      <Clause num="2.1">
        PIHAK PERTAMA adalah Penyedia Tenaga Kerja bantu di perusahaan yang menggunakan jasa PIHAK PERTAMA, dengan pelaksanaan tugas pekerjaan sesuai kontrak kerjasama antara perusahaan pengguna jasa dengan PIHAK PERTAMA
      </Clause>
      <Clause num="2.2">
        Perusahaan pengguna jasa PIHAK PERTAMA (atau disebut User) di dalam hal ini adalah {userName} yang beralamat di {userAddress}
      </Clause>
      <Clause num="2.3">
        PIHAK PERTAMA memberikan pekerjaan kepada PIHAK KEDUA dengan status sebagai karyawan kontrak dengan jabatan sebagai &nbsp;{employee.jabatan}&nbsp; dan dipekerjakan / ditugaskan di {office?.nama_kantor || userName} beralamat di &nbsp;{alamatCabang}&nbsp; dan / atau cabang lainnya yang ditunjuk oleh {userName}.
      </Clause>
      <Clause num="2.4">
        Perpindahan dari satu perusahaan ke perusahaan selaku Mitra PIHAK PERTAMA harus memenuhi unsur-unsur pemenuhan kebutuhan dan kualifikasi dari Mitra.
      </Clause>
      <Clause num="2.5">
        Bahwa hubungan kerja dalam perjanjian kerja ini diadakan dan disepakati oleh PIHAK PERTAMA dan PIHAK KEDUA tanpa ada campur tangan dan / atau pengaruh dari pihak lain.
      </Clause>
      <Clause num="2.6">
        Bahwa setelah membaca sebagian atau seluruh isi perjanjian ini PIHAK KEDUA telah mengerti dan memahami sehingga dapat menyetujui dengan ikhlas dan sukarela untuk menerima dan mematuhi segala ketentuan dan persyaratan yang telah ditetapkan oleh PIHAK PERTAMA.
      </Clause>

      <div className="mt-5 mb-2.5 text-center">
        <div className="font-bold">Pasal 3</div>
        <div className="mt-1 font-normal">LINGKUP TUGAS / PEKERJAAN DAN TANGGUNG JAWAB</div>
      </div>
      <Clause num="3.1">Lingkup Tugas / pekerjaan PIHAK KEDUA adalah sesuai dengan &lsquo;Uraian Tugas&rsquo; yang telah diberikan PIHAK PERTAMA dan {userName}.</Clause>
      <Clause num="3.2">PIHAK KEDUA menyatakan bersedia untuk bekerja pada PIHAK PERTAMA, dan akan menjalankan pekerjaannya secara baik dan bertanggung jawab sesuai dengan ketentuan PIHAK PERTAMA.</Clause>
      <Clause num="3.3">PIHAK KEDUA wajib melaksanakan seluruh tugas yang diberikan oleh {userName} atau PIHAK PERTAMA, saat jam kerja secara baik dan bertanggung jawab, serta melaporkan hasil kerjanya tersebut kepada atasannya yang berwenang.</Clause>
      <Clause num="3.4">PIHAK KEDUA berkewajiban menjalankan tugasnya secara maksimal untuk meningkatkan produktifitas, kwalitas, efisiensi kerja, dan turut menjaga nama baik {userName} atau PIHAK PERTAMA, serta menjaga iklim ketenangan kerja.</Clause>
      <Clause num="3.5">PIHAK KEDUA wajib bersikap sopan, jujur, loyal, disiplin, bertanggung jawab, mentaati perintah Atasannya, mematuhi semua tata tertib dan peraturan perusahaan, menghormati dan menghargai kepada perusahaan maupun kepada sesama karyawan, serta bersikap professional dalam bekerja.</Clause>
      <Clause num="3.6">PIHAK KEDUA wajib untuk mentaati setiap instruksi, perintah atau peraturan-peraturan yang dikeluarkan oleh Atasannya atau {userName}, baik lisan maupun tertulis dalam rangka melaksanakan syarat-syarat dari kesepakatan ini, seperti LARANGAN : Merokok dalam area perusahaan, mencabut / merobek / mencoret-coret brosur yang masih berlaku dan dipergunakan dalam perusahaan, mencoret-coret dinding/tembok perusahaan, berambut gondrong / rambut dicat, memakai: anting-anting / gelang / kalung atau benda-benda lain yang tidak patut dikenakan sebagaimana layaknya seorang karyawan, berpakaian yang tidak pantas / tidak sopan / tidak layak selaku seorang karyawan, memakai pakaian yang beratribut POLRI / TNI / ORMAS / PARPOL / Instansi-instansi atau Lembaga-lembaga lainnya, berdagang / berjualan barang-barang atau segala sesuatu yang bertujuan untuk kepentingan pribadi, dan sebagainya.</Clause>
      <Clause num="3.7">PIHAK KEDUA wajib mempertanggungjawabkan segala kelalaian dan / kecerobohannya yang berakibat rusak atau hilangnya barang / peralatan / dokumen / uang milik {userName} atau PIHAK PERTAMA, dan bersedia memperbaiki atau menggantinya sesuai dengan nilai kerugian yang ditimbulkannya.</Clause>
      <Clause num="3.8">PIHAK KEDUA dalam bekerja wajib mentaati untuk tidak melakukan Froud (melakukan kecurangan) kepada calon nasabah/klien, menjaga kerahasiaan upah, tunjangan, dan / atau bila menerima komisi, bonus, dll., yang diterima dari PIHAK PERTAMA atau {userName} selaku pengguna jasa tenaga kerja dan DILARANG untuk memberitahukan / membocorkannya kepada pihak lain.</Clause>
      <Clause num="3.9">PIHAK KEDUA menyatakan bersedia untuk ditugaskan baik bersifat sementara, atau untuk sampai selesainya batas waktu perjanjian kerja, atau untuk waktu permanen apabila ditugaskan / pemindahan kerja / dimutasi / rotasi / demosi ke Divisi / Bagian / Unit Kerja lain atau perusahaan rekanan PIHAK PERTAMA.</Clause>
      <Clause num="3.10">PIHAK KEDUA wajib hadir di perusahaan selambat-lambatnya 15 menit sebelum jam kerja efektif dan / atau diatur lain oleh {userName} dan wajib fingger print dan / atau mengisi kartu absensinya saat hadir kerja dan pulang kerja (tidak boleh diwakilkan oleh orang lain).</Clause>

      <div className="mt-5 mb-2.5 text-center">
        <div className="font-bold">Pasal 4</div>
        <div className="mt-1 font-normal">BESAR UPAH, TUNJANGAN, FASILITAS, DAN CARA PEMBAYARAN</div>
      </div>
      <Clause num="4.1">
        <div>
          PIHAK PERTAMA meneruskan upah yang dibayarkan oleh {userName} (User) atas pekerjaan atau jasa yang telah dilakukan oleh PIHAK KEDUA setiap bulannya yang jumlahnya sesuai dengan kesepakatan yang telah disetujui oleh kedua belah pihak, dengan rincian sebagai berikut :
        </div>
        <table className="my-2.5 w-full max-w-[500px]" style={{ fontSize: baseFontSize }}>
          <tbody>
            <tr>
              <td className="w-56 py-0.5">- Upah Pokok</td>
              <td className="w-5 py-0.5">:</td>
              <td className="w-10 py-0.5">Rp.</td>
              <td className="w-28 py-0.5 pr-3 text-right tabular-nums">{formatNumId(upahPokok)}</td>
              <td className="py-0.5">- / bulan *</td>
            </tr>
            <tr>
              <td className="py-0.5">- Uang Makan</td>
              <td className="py-0.5">:</td>
              <td className="py-0.5">Rp.</td>
              <td className="py-0.5 pr-3 text-right tabular-nums">{formatNumId(uangMakan)}</td>
              <td className="py-0.5">- / Hari *</td>
            </tr>
          </tbody>
        </table>
        <div>
          * Upah Pokok akan menyesuaian perubahan UMK berjalan di tahun {tahunUmk} (Bilamana PIHAK KEDUA ditugaskan / pemindahan kerja / dimutasi / rotasi / demosi ke divisi / bagian / unit kerja lain / Perusahaan / User lain sebagaimana yang ditugaskan demi kelancaran operasional Perusahaan maka sebagai akibat dari perubahan dan / atau penambahan tersebut akan dibuatkan Amandemen)
        </div>
      </Clause>
      <Clause num="4.2">PIHAK PERTAMA hanya memberikan hak-hak kepada PIHAK KEDUA sebagaimana yang tercantum di dalam perjanjian kerja saja, sehingga hak-hak lain berupa fasilitas maupun pemberian lainnya diluar isi perjanjian ini tidak diberikan kecuali atas persetujuan dan keputusan PIHAK PERTAMA.</Clause>
      <Clause num="4.3">Ketidak hadiran yang dikarenakan sakit, ijin sakit, ijin, alpa / mangkir, sering terlambat kerja selama sebulan akan mengurangi upah tersebut diatas pada pasal 4 ayat 4.1. secara prorata</Clause>
      <Clause num="4.4">Apabila terjadi ada kenaikan upah ataupun tunjangan maka akan dibuatkan perjanjian tambahan (Addendum).</Clause>
      <Clause num="4.5">Pajak penghasilan dipotong dari gaji PIHAK KEDUA oleh PIHAK PERTAMA setiap bulannya.</Clause>
      <Clause num="4.6">PIHAK KEDUA mendapatkan tunjangan kesejahteraan berupa BPJS Ketenagakerjaan, dengan fasilitas berupa Jaminan Kecelakaan Kerja (JKK), Jaminan Kematian (JKm), ditanggung semua oleh PIHAK PERTAMA, dan Jaminan Hari Tua (JHT) sebesar 5,7 % dengan rincian 3,7 % ditanggung PIHAK PERTAMA dan ditanggung PIHAK KEDUA 2 % dari upah, Jaminan Pensiun (JP) dengan rincian 2% ditanggung PIHAK PERTAMA dan 1 % ditanggung PIHAK KEDUA, serta BPJS Kesehatan yang potongannya sesuai dengan peraturan yang berlaku (4% PIHAK PERTAMA &amp; 1 % PIHAK KEDUA).</Clause>
      <Clause num="4.7">PIHAK KEDUA sepakat bahwa Tunjangan Hari Raya (THR) hanya dibayarkan bila sudah bekerja pada PIHAK PERTAMA minimum 1 (satu) bulan, dan PIHAK KEDUA bersedia menerima THR yang besarnya didasarkan atas perhitungan secara proporsional sesuai dengan lamanya masa kerja PIHAK KEDUA</Clause>
      <Clause num="4.8">Dalam pembayaran upah PIHAK PERTAMA akan memberikan kepada PIHAK KEDUA setiap tanggal 25 (Duapuluh lima) atau sesuai kesepakatan dan akan ditransfer ke nomor rekening Bank PIHAK KEDUA yang telah ditentukan, apabila tanggal bersangkutan libur maka akan dibayarkan pada hari setelahnya.</Clause>

      <div className="mt-5 mb-2.5 text-center">
        <div className="font-bold">Pasal 5</div>
        <div className="mt-1 font-normal">HARI DAN WAKTU KERJA</div>
      </div>
      <Clause num="5.1">Selama bekerja pada {userName} selaku pengguna jasa tenaga kerja PIHAK PERTAMA atau PIHAK PERTAMA, PIHAK KEDUA dipekerjakan dengan hari dan waktu kerja adalah sesuai dengan jam Kerja {userName}. -Jadwal jam kerja dan jam istirahat bisa diatur / ditentukan lain oleh pihak {userName} dengan melihat kebutuhan kerja, kondisi dan situasi yang ada</Clause>
      <Clause num="5.2">PIHAK KEDUA apabila diperlukan oleh Pihak {userName} atau PIHAK PERTAMA wajib dan siap melaksanakan kerja diluar Jam Kerja dan / atau bila ada kegiatan pekerjaan di kota lain.</Clause>
      <Clause num="5.3">Waktu gilir kerja, libur dan lain-lain ditentukan oleh pihak {userName} selaku pengguna jasa PIHAK PERTAMA.</Clause>

      <div className="mt-5 mb-2.5 text-center">
        <div className="font-bold">Pasal 6</div>
        <div className="mt-1 font-normal">PERATURAN PERUSAHAAN DAN TATA TERTIB</div>
      </div>
      <Clause num="6.1">Sebagai karyawan PIHAK KEDUA berkewajiban tunduk dan taat sepenuhnya terhadap Peraturan Perusahaan, tata tertib perusahaan dan kedisiplinan yang telah lazim berlaku pada perusahaan, dan kebijakan-kebijakan yang sudah ada maupun yang akan diadakan oleh perusahaan.</Clause>
      <Clause num="6.2">PIHAK KEDUA sanggup dan bersedia tidak akan melanggar ketentuan / kebijakan perusahaan tersebut diatas, serta tidak akan menuntut dan atau memaksakan kehendaknya kepada perusahaan baik secara langsung atau melalui pihak ketiga terhadap segala sesuatu atau hal apapun yang lebih atau diluar apa yang telah diatur dalam Surat Perjanjian Kerja ini.</Clause>
      <Clause num="6.3">PIHAK KEDUA dilarang menggunakan fasilitas baik sarana maupun prasarana milik Perusahaan untuk kepentingan atau keuntungan pribadi tanpa persetujuan atau ijin tertulis dari Pimpinan Perusahaan (baik dari {userName} atau PIHAK PERTAMA).</Clause>

      <div className="mt-5 mb-2.5 text-center">
        <div className="font-bold">Pasal 7</div>
        <div className="mt-1 font-normal">MANGKIR DAN IJIN / SAKIT</div>
      </div>
      <Clause num="7.1">Dalam hal PIHAK KEDUA tidak masuk bekerja tanpa alasan yang sah atau hal-hal yang tidak dapat diterima alasannya oleh PIHAK PERTAMA atau Pihak {userName}, maka dianggap sebagai mangkir kerja.</Clause>
      <Clause num="7.2">Karyawan yang tidak masuk kerja karena ijin, sakit, maka harus melampirkan Surat Keterangan Dokter atau Pihak yang berwenang, dan apabila tidak melampirkannya maka dianggap mangkir.</Clause>

      <div className="mt-5 mb-2.5 text-center">
        <div className="font-bold">Pasal 8</div>
        <div className="mt-1 font-normal">BERAKHIRNYA HUBUNGAN KERJA</div>
      </div>
      <p className="mb-2 text-justify">
        Hubungan kerja dalam Perjanjian Kerja ini dapat berakhir dengan sendirinya (putus demi hukum) karena antara lain disebabkan hal-hal sebagai berikut :
      </p>
      <Clause num="8.1">PIHAK KEDUA meninggal dunia dan / atau memasuki masa pensiun ( usia 56 th)</Clause>
      <Clause num="8.2">Perjanjian Kerja berakhir setelah selesainya masa perjanjian kerja waktu tertentu.</Clause>
      <Clause num="8.3">Atas kesalahan data yang PIHAK KEDUA buat dalam daftar Riwayat Hidupnya, akan berakibat pemutusan hubungan kerja.</Clause>
      <Clause num="8.4">Force Majeur sehingga perusahaan tidak memungkinkan lagi untuk melangsungkan kegiatannya.</Clause>
      <Clause num="8.5">PIHAK KEDUA pada saat yang sama bekerja pada perusahaan lain tanpa ada persetujuan dari PIHAK PERTAMA.</Clause>
      <Clause num="8.6">PIHAK KEDUA tidak masuk kerja tanpa keterangan secara berturut-turut selama 3 (tiga) hari.</Clause>
      <Clause num="8.7">PIHAK KEDUA mengalami sakit yang berkepanjangan (lebih dari 10 hari dan bukan merupakan sakit akibat kecelakaan kerja) atau sering sakit-sakitan atau seringkali tidak masuk kerja dengan berbagai alasan (dalam 1 bulan lebih 5 hari tidak masuk kerja).</Clause>
      <Clause num="8.8">PIHAK KEDUA tidak mampu menjalankan tugas dan pekerjaannya atau seringkali membuat kesalahan sehingga mengakibatkan kerugian atau dapat atau hampir merugikan perusahaan.</Clause>
      <Clause num="8.9">PIHAK KEDUA tidak dapat mempertanggungjawabkan tugas dan hasil pekerjaannya kepada PIHAK PERTAMA atau Pihak {userName}.</Clause>
      <Clause num="8.10">PIHAK KEDUA di kemudian hari dalam masa perjanjian ini terbukti mengidap penyakit menular / penyakit yang sulit disembuhkan sehingga mengganggu aktifitas kerja.</Clause>
      <Clause num="8.11">Melakukan perbuatan asusila atau pelecehan seksual terhadap sesama pekerja atau orang lain.</Clause>
      <Clause num="8.12">Membocorkan rahasia perusahaan, mengancam / menghasut / mengintimidasi / menghina secara kasar teman kerja, atasan, atau Direksi dan staff kantor, melakukan pemerasan, penipuan, pencurian, manipulasi dan penggelapan barang milik perusahaan, pengusaha, pimpinan, teman kerja, dan rekanan pengusaha, serta modus-modus lain yang mana hal tersebut merupakan pelanggaran berat.</Clause>
      <Clause num="8.13">Membawa senjata tajam / senjata api yang tidak ada surat resmi dari pihak berwenang, mabuk minuman yang memabukkan, memakai obat bius / obat-obatan terlarang dan / atau menyalahgunakan obat-obatan terlarang dilingkungan kerja atau pada saat jam kerja.</Clause>
      <Clause num="8.14">Menghina atau melakukan penganiayaan terhadap tamu atau pimpinan, atasan, bawahan atau sesama pekerja.</Clause>
      <Clause num="8.15">Tidak mengindahkan atau tetap sering melakukan suatu tindakan / perbuatan / sikap yang serupa meskipun telah mendapatkan teguran, peringatan, atau surat peringatan dari atasannya, antara lain: indisipliner (sering terlambat masuk kerja, sering mangkir/ijin, tidur atau tidur-tiduran pada waktu bertugas / jam kerja dsb.), dan tindakan / perbuatan / sikap lainnya yang sifatnya merugikan perusahaan.</Clause>
      <Clause num="8.16">Melakukan tindak pidana atau perbuatan kriminal atau perbuatan-perbuatan lain yang diancam dengan hukuman penjara minimal 6 bulan.</Clause>
      <Clause num="8.17">Ditetapkan PIHAK PERTAMA oleh karena PIHAK KEDUA tidak menunjukan prestasi ataupun sikap sebagai pekerja yang baik, sesuai dengan peraturan perusahaan yang berlaku, dan kebutuhan kerja yang ada.</Clause>
      <Clause num="8.18">Tidak mampu / tidak bersedia / tidak cakap / terkesan malas / lamban dalam bekerja / tidak sanggup / tidak mau / menolak untuk melaksanakan tugas / pekerjaan yang telah diperjanjikan dalam perjanjian kerja secara baik, benar, dan bertanggung jawab.</Clause>
      <Clause num="8.19">Karena kelalaian / kecerobohan dalam melakukan tugas atau dengan sengaja merusak atau membiarkan diri atau rekan sekerja dan perusahaan dalam keadaan bahaya.</Clause>
      <Clause num="8.20">Menerima hadiah, meminta tip baik secara terang-terangan atau terselubung atau jasa-jasa lainnya dari tamu, supplier atau pihak lainnya dalam bentuk apapun yang ada hubungannya baik langsung maupun tidak langsung dengan jabatannya.</Clause>
      <Clause num="8.21">Melakukan perbuatan Froud (kecurangan) dan Penyalahgunaan jabatan untuk kepentingan pribadi / pihak lain baik secara langsung maupun tidak langsung, sehingga merugikan atau dapat atau hampir merugikan perusahaan atau pekerja lainnya.</Clause>
      <Clause num="8.22">PIHAK KEDUA tidak mematuhi ketentuan pasal 2 ayat 2.5 perjanjian ini dengan melibatkan dan / menguasakan kepada pihak lain yang berkaitan baik langsung maupun tidak langsung berkaitan dengan hubungan kerja, hak dan kewajiban kedua belah pihak.</Clause>
      <Clause num="8.23">PIHAK KEDUA terlibat langsung maupun tidak langsung mogok kerja / unjuk rasa dan / membuat kegaduhan sehingga menghambat / mengganggu proses pekerjaan.</Clause>
      <Clause num="8.24">
        <div>Ada permintaan secara lisan maupun tertulis dari pihak pengguna jasa dalam hal ini {userName} untuk menghentikan PIHAK KEDUA dari jabatannya karena dianggap :</div>
        <div className="mt-1.5 space-y-1.5 pl-4">
          <div className="flex gap-3"><span className="w-12 shrink-0">8.24.1.</span><span>Tidak dapat memenuhi target marketing / pekerjaan yang telah ditentukan User, yang mana target marketing / pekerjaan tersebut telah disepakati / disetujui oleh PIHAK KEDUA baik dalam hal jangka waktu (tempo) maupun jumlah (besarnya).</span></div>
          <div className="flex gap-3"><span className="w-12 shrink-0">8.24.2.</span><span>Efisiensi dari pihak pengguna jasa yang menyebabkan pemutusan hubungan kerja sebelum habis masa kontrak kerja.</span></div>
          <div className="flex gap-3"><span className="w-12 shrink-0">8.24.3.</span><span>Selama 3 (tiga) hari secara terus-menerus berhalangan hadir tanpa surat pemberitahuan atau mangkir.</span></div>
          <div className="flex gap-3"><span className="w-12 shrink-0">8.24.4.</span><span>Melakukan pelanggaran serius dan tidak mematuhi Peraturan Perusahaan yang telah disampaikan oleh PIHAK PERTAMA ataupun {userName} selaku pengguna jasa dan telah diperingatkan secara lisan maupun tertulis.</span></div>
          <div className="flex gap-3"><span className="w-12 shrink-0">8.24.5.</span><span>Selesainya hubungan kerja antara PIHAK PERTAMA dengan {userName}.</span></div>
        </div>
      </Clause>
      <Clause num="8.25">Tindakan-tindakan PIHAK KEDUA lainnya yang dapat berakibat pemutusan hubungan kerja ini tercantum juga dalam peraturan tidak tertulis yang tidak terpisahkan dari perjanjian ini.</Clause>
      <Clause num="8.26">PIHAK KEDUA mengajukan permohonan pengunduran diri secara baik-baik yang disetujui atau diterima oleh PIHAK PERTAMA wajib memberitahukan selambat-lambatnya 1 (satu) bulan / 30 (tigapuluh) hari sebelumnya secara tertulis kepada PIHAK PERTAMA (dihitung sejak surat diterima oleh PIHAK PERTAMA dan bukan yang diberikan ke User), melanggar ketentuan ini berakibat upah/gaji dan lain-lain tidak dibayarkan dan surat referensi tidak diberikan.</Clause>
      <Clause num="8.27">PIHAK KEDUA menyatakan sepakat, sanggup dan bersedia tanpa syarat untuk dikenakan sanksi administrasi oleh PIHAK PERTAMA bilamana sebelum tanggal Perjanjian Kerja ini berakhir mengundurkan diri dan / 3 (tiga) hari berturut-turut mangkir kerja tanpa ada Surat Keterangan yang sah (hal tersebut dianggap mengundurkan diri), berkewajiban mengembalikan ID Card, seragam (bila ada), dan membayar / mengembalikan uang sebesar 1 (satu) bulan upah pokok kepada PIHAK PERTAMA dan juga tidak berhak atas upah/gaji dalam bulan berjalan bilamana mengakhiri hubungan PKWT sebelum habis waktu kalender penggajian.</Clause>
      <p className="mt-2 mb-3 text-justify">
        Pemutusan hubungan kerja ini PIHAK PERTAMA tidak mempunyai kewajiban memberi ganti rugi ataupun pesangon dalam bentuk apapun.
      </p>

      <div className="mt-5 mb-2.5 text-center">
        <div className="font-bold">Pasal 9</div>
        <div className="mt-1 font-normal">RAHASIA PERUSAHAAN</div>
      </div>
      <p className="mb-3 text-justify">
        Sebagai Karyawan aktif maupun tidak aktif, PIHAK KEDUA berkewajiban menjaga &ldquo; RAHASIA PERUSAHAAN &ldquo;, antara lain: Kondisi keuangan perusahaan, Upah/Gaji karyawan, Sistem manajemen &amp; praktek bisnisnya, Teknik-teknik produksi, perjanjian-perjanjian, dan lain-lain yang lazim harus dirahasiakan terhadap: orang lain, perusahaan-perusahaan lain, instansi-instansi lain dan pihak manapun juga yang tidak ada kepentingannya dengan PERUSAHAAN. Membocorkan RAHASIA PERUSAHAAN adalah merupakan pelanggaran berat.
      </p>

      <div className="mt-5 mb-2.5 text-center">
        <div className="font-bold">Pasal 10</div>
        <div className="mt-1 font-normal">PENYELESAIAN PERSELISIHAN</div>
      </div>
      <Clause num="10.1">PIHAK PERTAMA dan PIHAK KEDUA menyetujui bahwa apabila terjadi perselisihan atau perbedaan pendapat antara kedua belah pihak, maka sepakat untuk diupayakan / diselesaikan secara musyawarah mufakat bersama.</Clause>
      <Clause num="10.2">Apabila jalan musyawarah tersebut pada ayat 10.1. ini tidak tercapai kesepakatan, maka kedua belah pihak sepakat untuk menyelesaikan melalui bantuan Dinas Tenaga Kerja setempat.</Clause>

      <div className="mt-5 mb-2.5 text-center">
        <div className="font-bold">Pasal 11</div>
        <div className="mt-1 font-normal">PENUTUP</div>
      </div>
      <Clause num="11.1">Hal-hal yang tidak atau belum cukup diatur dalam Surat Perjanjian Kerja ini akan diatur lebih lanjut dan dituangkan dalam bentuk Surat Perjanjian Tambahan (Addendum) yang akan menjadi satu kesatuan dan merupakan bagian yang tidak terpisahkan dari surat perjanjian ini.</Clause>
      <Clause num="11.2">Perjanjian sah dan mengikat sejak ditandatangani oleh para pihak.</Clause>

      <p className="mt-3 text-justify">
        Demikian Surat Perjanjian Kerja Waktu Tertentu ini dibuat dalam keadaan sehat jasmani dan rohani tanpa ada unsur paksaan dari pihak lain, telah dibaca, dipahami, disetujui/disepakati dan ditandatangani oleh para pihak, yang dibuat rangkap 2 (dua), sah dan mengikat sejak ditandatangani oleh para pihak, sehingga masing-masing mempunyai kekuatan hukum yang sama, serta diberikan kepada para pihak sebagai pegangan masing-masing.
      </p>

      <div className="mt-7 flex justify-end">
        <table className="w-72" style={{ fontSize: baseFontSize }}>
          <tbody>
            <tr>
              <td className="w-28 py-0.5">Dibuat di</td>
              <td className="w-4">:</td>
              <td className="font-semibold">{dibuatDi}</td>
            </tr>
            <tr>
              <td className="py-1.5">Pada tanggal</td>
              <td>:</td>
              <td className="font-semibold">{formatSlashDate(pkwt.tanggal_mulai)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-8 text-center" style={{ fontSize: baseFontSize }}>
        <div>
          <div>PIHAK KEDUA</div>
          <div className="h-20" />
          <div className="font-semibold uppercase">{employee.nama_karyawan}</div>
        </div>
        <div>
          <div>PIHAK PERTAMA</div>
          <div className="h-20" />
          <div className="font-semibold uppercase">{signer.nama}</div>
        </div>
      </div>
    </div>
  );
};
