import fs from 'node:fs';
import path from 'node:path';
import {
  AlignmentType,
  BorderStyle,
  Document,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  VerticalAlign,
  WidthType,
} from 'docx';

const BULAN_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

export function formatTanggalID(iso) {
  if (!iso) return '-';
  const [y, m, d] = String(iso).split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${d} ${BULAN_ID[m - 1]} ${y}`;
}

export function formatTanggalSlash(iso) {
  if (!iso) return '-';
  const [y, m, d] = String(iso).split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

export function formatRupiahNumber(num) {
  const n = Math.max(0, Math.round(Number(num) || 0));
  return n.toLocaleString('id-ID');
}

function loadBsmEmblemBuffer() {
  const candidates = [
    path.resolve(process.cwd(), 'public', 'logo-bsm-emblem.png'),
    path.resolve(process.cwd(), 'dist', 'logo-bsm-emblem.png'),
    path.resolve(process.cwd(), 'public', 'logo-bsm.png'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return fs.readFileSync(p);
    }
  }
  return null;
}

function mapGenderCode(jk) {
  if (!jk) return '-';
  return String(jk).toLowerCase().startsWith('p') ? 'P' : 'L';
}

function mapStatusCode(st) {
  const s = String(st || '').toLowerCase();
  if (s.includes('belum')) return 'BK';
  if (s.includes('cerai hidup')) return 'CH';
  if (s.includes('cerai mati')) return 'CM';
  if (s.includes('menikah') || s === 'kw') return 'KW';
  return st || '-';
}

function buildAlamatKantor(office) {
  if (!office) return '-';
  return `${office.nama_jalan} ${office.nomor_jalan} ${office.desa} Kec. ${office.kecamatan} ${office.kab_kota} ${office.kode_pos}`
    .replace(/\s+/g, ' ')
    .trim();
}

function noBorders() {
  return {
    top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  };
}

export async function buildPkwtDocxBuffer({ employee, pkwt, office, pihakPertama, settings = {}, fontFamily = 'Calibri' }) {
  const FONT = fontFamily === 'Times New Roman' ? 'Times New Roman' : 'Calibri';
  const SZ = FONT === 'Times New Roman' ? 21 : 20; // 10.5pt TNR / 10pt Calibri — proporsional 5 halaman persis PDF resmi

  const pJustified = (children, spacingAfter = 90) => {
    const runs = typeof children === 'string'
      ? [new TextRun({ text: children, font: FONT, size: SZ })]
      : children;
    return new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      spacing: { after: spacingAfter, line: 264 },
      children: runs,
    });
  };

  const pasalTitle = (pasalLabel, subtitle) => [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 190, after: 55 },
      children: [new TextRun({ text: pasalLabel, bold: true, font: FONT, size: SZ })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 0, after: 110 },
      children: [new TextRun({ text: subtitle, bold: false, font: FONT, size: SZ })],
    }),
  ];

  const clauseRow = (num, textOrRuns, extraChildren = []) => {
    const runs = typeof textOrRuns === 'string'
      ? [new TextRun({ text: textOrRuns, font: FONT, size: SZ })]
      : textOrRuns;
    return new TableRow({
      children: [
        new TableCell({
          width: { size: 9, type: WidthType.PERCENTAGE },
          borders: noBorders(),
          margins: { top: 20, bottom: 55, left: 0, right: 60 },
          children: [
            new Paragraph({
              children: [new TextRun({ text: num, font: FONT, size: SZ })],
            }),
          ],
        }),
        new TableCell({
          width: { size: 91, type: WidthType.PERCENTAGE },
          borders: noBorders(),
          margins: { top: 20, bottom: 55, left: 0, right: 0 },
          children: [
            new Paragraph({
              alignment: AlignmentType.JUSTIFIED,
              spacing: { line: 260 },
              children: runs,
            }),
            ...extraChildren,
          ],
        }),
      ],
    });
  };

  const subClauseRow = (num, text) =>
    new TableRow({
      children: [
        new TableCell({
          width: { size: 9, type: WidthType.PERCENTAGE },
          borders: noBorders(),
          children: [new Paragraph({ children: [] })],
        }),
        new TableCell({
          width: { size: 91, type: WidthType.PERCENTAGE },
          borders: noBorders(),
          margins: { top: 15, bottom: 45, left: 0, right: 0 },
          children: [
            new Paragraph({
              alignment: AlignmentType.JUSTIFIED,
              indent: { left: 260 },
              spacing: { line: 260 },
              children: [
                new TextRun({ text: `${num}     `, font: FONT, size: SZ }),
                new TextRun({ text, font: FONT, size: SZ }),
              ],
            }),
          ],
        }),
      ],
    });

  const clauseTable = (rows) =>
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows,
    });

  const partyRow = (prefix, label, value, boldVal = false, sizeOverride = null) =>
    new TableRow({
      children: [
        new TableCell({
          width: { size: 5, type: WidthType.PERCENTAGE },
          borders: noBorders(),
          margins: { top: 25, bottom: 25, left: 0, right: 20 },
          children: [new Paragraph({ children: [new TextRun({ text: prefix, font: FONT, size: SZ })] })],
        }),
        new TableCell({
          width: { size: 25, type: WidthType.PERCENTAGE },
          borders: noBorders(),
          margins: { top: 25, bottom: 25, left: 0, right: 40 },
          children: [new Paragraph({ children: [new TextRun({ text: label, font: FONT, size: SZ })] })],
        }),
        new TableCell({
          width: { size: 3, type: WidthType.PERCENTAGE },
          borders: noBorders(),
          margins: { top: 25, bottom: 25, left: 0, right: 20 },
          children: [new Paragraph({ children: [new TextRun({ text: ':', font: FONT, size: SZ })] })],
        }),
        new TableCell({
          width: { size: 67, type: WidthType.PERCENTAGE },
          borders: noBorders(),
          margins: { top: 25, bottom: 25, left: 20, right: 0 },
          children: [
            new Paragraph({
              children: typeof value === 'string'
                ? [new TextRun({ text: value, bold: boldVal, font: FONT, size: sizeOverride || SZ })]
                : value,
            }),
          ],
        }),
      ],
    });

  const companyName = settings.company_name || '';
  const p1Nama = pihakPertama?.nama || settings.pihak1_nama || '';
  const p1Jabatan = pihakPertama?.jabatan || settings.pihak1_jabatan || '';
  const p1Alamat = pihakPertama?.alamat || settings.pihak1_alamat || '';

  const userName = office?.nama_user || settings.default_user_name || '';
  const userAddress = office?.alamat_user || settings.default_user_address || '';
  const lokasiCabangAlamat = buildAlamatKantor(office);
  const dibuatDi = office?.kab_kota || 'Kota Semarang';
  const tahunUmk = pkwt?.tanggal_mulai ? String(pkwt.tanggal_mulai).slice(0, 4) : String(new Date().getFullYear());

  const upahPokok = formatRupiahNumber(pkwt?.upah_pokok ?? settings.default_upah_pokok ?? 0);
  const uangMakan = formatRupiahNumber(pkwt?.uang_makan ?? settings.default_uang_makan ?? 0);
  const emblemBuffer = loadBsmEmblemBuffer();

  const kopHeaderTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 28, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            borders: noBorders(),
            margins: { top: 0, bottom: 80, left: 400, right: 100 },
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: emblemBuffer
                  ? [
                      new ImageRun({
                        type: 'png',
                        data: emblemBuffer,
                        transformation: { width: 82, height: 60 },
                      }),
                    ]
                  : [new TextRun({ text: 'BSM', bold: true, italics: true, font: 'Calibri', size: 36, color: '0056D6' })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 72, type: WidthType.PERCENTAGE },
            verticalAlign: VerticalAlign.CENTER,
            borders: noBorders(),
            margins: { top: 0, bottom: 80, left: 80, right: 120 },
            children: [
              new Paragraph({
                alignment: AlignmentType.LEFT,
                children: [
                  new TextRun({ text: 'PT BINTANG ', bold: true, font: 'Calibri', size: 36, color: '47A8F5' }),
                  new TextRun({ text: 'SERVICE MANAGEMENT', bold: true, italics: true, font: 'Calibri', size: 36, color: '000000' }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });

  const upahDetailTable = new Table({
    width: { size: 86, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            width: { size: 44, type: WidthType.PERCENTAGE },
            borders: noBorders(),
            margins: { top: 50, bottom: 30, left: 0, right: 40 },
            children: [new Paragraph({ children: [new TextRun({ text: '- Upah Pokok', font: FONT, size: SZ })] })],
          }),
          new TableCell({
            width: { size: 5, type: WidthType.PERCENTAGE },
            borders: noBorders(),
            margins: { top: 50, bottom: 30, left: 0, right: 20 },
            children: [new Paragraph({ children: [new TextRun({ text: ':', font: FONT, size: SZ })] })],
          }),
          new TableCell({
            width: { size: 8, type: WidthType.PERCENTAGE },
            borders: noBorders(),
            margins: { top: 50, bottom: 30, left: 20, right: 20 },
            children: [new Paragraph({ children: [new TextRun({ text: 'Rp.', font: FONT, size: SZ })] })],
          }),
          new TableCell({
            width: { size: 22, type: WidthType.PERCENTAGE },
            borders: noBorders(),
            margins: { top: 50, bottom: 30, left: 0, right: 80 },
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [new TextRun({ text: upahPokok, font: FONT, size: SZ })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 21, type: WidthType.PERCENTAGE },
            borders: noBorders(),
            margins: { top: 50, bottom: 30, left: 0, right: 0 },
            children: [new Paragraph({ children: [new TextRun({ text: '- / bulan *', font: FONT, size: SZ })] })],
          }),
        ],
      }),
      new TableRow({
        children: [
          new TableCell({
            width: { size: 44, type: WidthType.PERCENTAGE },
            borders: noBorders(),
            margins: { top: 20, bottom: 50, left: 0, right: 40 },
            children: [new Paragraph({ children: [new TextRun({ text: '- Uang Makan', font: FONT, size: SZ })] })],
          }),
          new TableCell({
            width: { size: 5, type: WidthType.PERCENTAGE },
            borders: noBorders(),
            margins: { top: 20, bottom: 50, left: 0, right: 20 },
            children: [new Paragraph({ children: [new TextRun({ text: ':', font: FONT, size: SZ })] })],
          }),
          new TableCell({
            width: { size: 8, type: WidthType.PERCENTAGE },
            borders: noBorders(),
            margins: { top: 20, bottom: 50, left: 20, right: 20 },
            children: [new Paragraph({ children: [new TextRun({ text: 'Rp.', font: FONT, size: SZ })] })],
          }),
          new TableCell({
            width: { size: 22, type: WidthType.PERCENTAGE },
            borders: noBorders(),
            margins: { top: 20, bottom: 50, left: 0, right: 80 },
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [new TextRun({ text: uangMakan, font: FONT, size: SZ })],
              }),
            ],
          }),
          new TableCell({
            width: { size: 21, type: WidthType.PERCENTAGE },
            borders: noBorders(),
            margins: { top: 20, bottom: 50, left: 0, right: 0 },
            children: [new Paragraph({ children: [new TextRun({ text: '- / Hari *', font: FONT, size: SZ })] })],
          }),
        ],
      }),
    ],
  });

  const doc = new Document({
    creator: companyName,
    title: `SPKWT ${pkwt.nomor_surat} - ${employee.nama_karyawan}`,
    description: `Surat Perjanjian Kerja Waktu Tertentu (${pkwt.nomor_surat})`,
    sections: [
      {
        properties: {
          page: {
            margin: { top: 720, right: 940, bottom: 720, left: 940 },
          },
        },
        children: [
          kopHeaderTable,
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 35 },
            children: [
              new TextRun({
                text: 'SURAT PERJANJIAN KERJA WAKTU TERTENTU',
                bold: true,
                underline: {},
                font: FONT,
                size: 22,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 120 },
            children: [
              new TextRun({
                text: `No   :   ${pkwt.nomor_surat}`,
                bold: true,
                font: FONT,
                size: 21,
              }),
            ],
          }),

          pJustified('Yang bertanda tangan dibawah ini :', 70),

          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              partyRow('1.', 'Nama', p1Nama.toUpperCase(), false),
              partyRow('', 'Jabatan', p1Jabatan),
              partyRow('', 'Alamat', p1Alamat),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            indent: { left: 460 },
            spacing: { before: 40, after: 110, line: 255 },
            children: [
              new TextRun({
                text: `Yang dalam hal ini bertindak untuk dan atas nama ${companyName} beralamat di ${p1Alamat} , dan selanjutnya disebut PIHAK PERTAMA.`,
                font: FONT,
                size: SZ,
              }),
            ],
          }),

          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              partyRow('2.', 'Nama', employee.nama_karyawan.toUpperCase(), false, SZ + 2),
              partyRow('', 'Tempat, tanggal lahir', `${employee.tempat_lahir}, ${formatTanggalSlash(employee.tanggal_lahir)}`),
              partyRow('', 'No KTP', [
                new TextRun({ text: `${employee.no_ktp}          `, font: FONT, size: SZ }),
                new TextRun({ text: `Jenis Kelamin :  ${mapGenderCode(employee.jenis_kelamin)}          `, font: FONT, size: SZ }),
                new TextRun({ text: `Status :  ${mapStatusCode(employee.status_pernikahan)}`, font: FONT, size: SZ }),
              ]),
              partyRow('', 'Alamat', employee.alamat),
              partyRow('', 'No. Phone / WA', employee.no_hp),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            indent: { left: 460 },
            spacing: { before: 40, after: 120, line: 255 },
            children: [
              new TextRun({
                text: 'Yang dalam hal ini bertindak untuk dan atas diri sendiri, yang selanjutnya disebut PIHAK KEDUA.',
                font: FONT,
                size: SZ,
              }),
            ],
          }),

          pJustified(
            'Setelah masing-masing pihak dengan penuh kesadaran dan mempertimbangkan dengan sungguh-sungguh, maka dicapailah kesepakatan untuk mengadakan Perjanjian Kerja Waktu Tertentu tanpa adanya tekanan atau paksaan dari manapun juga, yang diatur dalam pasal-pasal sebagai berikut :',
            80
          ),

          ...pasalTitle('Pasal 1', 'JANGKA WAKTU PERJANJIAN KERJA'),
          clauseTable([
            clauseRow('1.1', [
              new TextRun({
                text: `Perjanjian ini dibuat dan berlaku untuk jangka waktu   ${pkwt.durasi_bulan} Bulan   terhitung sejak tanggal   ${formatTanggalID(pkwt.tanggal_mulai)}   dan berakhir tanggal   ${formatTanggalID(pkwt.tanggal_selesai)}`,
                bold: true,
                font: FONT,
                size: SZ,
              }),
            ]),
            clauseRow(
              '1.2',
              'Apabila masa Perjanjian Kerja yang diatur dalam Surat Perjanjian Kerja Waktu Tertentu ini telah berakhir, maka masing-masing pihak tidak dapat memaksakan kehendaknya untuk terus melanjutkan hubungan kerja. (Dan bilamana lewat tanggal tersebut ternyata PIHAK KEDUA masih dipekerjakan dan / atau bekerja maka masing-masing pihak sepakat hal tersebut dianggap sebagai Perpanjangan Kontrak dan akan dibuatkan Surat Perpanjangan Perjanjian Kerja Waktu Tertentu).'
            ),
            clauseRow(
              '1.3',
              'PIHAK PERTAMA menyatakan Surat Perjanjian Kerja ini berlaku secara efektif setelah Surat Perjanjian Kerja ini di tandatangani oleh kedua belah pihak.'
            ),
          ]),

          ...pasalTitle('Pasal 2', 'STATUS, JABATAN, DAN LOKASI KERJA'),
          clauseTable([
            clauseRow(
              '2.1',
              'PIHAK PERTAMA adalah Penyedia Tenaga Kerja bantu di perusahaan yang menggunakan jasa PIHAK PERTAMA, dengan pelaksanaan tugas pekerjaan sesuai kontrak kerjasama antara perusahaan pengguna jasa dengan PIHAK PERTAMA'
            ),
            clauseRow(
              '2.2',
              `Perusahaan pengguna jasa PIHAK PERTAMA (atau disebut User) di dalam hal ini adalah ${userName} yang beralamat di ${userAddress}`
            ),
            clauseRow(
              '2.3',
              `PIHAK PERTAMA memberikan pekerjaan kepada PIHAK KEDUA dengan status sebagai karyawan kontrak dengan jabatan sebagai  ${employee.jabatan}  dan dipekerjakan / ditugaskan di ${office?.nama_kantor || userName} beralamat di  ${lokasiCabangAlamat}  dan / atau cabang lainnya yang ditunjuk oleh ${userName}.`
            ),
            clauseRow(
              '2.4',
              'Perpindahan dari satu perusahaan ke perusahaan selaku Mitra PIHAK PERTAMA harus memenuhi unsur-unsur pemenuhan kebutuhan dan kualifikasi dari Mitra.'
            ),
            clauseRow(
              '2.5',
              'Bahwa hubungan kerja dalam perjanjian kerja ini diadakan dan disepakati oleh PIHAK PERTAMA dan PIHAK KEDUA tanpa ada campur tangan dan / atau pengaruh dari pihak lain.'
            ),
            clauseRow(
              '2.6',
              'Bahwa setelah membaca sebagian atau seluruh isi perjanjian ini PIHAK KEDUA telah mengerti dan memahami sehingga dapat menyetujui dengan ikhlas dan sukarela untuk menerima dan mematuhi segala ketentuan dan persyaratan yang telah ditetapkan oleh PIHAK PERTAMA.'
            ),
          ]),

          ...pasalTitle('Pasal 3', 'LINGKUP TUGAS / PEKERJAAN DAN TANGGUNG JAWAB'),
          clauseTable([
            clauseRow('3.1', `Lingkup Tugas / pekerjaan PIHAK KEDUA adalah sesuai dengan 'Uraian Tugas' yang telah diberikan PIHAK PERTAMA dan ${userName}.`),
            clauseRow('3.2', 'PIHAK KEDUA menyatakan bersedia untuk bekerja pada PIHAK PERTAMA, dan akan menjalankan pekerjaannya secara baik dan bertanggung jawab sesuai dengan ketentuan PIHAK PERTAMA.'),
            clauseRow('3.3', `PIHAK KEDUA wajib melaksanakan seluruh tugas yang diberikan oleh ${userName} atau PIHAK PERTAMA, saat jam kerja secara baik dan bertanggung jawab, serta melaporkan hasil kerjanya tersebut kepada atasannya yang berwenang.`),
            clauseRow('3.4', `PIHAK KEDUA berkewajiban menjalankan tugasnya secara maksimal untuk meningkatkan produktifitas, kwalitas, efisiensi kerja, dan turut menjaga nama baik ${userName} atau PIHAK PERTAMA, serta menjaga iklim ketenangan kerja.`),
            clauseRow('3.5', 'PIHAK KEDUA wajib bersikap sopan, jujur, loyal, disiplin, bertanggung jawab, mentaati perintah Atasannya, mematuhi semua tata tertib dan peraturan perusahaan, menghormati dan menghargai kepada perusahaan maupun kepada sesama karyawan, serta bersikap professional dalam bekerja.'),
            clauseRow('3.6', `PIHAK KEDUA wajib untuk mentaati setiap instruksi, perintah atau peraturan-peraturan yang dikeluarkan oleh Atasannya atau ${userName}, baik lisan maupun tertulis dalam rangka melaksanakan syarat-syarat dari kesepakatan ini, seperti LARANGAN : Merokok dalam area perusahaan, mencabut / merobek / mencoret-coret brosur yang masih berlaku dan dipergunakan dalam perusahaan, mencoret-coret dinding/tembok perusahaan, berambut gondrong / rambut dicat, memakai: anting-anting / gelang / kalung atau benda-benda lain yang tidak patut dikenakan sebagaimana layaknya seorang karyawan, berpakaian yang tidak pantas / tidak sopan / tidak layak selaku seorang karyawan, memakai pakaian yang beratribut POLRI / TNI / ORMAS / PARPOL / Instansi-instansi atau Lembaga-lembaga lainnya, berdagang / berjualan barang-barang atau segala sesuatu yang bertujuan untuk kepentingan pribadi, dan sebagainya.`),
            clauseRow('3.7', `PIHAK KEDUA wajib mempertanggungjawabkan segala kelalaian dan / kecerobohannya yang berakibat rusak atau hilangnya barang / peralatan / dokumen / uang milik ${userName} atau PIHAK PERTAMA, dan bersedia memperbaiki atau menggantinya sesuai dengan nilai kerugian yang ditimbulkannya.`),
            clauseRow('3.8', `PIHAK KEDUA dalam bekerja wajib mentaati untuk tidak melakukan Froud (melakukan kecurangan) kepada calon nasabah/klien, menjaga kerahasiaan upah, tunjangan, dan / atau bila menerima komisi, bonus, dll., yang diterima dari PIHAK PERTAMA atau ${userName} selaku pengguna jasa tenaga kerja dan DILARANG untuk memberitahukan / membocorkannya kepada pihak lain.`),
            clauseRow('3.9', 'PIHAK KEDUA menyatakan bersedia untuk ditugaskan baik bersifat sementara, atau untuk sampai selesainya batas waktu perjanjian kerja, atau untuk waktu permanen apabila ditugaskan / pemindahan kerja / dimutasi / rotasi / demosi ke Divisi / Bagian / Unit Kerja lain atau perusahaan rekanan PIHAK PERTAMA.'),
            clauseRow('3.10', `PIHAK KEDUA wajib hadir di perusahaan selambat-lambatnya 15 menit sebelum jam kerja efektif dan / atau diatur lain oleh ${userName} dan wajib fingger print dan / atau mengisi kartu absensinya saat hadir kerja dan pulang kerja (tidak boleh diwakilkan oleh orang lain).`),
          ]),

          ...pasalTitle('Pasal 4', 'BESAR UPAH, TUNJANGAN, FASILITAS, DAN CARA PEMBAYARAN'),
          clauseTable([
            clauseRow(
              '4.1',
              [
                new TextRun({ text: `PIHAK PERTAMA meneruskan upah yang dibayarkan oleh ${userName} (User) atas pekerjaan atau jasa yang telah dilakukan oleh PIHAK KEDUA setiap bulannya yang jumlahnya sesuai dengan kesepakatan yang telah disetujui oleh kedua belah pihak, dengan rincian sebagai berikut :`, font: FONT, size: SZ }),
              ],
              [
                upahDetailTable,
                new Paragraph({
                  alignment: AlignmentType.JUSTIFIED,
                  spacing: { before: 40, line: 260 },
                  children: [
                    new TextRun({ text: `* Upah Pokok akan menyesuaian perubahan UMK berjalan di tahun ${tahunUmk} (Bilamana PIHAK KEDUA ditugaskan / pemindahan kerja / dimutasi / rotasi / demosi ke divisi / bagian / unit kerja lain / Perusahaan / User lain sebagaimana yang ditugaskan demi kelancaran operasional Perusahaan maka sebagai akibat dari perubahan dan / atau penambahan tersebut akan dibuatkan Amandemen)`, font: FONT, size: SZ }),
                  ],
                }),
              ]
            ),
            clauseRow('4.2', 'PIHAK PERTAMA hanya memberikan hak-hak kepada PIHAK KEDUA sebagaimana yang tercantum di dalam perjanjian kerja saja, sehingga hak-hak lain berupa fasilitas maupun pemberian lainnya diluar isi perjanjian ini tidak diberikan kecuali atas persetujuan dan keputusan PIHAK PERTAMA.'),
            clauseRow('4.3', 'Ketidak hadiran yang dikarenakan sakit, ijin sakit, ijin, alpa / mangkir, sering terlambat kerja selama sebulan akan mengurangi upah tersebut diatas pada pasal 4 ayat 4.1. secara prorata'),
            clauseRow('4.4', 'Apabila terjadi ada kenaikan upah ataupun tunjangan maka akan dibuatkan perjanjian tambahan (Addendum).'),
            clauseRow('4.5', 'Pajak penghasilan dipotong dari gaji PIHAK KEDUA oleh PIHAK PERTAMA setiap bulannya.'),
            clauseRow('4.6', 'PIHAK KEDUA mendapatkan tunjangan kesejahteraan berupa BPJS Ketenagakerjaan, dengan fasilitas berupa Jaminan Kecelakaan Kerja (JKK), Jaminan Kematian (JKm), ditanggung semua oleh PIHAK PERTAMA, dan Jaminan Hari Tua (JHT) sebesar 5,7 % dengan rincian 3,7 % ditanggung PIHAK PERTAMA dan ditanggung PIHAK KEDUA 2 % dari upah, Jaminan Pensiun (JP) dengan rincian 2% ditanggung PIHAK PERTAMA dan 1 % ditanggung PIHAK KEDUA, serta BPJS Kesehatan yang potongannya sesuai dengan peraturan yang berlaku (4% PIHAK PERTAMA & 1 % PIHAK KEDUA).'),
            clauseRow('4.7', 'PIHAK KEDUA sepakat bahwa Tunjangan Hari Raya (THR) hanya dibayarkan bila sudah bekerja pada PIHAK PERTAMA minimum 1 (satu) bulan, dan PIHAK KEDUA bersedia menerima THR yang besarnya didasarkan atas perhitungan secara proporsional sesuai dengan lamanya masa kerja PIHAK KEDUA'),
            clauseRow('4.8', 'Dalam pembayaran upah PIHAK PERTAMA akan memberikan kepada PIHAK KEDUA setiap tanggal 25 (Duapuluh lima) atau sesuai kesepakatan dan akan ditransfer ke nomor rekening Bank PIHAK KEDUA yang telah ditentukan, apabila tanggal bersangkutan libur maka akan dibayarkan pada hari setelahnya.'),
          ]),

          ...pasalTitle('Pasal 5', 'HARI DAN WAKTU KERJA'),
          clauseTable([
            clauseRow('5.1', `Selama bekerja pada ${userName} selaku pengguna jasa tenaga kerja PIHAK PERTAMA atau PIHAK PERTAMA, PIHAK KEDUA dipekerjakan dengan hari dan waktu kerja adalah sesuai dengan jam Kerja ${userName}. -Jadwal jam kerja dan jam istirahat bisa diatur / ditentukan lain oleh pihak ${userName} dengan melihat kebutuhan kerja, kondisi dan situasi yang ada`),
            clauseRow('5.2', `PIHAK KEDUA apabila diperlukan oleh Pihak ${userName} atau PIHAK PERTAMA wajib dan siap melaksanakan kerja diluar Jam Kerja dan / atau bila ada kegiatan pekerjaan di kota lain.`),
            clauseRow('5.3', `Waktu gilir kerja, libur dan lain-lain ditentukan oleh pihak ${userName} selaku pengguna jasa PIHAK PERTAMA.`),
          ]),

          ...pasalTitle('Pasal 6', 'PERATURAN PERUSAHAAN DAN TATA TERTIB'),
          clauseTable([
            clauseRow('6.1', 'Sebagai karyawan PIHAK KEDUA berkewajiban tunduk dan taat sepenuhnya terhadap Peraturan Perusahaan, tata tertib perusahaan dan kedisiplinan yang telah lazim berlaku pada perusahaan, dan kebijakan-kebijakan yang sudah ada maupun yang akan diadakan oleh perusahaan.'),
            clauseRow('6.2', 'PIHAK KEDUA sanggup dan bersedia tidak akan melanggar ketentuan / kebijakan perusahaan tersebut diatas, serta tidak akan menuntut dan atau memaksakan kehendaknya kepada perusahaan baik secara langsung atau melalui pihak ketiga terhadap segala sesuatu atau hal apapun yang lebih atau diluar apa yang telah diatur dalam Surat Perjanjian Kerja ini.'),
            clauseRow('6.3', `PIHAK KEDUA dilarang menggunakan fasilitas baik sarana maupun prasarana milik Perusahaan untuk kepentingan atau keuntungan pribadi tanpa persetujuan atau ijin tertulis dari Pimpinan Perusahaan (baik dari ${userName} atau PIHAK PERTAMA).`),
          ]),

          ...pasalTitle('Pasal 7', 'MANGKIR DAN IJIN / SAKIT'),
          clauseTable([
            clauseRow('7.1', `Dalam hal PIHAK KEDUA tidak masuk bekerja tanpa alasan yang sah atau hal-hal yang tidak dapat diterima alasannya oleh PIHAK PERTAMA atau Pihak ${userName}, maka dianggap sebagai mangkir kerja.`),
            clauseRow('7.2', 'Karyawan yang tidak masuk kerja karena ijin, sakit, maka harus melampirkan Surat Keterangan Dokter atau Pihak yang berwenang, dan apabila tidak melampirkannya maka dianggap mangkir.'),
          ]),

          ...pasalTitle('Pasal 8', 'BERAKHIRNYA HUBUNGAN KERJA'),
          pJustified('Hubungan kerja dalam Perjanjian Kerja ini dapat berakhir dengan sendirinya (putus demi hukum) karena antara lain disebabkan hal-hal sebagai berikut :', 60),
          clauseTable([
            clauseRow('8.1', 'PIHAK KEDUA meninggal dunia dan / atau memasuki masa pensiun ( usia 56 th)'),
            clauseRow('8.2', 'Perjanjian Kerja berakhir setelah selesainya masa perjanjian kerja waktu tertentu.'),
            clauseRow('8.3', 'Atas kesalahan data yang PIHAK KEDUA buat dalam daftar Riwayat Hidupnya, akan berakibat pemutusan hubungan kerja.'),
            clauseRow('8.4', 'Force Majeur sehingga perusahaan tidak memungkinkan lagi untuk melangsungkan kegiatannya.'),
            clauseRow('8.5', 'PIHAK KEDUA pada saat yang sama bekerja pada perusahaan lain tanpa ada persetujuan dari PIHAK PERTAMA.'),
            clauseRow('8.6', 'PIHAK KEDUA tidak masuk kerja tanpa keterangan secara berturut-turut selama 3 (tiga) hari.'),
            clauseRow('8.7', 'PIHAK KEDUA mengalami sakit yang berkepanjangan (lebih dari 10 hari dan bukan merupakan sakit akibat kecelakaan kerja) atau sering sakit-sakitan atau seringkali tidak masuk kerja dengan berbagai alasan (dalam 1 bulan lebih 5 hari tidak masuk kerja).'),
            clauseRow('8.8', 'PIHAK KEDUA tidak mampu menjalankan tugas dan pekerjaannya atau seringkali membuat kesalahan sehingga mengakibatkan kerugian atau dapat atau hampir merugikan perusahaan.'),
            clauseRow('8.9', `PIHAK KEDUA tidak dapat mempertanggungjawabkan tugas dan hasil pekerjaannya kepada PIHAK PERTAMA atau Pihak ${userName}.`),
            clauseRow('8.10', 'PIHAK KEDUA di kemudian hari dalam masa perjanjian ini terbukti mengidap penyakit menular / penyakit yang sulit disembuhkan sehingga mengganggu aktifitas kerja.'),
            clauseRow('8.11', 'Melakukan perbuatan asusila atau pelecehan seksual terhadap sesama pekerja atau orang lain.'),
            clauseRow('8.12', 'Membocorkan rahasia perusahaan, mengancam / menghasut / mengintimidasi / menghina secara kasar teman kerja, atasan, atau Direksi dan staff kantor, melakukan pemerasan, penipuan, pencurian, manipulasi dan penggelapan barang milik perusahaan, pengusaha, pimpinan, teman kerja, dan rekanan pengusaha, serta modus-modus lain yang mana hal tersebut merupakan pelanggaran berat.'),
            clauseRow('8.13', 'Membawa senjata tajam / senjata api yang tidak ada surat resmi dari pihak berwenang, mabuk minuman yang memabukkan, memakai obat bius / obat-obatan terlarang dan / atau menyalahgunakan obat-obatan terlarang dilingkungan kerja atau pada saat jam kerja.'),
            clauseRow('8.14', 'Menghina atau melakukan penganiayaan terhadap tamu atau pimpinan, atasan, bawahan atau sesama pekerja.'),
            clauseRow('8.15', 'Tidak mengindahkan atau tetap sering melakukan suatu tindakan / perbuatan / sikap yang serupa meskipun telah mendapatkan teguran, peringatan, atau surat peringatan dari atasannya, antara lain: indisipliner (sering terlambat masuk kerja, sering mangkir/ijin, tidur atau tidur-tiduran pada waktu bertugas / jam kerja dsb.), dan tindakan / perbuatan / sikap lainnya yang sifatnya merugikan perusahaan.'),
            clauseRow('8.16', 'Melakukan tindak pidana atau perbuatan kriminal atau perbuatan-perbuatan lain yang diancam dengan hukuman penjara minimal 6 bulan.'),
            clauseRow('8.17', 'Ditetapkan PIHAK PERTAMA oleh karena PIHAK KEDUA tidak menunjukan prestasi ataupun sikap sebagai pekerja yang baik, sesuai dengan peraturan perusahaan yang berlaku, dan kebutuhan kerja yang ada.'),
            clauseRow('8.18', 'Tidak mampu / tidak bersedia / tidak cakap / terkesan malas / lamban dalam bekerja / tidak sanggup / tidak mau / menolak untuk melaksanakan tugas / pekerjaan yang telah diperjanjikan dalam perjanjian kerja secara baik, benar, dan bertanggung jawab.'),
            clauseRow('8.19', 'Karena kelalaian / kecerobohan dalam melakukan tugas atau dengan sengaja merusak atau membiarkan diri atau rekan sekerja dan perusahaan dalam keadaan bahaya.'),
            clauseRow('8.20', 'Menerima hadiah, meminta tip baik secara terang-terangan atau terselubung atau jasa-jasa lainnya dari tamu, supplier atau pihak lainnya dalam bentuk apapun yang ada hubungannya baik langsung maupun tidak langsung dengan jabatannya.'),
            clauseRow('8.21', 'Melakukan perbuatan Froud (kecurangan) dan Penyalahgunaan jabatan untuk kepentingan pribadi / pihak lain baik secara langsung maupun tidak langsung, sehingga merugikan atau dapat atau hampir merugikan perusahaan atau pekerja lainnya.'),
            clauseRow('8.22', 'PIHAK KEDUA tidak mematuhi ketentuan pasal 2 ayat 2.5 perjanjian ini dengan melibatkan dan / menguasakan kepada pihak lain yang berkaitan baik langsung maupun tidak langsung berkaitan dengan hubungan kerja, hak dan kewajiban kedua belah pihak.'),
            clauseRow('8.23', 'PIHAK KEDUA terlibat langsung maupun tidak langsung mogok kerja / unjuk rasa dan / membuat kegaduhan sehingga menghambat / mengganggu proses pekerjaan.'),
            clauseRow('8.24', `Ada permintaan secara lisan maupun tertulis dari pihak pengguna jasa dalam hal ini ${userName} untuk menghentikan PIHAK KEDUA dari jabatannya karena dianggap :`),
            subClauseRow('8.24.1.', 'Tidak dapat memenuhi target marketing / pekerjaan yang telah ditentukan User, yang mana target marketing / pekerjaan tersebut telah disepakati / disetujui oleh PIHAK KEDUA baik dalam hal jangka waktu (tempo) maupun jumlah (besarnya).'),
            subClauseRow('8.24.2.', 'Efisiensi dari pihak pengguna jasa yang menyebabkan pemutusan hubungan kerja sebelum habis masa kontrak kerja.'),
            subClauseRow('8.24.3.', 'Selama 3 (tiga) hari secara terus-menerus berhalangan hadir tanpa surat pemberitahuan atau mangkir.'),
            subClauseRow('8.24.4.', `Melakukan pelanggaran serius dan tidak mematuhi Peraturan Perusahaan yang telah disampaikan oleh PIHAK PERTAMA ataupun ${userName} selaku pengguna jasa dan telah diperingatkan secara lisan maupun tertulis.`),
            subClauseRow('8.24.5.', `Selesainya hubungan kerja antara PIHAK PERTAMA dengan ${userName}.`),
            clauseRow('8.25', 'Tindakan-tindakan PIHAK KEDUA lainnya yang dapat berakibat pemutusan hubungan kerja ini tercantum juga dalam peraturan tidak tertulis yang tidak terpisahkan dari perjanjian ini.'),
            clauseRow('8.26', 'PIHAK KEDUA mengajukan permohonan pengunduran diri secara baik-baik yang disetujui atau diterima oleh PIHAK PERTAMA wajib memberitahukan selambat-lambatnya 1 (satu) bulan / 30 (tigapuluh) hari sebelumnya secara tertulis kepada PIHAK PERTAMA (dihitung sejak surat diterima oleh PIHAK PERTAMA dan bukan yang diberikan ke User), melanggar ketentuan ini berakibat upah/gaji dan lain-lain tidak dibayarkan dan surat referensi tidak diberikan.'),
            clauseRow('8.27', 'PIHAK KEDUA menyatakan sepakat, sanggup dan bersedia tanpa syarat untuk dikenakan sanksi administrasi oleh PIHAK PERTAMA bilamana sebelum tanggal Perjanjian Kerja ini berakhir mengundurkan diri dan / 3 (tiga) hari berturut-turut mangkir kerja tanpa ada Surat Keterangan yang sah (hal tersebut dianggap mengundurkan diri), berkewajiban mengembalikan ID Card, seragam (bila ada), dan membayar / mengembalikan uang sebesar 1 (satu) bulan upah pokok kepada PIHAK PERTAMA dan juga tidak berhak atas upah/gaji dalam bulan berjalan bilamana mengakhiri hubungan PKWT sebelum habis waktu kalender penggajian.'),
          ]),
          pJustified('Pemutusan hubungan kerja ini PIHAK PERTAMA tidak mempunyai kewajiban memberi ganti rugi ataupun pesangon dalam bentuk apapun.', 90),

          ...pasalTitle('Pasal 9', 'RAHASIA PERUSAHAAN'),
          pJustified(
            'Sebagai Karyawan aktif maupun tidak aktif, PIHAK KEDUA berkewajiban menjaga “ RAHASIA PERUSAHAAN “, antara lain: Kondisi keuangan perusahaan, Upah/Gaji karyawan, Sistem manajemen & praktek bisnisnya, Teknik-teknik produksi, perjanjian-perjanjian, dan lain-lain yang lazim harus dirahasiakan terhadap: orang lain, perusahaan-perusahaan lain, instansi-instansi lain dan pihak manapun juga yang tidak ada kepentingannya dengan PERUSAHAAN. Membocorkan RAHASIA PERUSAHAAN adalah merupakan pelanggaran berat.',
            90
          ),

          ...pasalTitle('Pasal 10', 'PENYELESAIAN PERSELISIHAN'),
          clauseTable([
            clauseRow('10.1', 'PIHAK PERTAMA dan PIHAK KEDUA menyetujui bahwa apabila terjadi perselisihan atau perbedaan pendapat antara kedua belah pihak, maka sepakat untuk diupayakan / diselesaikan secara musyawarah mufakat bersama.'),
            clauseRow('10.2', 'Apabila jalan musyawarah tersebut pada ayat 10.1. ini tidak tercapai kesepakatan, maka kedua belah pihak sepakat untuk menyelesaikan melalui bantuan Dinas Tenaga Kerja setempat.'),
          ]),

          ...pasalTitle('Pasal 11', 'PENUTUP'),
          clauseTable([
            clauseRow('11.1', 'Hal-hal yang tidak atau belum cukup diatur dalam Surat Perjanjian Kerja ini akan diatur lebih lanjut dan dituangkan dalam bentuk Surat Perjanjian Tambahan (Addendum) yang akan menjadi satu kesatuan dan merupakan bagian yang tidak terpisahkan dari surat perjanjian ini.'),
            clauseRow('11.2', 'Perjanjian sah dan mengikat sejak ditandatangani oleh para pihak.'),
          ]),

          pJustified(
            'Demikian Surat Perjanjian Kerja Waktu Tertentu ini dibuat dalam keadaan sehat jasmani dan rohani tanpa ada unsur paksaan dari pihak lain, telah dibaca, dipahami, disetujui/disepakati dan ditandatangani oleh para pihak, yang dibuat rangkap 2 (dua), sah dan mengikat sejak ditandatangani oleh para pihak, sehingga masing-masing mempunyai kekuatan hukum yang sama, serta diberikan kepada para pihak sebagai pegangan masing-masing.',
            160
          ),

          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: [
                  new TableCell({ width: { size: 58, type: WidthType.PERCENTAGE }, borders: noBorders(), children: [new Paragraph({ children: [] })] }),
                  new TableCell({ width: { size: 16, type: WidthType.PERCENTAGE }, borders: noBorders(), children: [new Paragraph({ children: [new TextRun({ text: 'Dibuat di', font: FONT, size: SZ })] })] }),
                  new TableCell({ width: { size: 3, type: WidthType.PERCENTAGE }, borders: noBorders(), children: [new Paragraph({ children: [new TextRun({ text: ':', font: FONT, size: SZ })] })] }),
                  new TableCell({ width: { size: 23, type: WidthType.PERCENTAGE }, borders: noBorders(), children: [new Paragraph({ children: [new TextRun({ text: dibuatDi, font: FONT, size: SZ })] })] }),
                ],
              }),
              new TableRow({
                children: [
                  new TableCell({ width: { size: 58, type: WidthType.PERCENTAGE }, borders: noBorders(), children: [new Paragraph({ children: [] })] }),
                  new TableCell({ width: { size: 16, type: WidthType.PERCENTAGE }, borders: noBorders(), margins: { top: 80 }, children: [new Paragraph({ children: [new TextRun({ text: 'Pada tanggal', font: FONT, size: SZ })] })] }),
                  new TableCell({ width: { size: 3, type: WidthType.PERCENTAGE }, borders: noBorders(), margins: { top: 80 }, children: [new Paragraph({ children: [new TextRun({ text: ':', font: FONT, size: SZ })] })] }),
                  new TableCell({ width: { size: 23, type: WidthType.PERCENTAGE }, borders: noBorders(), margins: { top: 80 }, children: [new Paragraph({ children: [new TextRun({ text: formatTanggalSlash(pkwt.tanggal_mulai), font: FONT, size: SZ })] })] }),
                ],
              }),
            ],
          }),

          new Paragraph({ spacing: { before: 160 }, children: [] }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                children: [
                  new TableCell({
                    width: { size: 50, type: WidthType.PERCENTAGE },
                    borders: noBorders(),
                    children: [
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        spacing: { after: 880 },
                        children: [new TextRun({ text: 'PIHAK KEDUA', font: FONT, size: SZ })],
                      }),
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        children: [new TextRun({ text: employee.nama_karyawan.toUpperCase(), bold: true, font: FONT, size: SZ })],
                      }),
                    ],
                  }),
                  new TableCell({
                    width: { size: 50, type: WidthType.PERCENTAGE },
                    borders: noBorders(),
                    children: [
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        spacing: { after: 880 },
                        children: [new TextRun({ text: 'PIHAK PERTAMA', font: FONT, size: SZ })],
                      }),
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        children: [new TextRun({ text: p1Nama.toUpperCase(), bold: true, font: FONT, size: SZ })],
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      },
    ],
  });

  return Packer.toBuffer(doc);
}
