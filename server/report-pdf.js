import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';

const PAPER_SIZES = {
  A4: [595.28, 841.89],
  F4: [609.45, 935.43],
  LETTER: [612, 792],
};

const BADGE_PALETTE = {
  green: { bg: '#ecfdf5', text: '#047857', border: '#a7f3d0' },
  amber: { bg: '#fffbeb', text: '#b45309', border: '#fde68a' },
  red: { bg: '#fef2f2', text: '#b91c1c', border: '#fecaca' },
  blue: { bg: '#eff6ff', text: '#1d4ed8', border: '#bfdbfe' },
  gray: { bg: '#f1f5f9', text: '#475569', border: '#cbd5e1' },
};

function loadLogoPath() {
  const candidates = [
    path.resolve(process.cwd(), 'public/logo-bsm.png'),
    path.resolve(process.cwd(), 'dist/logo-bsm.png'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function getColumnWeight(col) {
  const k = String(col.key || '').toLowerCase();
  if (k.includes('alamat') || k.includes('alasan') || k.includes('keterangan')) return 2.3;
  if (k.includes('nama_karyawan') || k.includes('employee_nama') || k.includes('nama_kantor')) return 1.8;
  if (k.includes('nama_area') || k.includes('nomor_surat') || k.includes('bank_rek')) return 1.75;
  if (k.includes('jabatan') || k.includes('pimpinan') || k.includes('ttl')) return 1.35;
  if (k.includes('upah') || k.includes('makan') || k.includes('ktp') || k.includes('bpjs')) return 1.25;
  if (k.includes('nib') || k.includes('tgl') || k.includes('tanggal') || k.includes('join')) return 1.1;
  if (k.includes('note') || k.includes('durasi') || k.includes('pkwt') || k.includes('kode') || k.includes('total_')) return 0.85;
  return 1.15;
}

export function buildReportPdfBuffer(payload) {
  return new Promise((resolve, reject) => {
    const orientation = payload.orientation === 'portrait' ? 'portrait' : 'landscape';
    const paperKey = String(payload.paperSize || 'A4').toUpperCase();
    const baseSize = PAPER_SIZES[paperKey] || PAPER_SIZES.A4;
    const size = orientation === 'landscape' ? [baseSize[1], baseSize[0]] : [baseSize[0], baseSize[1]];

    const marginX = 28;
    const marginTop = 26;
    const marginBottom = 34;

    const doc = new PDFDocument({
      size,
      margins: { top: marginTop, bottom: marginBottom, left: marginX, right: marginX },
      bufferPages: true,
      info: {
        Title: String(payload.title || 'Laporan Database'),
        Author: String(payload.companyName || 'HRIS'),
      },
    });

    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width;
    const pageH = doc.page.height;
    const contentW = pageW - marginX * 2;

    const title = String(payload.title || 'Laporan Database');
    const companyName = String(payload.companyName || '');
    const appName = String(payload.appName || '');
    const printedAt = String(payload.printedAt || '');
    const officeLabel = String(payload.officeLabel || 'Semua Area');
    const printedBy = String(payload.printedBy || 'Admin');
    const columns = Array.isArray(payload.columns) ? payload.columns : [];
    const rows = Array.isArray(payload.rows) ? payload.rows : [];
    const summaryCards = Array.isArray(payload.summaryCards) ? payload.summaryCards : [];

    const logoPath = loadLogoPath();

    // 1. Rounded Header Banner Card
    const headerY = marginTop;
    const headerH = 58;
    doc.save();
    doc.roundedRect(marginX, headerY, contentW, headerH, 11).fillAndStroke('#f4f8ff', '#cfe0f7');
    doc.restore();

    let titleLeft = marginX + 14;
    if (logoPath) {
      try {
        doc.image(logoPath, marginX + 12, headerY + 11, { fit: [78, 36], align: 'left', valign: 'center' });
        titleLeft = marginX + 98;
      } catch {
        titleLeft = marginX + 14;
      }
    }

    const metaBoxW = Math.min(220, contentW * 0.34);
    const metaBoxX = marginX + contentW - metaBoxW - 10;
    const titleW = Math.max(120, metaBoxX - titleLeft - 10);

    doc
      .fillColor('#0b2a66')
      .font('Helvetica-Bold')
      .fontSize(13)
      .text(title, titleLeft, headerY + 14, { width: titleW, ellipsis: true, lineBreak: false });

    const subText = [companyName, appName].filter(Boolean).join(' · ');
    if (subText) {
      doc
        .fillColor('#475569')
        .font('Helvetica')
        .fontSize(8.5)
        .text(subText, titleLeft, headerY + 32, { width: titleW, ellipsis: true, lineBreak: false });
    }

    // Rounded metadata box on right
    doc.save();
    doc.roundedRect(metaBoxX, headerY + 7, metaBoxW, headerH - 14, 8).fillAndStroke('#ffffff', '#dbe7f6');
    doc.restore();

    doc.font('Helvetica').fontSize(7.5).fillColor('#475569');
    doc.text(`Dicetak: ${printedAt}`, metaBoxX + 9, headerY + 12, { width: metaBoxW - 18, ellipsis: true, lineBreak: false });
    doc.text(`Area: ${officeLabel}`, metaBoxX + 9, headerY + 24, { width: metaBoxW - 18, ellipsis: true, lineBreak: false });
    doc.text(`Oleh: ${printedBy}`, metaBoxX + 9, headerY + 36, { width: metaBoxW - 18, ellipsis: true, lineBreak: false });

    // 2. 4 Rounded Summary KPI Cards
    let cursorY = headerY + headerH + 10;
    if (summaryCards.length > 0) {
      const cardGap = 8;
      const cardCount = summaryCards.length;
      const cardW = (contentW - cardGap * (cardCount - 1)) / cardCount;
      const cardH = 38;
      summaryCards.forEach((card, i) => {
        const cx = marginX + i * (cardW + cardGap);
        doc.save();
        doc.roundedRect(cx, cursorY, cardW, cardH, 9).fillAndStroke('#ffffff', '#dbe5f2');
        doc.restore();

        doc
          .fillColor('#64748b')
          .font('Helvetica-Bold')
          .fontSize(6.8)
          .text(String(card.label || '').toUpperCase(), cx + 10, cursorY + 8, { width: cardW - 20, lineBreak: false });
        doc
          .fillColor('#0042a6')
          .font('Helvetica-Bold')
          .fontSize(11)
          .text(String(card.value || '-'), cx + 10, cursorY + 19, { width: cardW - 20, ellipsis: true, lineBreak: false });
      });
      cursorY += cardH + 12;
    }

    // 3. Column Width Allocation
    const noColW = 24;
    const availW = contentW - noColW;
    const weights = columns.map(getColumnWeight);
    const weightSum = Math.max(1, weights.reduce((a, b) => a + b, 0));
    const colWidths = weights.map((w) => (w / weightSum) * availW);

    const fontSize = columns.length >= 11 ? 6.6 : columns.length >= 8 ? 7.2 : 7.8;
    const headerFontSize = Math.max(6.4, fontSize - 0.2);
    const cellPadX = 4.5;
    const cellPadY = 4.5;
    const tableHeaderH = 22;
    const maxY = pageH - marginBottom - 16;

    const drawTableHeader = (y) => {
      doc.save();
      doc.roundedRect(marginX, y, contentW, tableHeaderH, 8).fill('#0042a6');
      // Square off bottom corners slightly so rows join seamlessly while keeping top cleanly rounded
      doc.rect(marginX, y + tableHeaderH - 6, contentW, 6).fill('#0042a6');
      doc.restore();

      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(headerFontSize);
      doc.text('NO', marginX + 2, y + 7, { width: noColW - 4, align: 'center', lineBreak: false });

      let x = marginX + noColW;
      columns.forEach((col, i) => {
        const w = colWidths[i];
        doc
          .save()
          .strokeColor('#2d66be')
          .lineWidth(0.5)
          .moveTo(x, y + 3)
          .lineTo(x, y + tableHeaderH - 3)
          .stroke()
          .restore();

        doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(headerFontSize);
        doc.text(String(col.label || '').toUpperCase(), x + cellPadX, y + 7, {
          width: Math.max(10, w - cellPadX * 2),
          align: col.align || 'left',
          ellipsis: true,
          lineBreak: false,
        });
        x += w;
      });

      return y + tableHeaderH;
    };

    const drawPageTableFrame = (topY, bottomY) => {
      doc.save();
      doc.roundedRect(marginX, topY, contentW, Math.max(tableHeaderH, bottomY - topY), 8).lineWidth(0.8).stroke('#cbd5e1');
      doc.restore();
    };

    let sectionTableTop = cursorY;
    cursorY = drawTableHeader(cursorY);

    if (rows.length === 0) {
      const emptyH = 34;
      doc.fillColor('#64748b').font('Helvetica').fontSize(8.5).text(
        'Tidak ada data yang cocok dengan filter terpilih.',
        marginX,
        cursorY + 12,
        { width: contentW, align: 'center' }
      );
      cursorY += emptyH;
      drawPageTableFrame(sectionTableTop, cursorY);
    } else {
      for (let rIdx = 0; rIdx < rows.length; rIdx++) {
        const row = rows[rIdx];
        const cells = Array.isArray(row.cells) ? row.cells : [];

        // Measure dynamic row height so no text ever overlaps or gets clipped
        doc.font('Helvetica').fontSize(fontSize);
        let rowH = 17;
        for (let cIdx = 0; cIdx < columns.length; cIdx++) {
          const cell = cells[cIdx] || { text: '-' };
          const w = Math.max(12, colWidths[cIdx] - cellPadX * 2);
          const textH = doc.heightOfString(String(cell.text ?? '-'), { width: w });
          const needed = textH + cellPadY * 2;
          if (needed > rowH) rowH = needed;
        }
        rowH = Math.min(rowH, 68);

        // Page break with repeating rounded header
        if (cursorY + rowH > maxY) {
          drawPageTableFrame(sectionTableTop, cursorY);
          doc.addPage({ size, margins: { top: marginTop, bottom: marginBottom, left: marginX, right: marginX } });
          sectionTableTop = marginTop;
          cursorY = drawTableHeader(marginTop);
        }

        // Alternating zebra row fill
        if (rIdx % 2 === 1) {
          doc.save();
          doc.rect(marginX + 0.5, cursorY, contentW - 1, rowH).fill('#f8fbff');
          doc.restore();
        }

        // Bottom hairline divider
        doc.save();
        doc.strokeColor('#e7eef6').lineWidth(0.5).moveTo(marginX, cursorY + rowH).lineTo(marginX + contentW, cursorY + rowH).stroke();
        doc.restore();

        // Row number
        doc
          .fillColor('#64748b')
          .font('Helvetica')
          .fontSize(fontSize)
          .text(String(rIdx + 1), marginX + 2, cursorY + cellPadY, { width: noColW - 4, align: 'center' });

        // Data cells
        let x = marginX + noColW;
        for (let cIdx = 0; cIdx < columns.length; cIdx++) {
          const col = columns[cIdx];
          const cell = cells[cIdx] || { text: '-' };
          const w = colWidths[cIdx];
          const textVal = String(cell.text ?? '-');
          const align = col.align || 'left';

          doc.save().strokeColor('#eef2f6').lineWidth(0.4).moveTo(x, cursorY).lineTo(x, cursorY + rowH).stroke().restore();

          if (cell.badge && BADGE_PALETTE[cell.badge]) {
            const pal = BADGE_PALETTE[cell.badge];
            doc.font('Helvetica-Bold').fontSize(Math.max(6, fontSize - 0.5));
            const tw = Math.min(w - 8, doc.widthOfString(textVal) + 10);
            const pillH = 12;
            const pillX =
              align === 'center' ? x + (w - tw) / 2 : align === 'right' ? x + w - tw - 4 : x + cellPadX;
            const pillY = cursorY + Math.max(2.5, (rowH - pillH) / 2);

            doc.save();
            doc.roundedRect(pillX, pillY, tw, pillH, 6).fillAndStroke(pal.bg, pal.border);
            doc.restore();

            doc.fillColor(pal.text).text(textVal, pillX + 3, pillY + 2.5, {
              width: Math.max(8, tw - 6),
              align: 'center',
              ellipsis: true,
              lineBreak: false,
            });
          } else {
            doc.fillColor('#1e293b').font('Helvetica').fontSize(fontSize).text(textVal, x + cellPadX, cursorY + cellPadY, {
              width: Math.max(10, w - cellPadX * 2),
              align,
              height: rowH - cellPadY * 1.5,
              ellipsis: true,
            });
          }
          x += w;
        }

        cursorY += rowH;
      }

      drawPageTableFrame(sectionTableTop, cursorY);
    }

    // 4. Rounded Footer with Page Numbers across all pages
    const pageRange = doc.bufferedPageRange();
    const totalPages = pageRange.count;
    for (let i = 0; i < totalPages; i++) {
      doc.switchToPage(pageRange.start + i);
      const fy = pageH - marginBottom + 6;
      doc.save();
      doc.roundedRect(marginX, fy, contentW, 18, 6).fillAndStroke('#f8fafc', '#e2e8f0');
      doc.restore();

      doc.fillColor('#64748b').font('Helvetica').fontSize(7);
      doc.text(
        `Dokumen resmi dihasilkan otomatis oleh ${appName || 'Sistem HRIS'}${companyName ? ` (${companyName})` : ''}`,
        marginX + 10,
        fy + 5.5,
        { width: contentW - 110, ellipsis: true, lineBreak: false }
      );
      doc
        .fillColor('#0b2a66')
        .font('Helvetica-Bold')
        .fontSize(7.2)
        .text(`Halaman ${i + 1} / ${totalPages}`, marginX + contentW - 95, fy + 5.5, {
          width: 85,
          align: 'right',
          lineBreak: false,
        });
    }

    doc.end();
  });
}
