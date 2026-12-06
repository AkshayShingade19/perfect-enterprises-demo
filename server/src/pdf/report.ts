import PDFDocument from 'pdfkit';

export interface ReportColumn {
  header: string;
  key: string;
  width: number;
  align?: 'left' | 'right' | 'center';
  format?: 'currency' | 'number' | 'text' | 'date' | 'percent';
}

export interface ReportDoc {
  title: string;
  subtitle?: string;
  meta?: string[];
  columns: ReportColumn[];
  rows: Array<Record<string, any>>;
  totals?: Record<string, any>;
  summary?: Array<{ label: string; value: any; format?: string }>;
  orientation?: 'portrait' | 'landscape';
}

export function formatValue(value: any, format?: string): string {
  if (value === null || value === undefined || value === '') return '—';
  if (format === 'currency') return (Number(value) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (format === 'number') return Number(value).toLocaleString('en-IN', { maximumFractionDigits: 3 });
  if (format === 'percent') return `${Number(value).toFixed(2)}%`;
  if (format === 'date') return String(value);
  return String(value);
}

export function streamReportPdf(doc: ReportDoc, company: any, stream: NodeJS.WritableStream) {
  const landscape = doc.orientation === 'landscape';
  const W = landscape ? 841.89 : 595.28;
  const H = landscape ? 595.28 : 841.89;
  const M = 30;
  const usable = W - M * 2;
  const navy = '#0B1B34';
  const grey = '#5B6B82';
  const blue = '#1D4ED8';
  const border = '#DCE3EE';

  const pdf = new PDFDocument({ size: landscape ? 'A4' : 'A4', layout: landscape ? 'landscape' : 'portrait', margin: M, bufferPages: true });
  pdf.pipe(stream as any);
  let y = M;

  pdf.font('Helvetica-Bold').fontSize(15).fillColor(navy).text(company.name, M, y);
  y += 18;
  pdf.font('Helvetica').fontSize(8).fillColor(grey).text(
    [company.address1, company.city, company.state, company.gstin ? `GSTIN: ${company.gstin}` : ''].filter(Boolean).join(' · '),
    M, y, { width: usable * 0.75 }
  );
  y += 12;
  pdf.moveTo(M, y).lineTo(W - M, y).strokeColor(blue).lineWidth(2).stroke();
  y += 14;

  pdf.font('Helvetica-Bold').fontSize(14).fillColor(navy).text(doc.title, M, y);
  y += 18;
  if (doc.subtitle) { pdf.font('Helvetica').fontSize(8.5).fillColor(grey).text(doc.subtitle, M, y, { width: usable }); y += 12; }
  if (doc.meta?.length) {
    pdf.font('Helvetica').fontSize(7.5).fillColor(grey).text(doc.meta.join('   ·   '), M, y, { width: usable });
    y += 12;
  }
  y += 4;

  if (doc.summary?.length) {
    const boxW = usable / doc.summary.length;
    for (let i = 0; i < doc.summary.length; i++) {
      const s = doc.summary[i];
      const x = M + i * boxW;
      pdf.roundedRect(x, y, boxW - 4, 34, 3).fillColor('#F4F7FC').fill();
      pdf.fillColor(grey).font('Helvetica').fontSize(7).text(s.label.toUpperCase(), x + 8, y + 6, { width: boxW - 18, lineBreak: false, ellipsis: true });
      pdf.fillColor(navy).font('Helvetica-Bold').fontSize(10).text(formatValue(s.value, s.format || 'currency'), x + 8, y + 17, { width: boxW - 18, lineBreak: false, ellipsis: true });
    }
    y += 44;
  }

  const totalW = doc.columns.reduce((a, c) => a + c.width, 0);
  const colX: number[] = [];
  let cx = M;
  for (const col of doc.columns) { colX.push(cx); cx += (col.width / totalW) * usable; }
  const colWidths = doc.columns.map((c) => (c.width / totalW) * usable);
  const rowH = 18;
  const headH = 20;

  const drawHead = () => {
    pdf.rect(M, y, usable, headH).fillColor(navy).fill();
    pdf.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5);
    doc.columns.forEach((c, i) => {
      pdf.text(c.header.toUpperCase(), colX[i] + 4, y + 6.5, { width: Math.max(colWidths[i] - 8, 1), align: (c.align || 'left') as any, lineBreak: false, ellipsis: true });
    });
    y += headH;
  };
  drawHead();

  doc.rows.forEach((row, idx) => {
    if (y + rowH > H - M - 30) {
      pdf.addPage();
      y = M;
      drawHead();
    }
    if (idx % 2 === 1) pdf.rect(M, y, usable, rowH).fillColor('#FAFBFD').fill();
    doc.columns.forEach((c, i) => {
      pdf.fillColor(navy).font('Helvetica').fontSize(7.5)
        .text(formatValue(row[c.key], c.format), colX[i] + 4, y + 5.5, { width: Math.max(colWidths[i] - 8, 1), align: (c.align || 'left') as any, lineBreak: false, ellipsis: true });
    });
    pdf.moveTo(M, y + rowH).lineTo(M + usable, y + rowH).strokeColor(border).lineWidth(0.3).stroke();
    y += rowH;
  });

  if (!doc.rows.length) {
    pdf.fillColor(grey).font('Helvetica-Oblique').fontSize(9).text('No records found for the selected period.', M, y + 10, { width: usable, align: 'center' });
    y += 30;
  }

  if (doc.totals) {
    if (y + rowH > H - M - 30) { pdf.addPage(); y = M; drawHead(); }
    pdf.rect(M, y, usable, rowH).fillColor('#EEF3FB').fill();
    doc.columns.forEach((c, i) => {
      pdf.fillColor(navy).font('Helvetica-Bold').fontSize(7.5)
        .text(formatValue(doc.totals![c.key] ?? '', c.format), colX[i] + 4, y + 5.5, { width: Math.max(colWidths[i] - 8, 1), align: (c.align || 'left') as any, lineBreak: false, ellipsis: true });
    });
    y += rowH;
  }

  const range = pdf.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    pdf.switchToPage(range.start + i);
    pdf.font('Helvetica').fontSize(6.5).fillColor('#8794A8');
    pdf.text(`Generated on ${new Date().toLocaleString('en-IN')} · ${company.name}`, M, H - M + 6, { width: usable - 60, lineBreak: false, ellipsis: true });
    pdf.text(`Page ${i + 1} of ${range.count}`, W - M - 60, H - M + 6, { width: 60, align: 'right', lineBreak: false });
  }
  pdf.end();
}
