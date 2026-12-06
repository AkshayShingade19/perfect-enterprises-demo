import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';
import { UPLOAD_DIR } from '../config';

export interface PdfItem {
  product_name: string; product_code?: string | null; hsn_code?: string | null;
  quantity: number; unit: string; rate: number; discount_amount: number; taxable_amount: number;
  gst_rate: number; gst_amount: number; total: number;
}

export interface PdfDoc {
  title: string;
  number: string;
  date: string;
  due_date?: string | null;
  party_label: string;
  party_name: string;
  party_gstin?: string | null;
  party_address?: string | null;
  party_state?: string | null;
  place_of_supply?: string | null;
  reference?: string | null;
  items: PdfItem[];
  subtotal: number;
  discount_total: number;
  additional_charges: number;
  taxable_amount: number;
  cgst: number;
  sgst: number;
  igst: number;
  round_off: number;
  grand_total: number;
  amount_paid?: number;
  balance?: number;
  payment_status?: string;
  payment_terms?: string | null;
  notes?: string | null;
  terms?: string | null;
  amount_in_words: string;
  is_gst: boolean;
  reverse_charge?: boolean;
  tax_type?: string;
}

const rupees = (paise: number) => `Rs. ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 3 });

function resolveImage(p: string | null | undefined): string | null {
  if (!p) return null;
  if (!/\.(png|jpe?g)$/i.test(p)) return null;
  const full = p.startsWith('/uploads/') ? path.join(UPLOAD_DIR, p.replace('/uploads/', '')) : p;
  return fs.existsSync(full) ? full : null;
}

export function streamDocumentPdf(doc: PdfDoc, company: any, size: 'a4' | 'a5' | 'thermal', stream: NodeJS.WritableStream) {
  if (size === 'thermal') return streamThermalPdf(doc, company, stream);

  const isA5 = size === 'a5';
  const W = isA5 ? 419.53 : 595.28;
  const H = isA5 ? 595.28 : 841.89;
  const M = isA5 ? 22 : 34;
  const usable = W - M * 2;
  const pdf = new PDFDocument({ size: isA5 ? 'A5' : 'A4', margin: M, bufferPages: true, autoFirstPage: true });
  pdf.pipe(stream as any);

  const navy = '#0B1B34';
  const blue = '#1D4ED8';
  const grey = '#5B6B82';
  const light = '#F1F5FB';
  const line = '#D8E0EC';
  const green = '#0F7A5A';
  const red = '#B42318';

  let y = M;
  const bottom = H - M - 24;
  const baseFont = isA5 ? 7.2 : 8.2;

  function hline(x1: number, y1: number, x2: number) {
    pdf.moveTo(x1, y1).lineTo(x2, y1).strokeColor(line).lineWidth(0.6).stroke();
  }

  function drawPageFooter() {
    const pageNo = pdf.bufferedPageRange().start + 0;
    void pageNo;
  }

  // ---------- Letterhead ----------
  const logo = resolveImage(company.logo_path);
  let headerLeft = M;
  if (logo) {
    try { pdf.image(logo, M, M - 4, { fit: [isA5 ? 54 : 70, isA5 ? 54 : 70] }); headerLeft = M + (isA5 ? 62 : 80); } catch { /* ignore */ }
  }
  pdf.font('Helvetica-Bold').fontSize(isA5 ? 15 : 19).fillColor(navy)
    .text(String(company.name || 'PERFECT ENTERPRISES'), headerLeft, y, { width: usable * 0.62, lineBreak: false });
  y += isA5 ? 18 : 23;
  pdf.font('Helvetica').fontSize(isA5 ? 6.6 : 7.4).fillColor(grey);
  const compLines = [
    [company.address1, company.address2, company.city ? `${company.city} - ${company.pincode || ''}` : ''].filter(Boolean).join(', '),
    [company.state ? `${company.state}${company.state_code ? ' (State Code: ' + company.state_code + ')' : ''}` : ''].filter(Boolean).join(' '),
    [company.phone, company.email, company.website].filter(Boolean).join('  |  '),
    company.gstin ? `GSTIN: ${company.gstin}${company.pan ? '   PAN: ' + company.pan : ''}` : (company.pan ? `PAN: ${company.pan}` : ''),
  ].filter(Boolean);
  for (const l of compLines) {
    pdf.text(l, headerLeft, y, { width: usable * 0.66, lineBreak: false, ellipsis: true });
    y += isA5 ? 9 : 10;
  }

  // Document box right side
  const boxW = isA5 ? 128 : 168;
  const boxX = W - M - boxW;
  const boxY = M - 2;
  pdf.roundedRect(boxX, boxY, boxW, isA5 ? 62 : 74, 5).fillColor(navy).fill();
  pdf.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(isA5 ? 10 : 12.5)
    .text(doc.title.toUpperCase(), boxX + 10, boxY + 9, { width: boxW - 20, align: 'right' });
  pdf.font('Helvetica').fontSize(isA5 ? 6.6 : 7.4).fillColor('#C9D6EA');
  pdf.text(`${doc.title === 'Credit Note' || doc.title === 'Debit Note' ? 'Note No.' : 'Invoice No.'}`, boxX + 10, boxY + (isA5 ? 25 : 30), { width: boxW - 20, align: 'right' });
  pdf.font('Helvetica-Bold').fontSize(isA5 ? 8 : 9).fillColor('#FFFFFF')
    .text(doc.number, boxX + 10, boxY + (isA5 ? 33 : 39), { width: boxW - 20, align: 'right' });
  pdf.font('Helvetica').fontSize(isA5 ? 6.4 : 7.2).fillColor('#C9D6EA')
    .text(`${doc.date}${doc.due_date ? '  ·  Due ' + doc.due_date : ''}`, boxX + 10, boxY + (isA5 ? 47 : 55), { width: boxW - 20, align: 'right' });

  y = Math.max(y, boxY + (isA5 ? 70 : 82)) + (isA5 ? 4 : 8);
  pdf.rect(M, y, usable, 2.5).fillColor(blue).fill();
  y += isA5 ? 10 : 13;

  // ---------- Party + meta ----------
  const halfGap = 10;
  const colW = (usable - halfGap) / 2;
  const partyBoxH = isA5 ? 76 : 86;
  pdf.roundedRect(M, y, colW, partyBoxH, 4).fillColor(light).fill();
  pdf.roundedRect(M + colW + halfGap, y, colW, partyBoxH, 4).fillColor(light).fill();
  pdf.fillColor(blue).font('Helvetica-Bold').fontSize(isA5 ? 6.4 : 7).text(doc.party_label.toUpperCase(), M + 9, y + 7);
  pdf.fillColor(navy).font('Helvetica-Bold').fontSize(isA5 ? 8.2 : 9.2)
    .text(doc.party_name || '—', M + 9, y + (isA5 ? 17 : 19), { width: colW - 18, height: isA5 ? 11 : 12, ellipsis: true });
  pdf.font('Helvetica').fontSize(baseFont - 0.6).fillColor(grey);
  let py = y + (isA5 ? 31 : 34);
  const partyDetails = [
    doc.party_address || '', doc.party_state || '',
    doc.party_gstin ? `GSTIN: ${doc.party_gstin}` : '',
    doc.party_label === 'Supplier' && doc.reference ? `Supplier Bill: ${doc.reference}` : '',
  ].filter(Boolean);
  for (const lineTxt of partyDetails) {
    pdf.text(lineTxt, M + 9, py, { width: colW - 18, height: isA5 ? 18 : 20, ellipsis: true });
    py += isA5 ? 9 : 10;
  }

  // Meta box
  const mx = M + colW + halfGap + 9;
  let my = y + 7;
  const metaRows: Array<[string, string]> = [
    ['Invoice Date', doc.date],
    ['Due Date', doc.due_date || '—'],
    ['Place of Supply', doc.place_of_supply || '—'],
    ['Payment Terms', doc.payment_terms || '—'],
    ['Reverse Charge', doc.reverse_charge ? 'Yes' : 'No'],
    ['Tax Type', doc.is_gst ? (doc.tax_type || 'GST') : 'Bill of Supply'],
  ];
  pdf.fillColor(blue).font('Helvetica-Bold').fontSize(isA5 ? 6.4 : 7).text('DOCUMENT DETAILS', mx, my);
  my += isA5 ? 11 : 13;
  for (const [label, value] of metaRows) {
    pdf.font('Helvetica').fontSize(baseFont - 0.7).fillColor(grey).text(label, mx, my, { width: colW * 0.45, lineBreak: false });
    pdf.font('Helvetica-Bold').fontSize(baseFont - 0.7).fillColor(navy).text(String(value), mx + colW * 0.44, my, { width: colW * 0.48, align: 'right', lineBreak: false, ellipsis: true });
    my += isA5 ? 9 : 10.5;
  }

  y += partyBoxH + (isA5 ? 10 : 13);

  // ---------- Items table ----------
  const cols = [
    { key: 'sn', label: '#', w: 0.035, align: 'center' },
    { key: 'item', label: 'ITEM DESCRIPTION', w: 0.30, align: 'left' },
    { key: 'hsn', label: 'HSN', w: 0.085, align: 'center' },
    { key: 'qty', label: 'QTY', w: 0.065, align: 'right' },
    { key: 'rate', label: 'RATE', w: 0.09, align: 'right' },
    { key: 'disc', label: 'DISC', w: 0.075, align: 'right' },
    { key: 'taxable', label: 'TAXABLE', w: 0.105, align: 'right' },
    { key: 'gstp', label: 'GST%', w: 0.06, align: 'right' },
    { key: 'gst', label: 'GST AMT', w: 0.08, align: 'right' },
    { key: 'total', label: 'TOTAL', w: 0.105, align: 'right' },
  ];
  const colX: number[] = [];
  let cx = M;
  for (const c of cols) { colX.push(cx); cx += c.w * usable; }

  const rowH = isA5 ? 19 : 22;
  const headH = isA5 ? 16 : 19;

  function drawTableHeader() {
    pdf.rect(M, y, usable, headH).fillColor(navy).fill();
    pdf.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(isA5 ? 5.8 : 6.6);
    cols.forEach((c, i) => {
      const pad = 3;
      const w = c.w * usable - pad * 2;
      pdf.text(c.label, colX[i] + pad, y + (isA5 ? 5 : 6), { width: Math.max(w, 1), align: c.align as any, lineBreak: false });
    });
    y += headH;
  }
  drawTableHeader();

  const drawRow = (item: PdfItem, idx: number) => {
    if (y + rowH > bottom - 4) {
      pdf.addPage();
      y = M;
      drawTableHeader();
    }
    if (idx % 2 === 1) pdf.rect(M, y, usable, rowH).fillColor('#FAFBFD').fill();
    const values = [
      String(idx + 1), '', item.hsn_code || '', num(item.quantity), rupees(item.rate),
      item.discount_amount ? rupees(item.discount_amount) : '—', rupees(item.taxable_amount),
      `${item.gst_rate}%`, rupees(item.gst_amount), rupees(item.total),
    ];
    pdf.fillColor(navy).font('Helvetica').fontSize(isA5 ? 6.2 : 7);
    cols.forEach((c, i) => {
      if (c.key === 'item') return;
      const pad = 3;
      pdf.text(values[i], colX[i] + pad, y + (isA5 ? 6 : 7), { width: Math.max(c.w * usable - pad * 2, 1), align: c.align as any, lineBreak: false, ellipsis: true });
    });
    // Item name + code
    const nameW = cols[1].w * usable - 6;
    pdf.font('Helvetica-Bold').fontSize(isA5 ? 6.4 : 7.2).fillColor(navy)
      .text(item.product_name, colX[1] + 3, y + (isA5 ? 4 : 4.5), { width: nameW, height: isA5 ? 9 : 10, ellipsis: true });
    pdf.font('Helvetica').fontSize(isA5 ? 5.4 : 6).fillColor(grey)
      .text(`${item.product_code || ''}${item.unit ? ' · ' + item.unit : ''}`, colX[1] + 3, y + (isA5 ? 12 : 13), { width: nameW, height: 7, ellipsis: true });
    pdf.moveTo(M, y + rowH).lineTo(M + usable, y + rowH).strokeColor(line).lineWidth(0.4).stroke();
    y += rowH;
  };

  doc.items.forEach((item, i) => drawRow(item, i));
  if (!doc.items.length) {
    pdf.rect(M, y, usable, rowH).fillColor('#FAFBFD').fill();
    pdf.fillColor(grey).font('Helvetica').fontSize(baseFont).text('No items', M + 6, y + 7);
    y += rowH;
  }

  // ---------- Totals ----------
  const totalsW = isA5 ? 200 : 235;
  const leftW = usable - totalsW - 14;
  if (y > bottom - (isA5 ? 150 : 185)) { pdf.addPage(); y = M; }
  const startTotals = y + 9;

  const drawTotals = () => {
    let ty = startTotals;
    const rightX = M + usable - totalsW;
    const totalRows: Array<[string, string, boolean?]> = [
      ['Subtotal', rupees(doc.subtotal)],
      ['Discount', '-' + rupees(doc.discount_total)],
    ];
    if (doc.additional_charges) totalRows.push(['Additional Charges', rupees(doc.additional_charges)]);
    totalRows.push(['Taxable Amount', rupees(doc.taxable_amount)]);
    if (doc.is_gst && !doc.reverse_charge) {
      if (doc.igst) totalRows.push(['IGST', rupees(doc.igst)]);
      if (doc.cgst) totalRows.push(['CGST', rupees(doc.cgst)]);
      if (doc.sgst) totalRows.push(['SGST', rupees(doc.sgst)]);
    }
    if (doc.round_off) totalRows.push(['Round Off', rupees(doc.round_off)]);
    pdf.font('Helvetica').fontSize(isA5 ? 7 : 8);
    for (const [label, value] of totalRows) {
      pdf.fillColor(grey).text(label, rightX, ty, { width: totalsW * 0.55, lineBreak: false });
      pdf.fillColor(navy).font('Helvetica-Bold').text(value, rightX + totalsW * 0.5, ty, { width: totalsW * 0.5, align: 'right', lineBreak: false });
      ty += isA5 ? 12 : 14;
    }
    ty += 2;
    pdf.rect(rightX, ty, totalsW, isA5 ? 24 : 28).fillColor(navy).fill();
    pdf.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(isA5 ? 8 : 9).text('GRAND TOTAL', rightX + 8, ty + (isA5 ? 8 : 9), { width: totalsW * 0.5 });
    pdf.fontSize(isA5 ? 10 : 11.5).text(rupees(doc.grand_total), rightX + totalsW * 0.45, ty + (isA5 ? 7 : 8), { width: totalsW * 0.52, align: 'right' });
    ty += isA5 ? 30 : 35;

    if (doc.balance !== undefined && doc.balance !== doc.grand_total) {
      pdf.font('Helvetica').fontSize(isA5 ? 6.6 : 7.2).fillColor(grey).text(`Paid: ${rupees(doc.amount_paid || 0)}`, rightX, ty, { width: totalsW, align: 'right', lineBreak: false });
      pdf.fillColor(doc.balance > 0 ? red : green).font('Helvetica-Bold').text(`Balance Due: ${rupees(doc.balance)}`, rightX, ty + (isA5 ? 9 : 10), { width: totalsW, align: 'right', lineBreak: false });
      ty += isA5 ? 20 : 23;
    }

    if (doc.payment_status) {
      const label = doc.payment_status === 'paid' ? 'PAID' : doc.payment_status === 'partial' ? 'PARTIALLY PAID' : 'UNPAID';
      const color = doc.payment_status === 'paid' ? green : doc.payment_status === 'partial' ? '#B26A00' : red;
      pdf.roundedRect(rightX + totalsW - 72, ty, 72, 16, 3).fillColor(color).fill();
      pdf.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7).text(label, rightX + totalsW - 72, ty + 4.5, { width: 72, align: 'center' });
    }
    return ty;
  };

  // Amount in words + bank + terms on left, totals right
  const leftTextW = leftW;
  pdf.font('Helvetica-Bold').fontSize(isA5 ? 6.4 : 7).fillColor(blue).text('AMOUNT IN WORDS', M, startTotals);
  pdf.font('Helvetica-Oblique').fontSize(isA5 ? 6.8 : 7.6).fillColor(navy)
    .text(doc.amount_in_words, M, startTotals + (isA5 ? 10 : 12), { width: leftTextW, height: 26 });
  let ly = startTotals + (isA5 ? 34 : 40);

  if (company.bank_account_number) {
    pdf.font('Helvetica-Bold').fontSize(isA5 ? 6.4 : 7).fillColor(blue).text('BANK DETAILS', M, ly);
    ly += isA5 ? 9 : 11;
    pdf.font('Helvetica').fontSize(isA5 ? 6.4 : 7.2).fillColor(grey);
    const bankLines = [
      `${company.bank_name || ''}${company.bank_branch ? ' · ' + company.bank_branch : ''}`,
      `A/c: ${company.bank_account_name || company.name} · ${company.bank_account_number}`,
      `IFSC: ${company.bank_ifsc || '—'}`,
    ];
    for (const l of bankLines) { pdf.text(l, M, ly, { width: leftTextW, lineBreak: false, ellipsis: true }); ly += isA5 ? 8.5 : 10; }
  }

  const tyEnd = drawTotals();
  y = Math.max(tyEnd, ly + 4) + (isA5 ? 6 : 10);

  if (doc.terms) {
    if (y > bottom - 60) { pdf.addPage(); y = M; }
    pdf.font('Helvetica-Bold').fontSize(isA5 ? 6.2 : 6.9).fillColor(blue).text('TERMS & CONDITIONS', M, y);
    y += isA5 ? 9 : 11;
    pdf.font('Helvetica').fontSize(isA5 ? 6.1 : 6.8).fillColor(grey)
      .text(doc.terms, M, y, { width: usable * 0.62, height: isA5 ? 42 : 52 });
  }

  // Signature
  const sigX = M + usable * 0.68;
  const sigY = Math.max(y, bottom - (isA5 ? 56 : 66));
  const sig = resolveImage(company.signature_path);
  if (sig) { try { pdf.image(sig, sigX + 20, sigY - 24, { fit: [90, 30] }); } catch { /* ignore */ } }
  pdf.moveTo(sigX, sigY + 12).lineTo(M + usable, sigY + 12).strokeColor(line).lineWidth(0.6).stroke();
  pdf.fillColor(navy).font('Helvetica-Bold').fontSize(isA5 ? 6.6 : 7.4).text(`For ${company.name}`, sigX, sigY + 17, { width: usable * 0.32, align: 'center' });
  pdf.font('Helvetica').fontSize(isA5 ? 5.8 : 6.4).fillColor(grey).text('Authorised Signatory', sigX, sigY + (isA5 ? 27 : 30), { width: usable * 0.32, align: 'center' });

  if (doc.notes) {
    pdf.font('Helvetica-Oblique').fontSize(isA5 ? 5.8 : 6.4).fillColor(grey).text(`Note: ${doc.notes}`, M, bottom - 24, { width: usable * 0.6, height: 20, ellipsis: true });
  }

  // Footers on all pages
  const range = pdf.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    pdf.switchToPage(range.start + i);
    pdf.font('Helvetica').fontSize(6).fillColor('#8190A5');
    pdf.text('This is a computer generated document. Goods once sold will not be taken back.', M, H - M - 2, { width: usable - 80, lineBreak: false });
    pdf.text(`Page ${i + 1} of ${range.count}`, W - M - 80, H - M - 2, { width: 80, align: 'right', lineBreak: false });
  }
  void drawPageFooter;

  pdf.end();
}

function streamThermalPdf(doc: PdfDoc, company: any, stream: NodeJS.WritableStream) {
  const W = 226.77;
  const pdf = new PDFDocument({ size: [W, 760], margin: 10, bufferPages: true });
  pdf.pipe(stream as any);
  const navy = '#0B1B34';
  const grey = '#555555';
  let y = 12;
  pdf.font('Helvetica-Bold').fontSize(11).fillColor(navy).text(company.name, 10, y, { width: W - 20, align: 'center' });
  y += 15;
  pdf.font('Helvetica').fontSize(6.5).fillColor(grey);
  for (const l of [company.address1, company.city, company.phone, company.gstin ? `GSTIN: ${company.gstin}` : ''].filter(Boolean)) {
    pdf.text(l, 10, y, { width: W - 20, align: 'center' }); y += 8.5;
  }
  y += 2;
  pdf.moveTo(10, y).lineTo(W - 10, y).dash(2, { space: 2 }).strokeColor('#999999').stroke().undash();
  y += 6;
  pdf.font('Helvetica-Bold').fontSize(8).fillColor(navy).text(doc.title.toUpperCase(), 10, y, { width: W - 20, align: 'center' });
  y += 12;
  pdf.font('Helvetica').fontSize(7).fillColor(navy);
  pdf.text(`No: ${doc.number}`, 10, y); y += 9;
  pdf.text(`Date: ${doc.date}`, 10, y); y += 9;
  pdf.text(`${doc.party_label}: ${doc.party_name}`, 10, y, { width: W - 20 }); y += 9;
  if (doc.party_gstin) { pdf.text(`GSTIN: ${doc.party_gstin}`, 10, y); y += 9; }
  y += 2;
  pdf.moveTo(10, y).lineTo(W - 10, y).strokeColor('#999999').lineWidth(0.5).stroke();
  y += 5;
  pdf.font('Helvetica-Bold').fontSize(6.5);
  pdf.text('ITEM', 10, y, { width: 95 });
  pdf.text('QTY', 105, y, { width: 30, align: 'right' });
  pdf.text('RATE', 135, y, { width: 38, align: 'right' });
  pdf.text('AMT', 175, y, { width: 42, align: 'right' });
  y += 9;
  pdf.font('Helvetica').fontSize(6.5);
  for (const item of doc.items) {
    if (y > 680) { pdf.addPage({ size: [W, 760], margin: 10 }); y = 12; }
    const h = Math.max(9, pdf.heightOfString(`${item.product_name} ${item.quantity}`, { width: 92 }));
    pdf.fillColor(navy).text(item.product_name, 10, y, { width: 92 });
    pdf.text(num(item.quantity), 105, y, { width: 30, align: 'right' });
    pdf.text((item.rate / 100).toFixed(2), 135, y, { width: 38, align: 'right' });
    pdf.text((item.total / 100).toFixed(2), 175, y, { width: 42, align: 'right' });
    y += h + 2;
  }
  y += 3;
  pdf.moveTo(10, y).lineTo(W - 10, y).strokeColor('#999999').lineWidth(0.5).stroke();
  y += 6;
  const row = (label: string, value: string, bold = false) => {
    pdf.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 8.5 : 7).fillColor(navy);
    pdf.text(label, 10, y, { width: 120 });
    pdf.text(value, 130, y, { width: 86, align: 'right' });
    y += bold ? 12 : 9;
  };
  row('Subtotal', rupees(doc.subtotal));
  if (doc.discount_total) row('Discount', '-' + rupees(doc.discount_total));
  row('Taxable', rupees(doc.taxable_amount));
  if (doc.cgst) row('CGST', rupees(doc.cgst));
  if (doc.sgst) row('SGST', rupees(doc.sgst));
  if (doc.igst) row('IGST', rupees(doc.igst));
  if (doc.round_off) row('Round Off', rupees(doc.round_off));
  row('GRAND TOTAL', rupees(doc.grand_total), true);
  if (doc.balance !== undefined && doc.balance !== doc.grand_total) row('Balance', rupees(doc.balance), true);
  y += 2;
  pdf.font('Helvetica-Oblique').fontSize(6).fillColor(grey).text(doc.amount_in_words, 10, y, { width: W - 20, align: 'center' });
  y += 16;
  pdf.font('Helvetica').fontSize(6.5).fillColor(grey).text('Thank you for your business!', 10, y, { width: W - 20, align: 'center' });
  pdf.end();
}
