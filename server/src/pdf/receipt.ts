import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';
import { UPLOAD_DIR } from '../config';

export interface ReceiptDoc {
  receipt_no: string;
  date: string;
  party_label: 'Received From' | 'Paid To';
  party_name: string;
  amount: number;
  amount_in_words: string;
  mode: string;
  reference?: string | null;
  notes?: string | null;
  against?: string | null;
  party_address?: string | null;
  party_gstin?: string | null;
  balance?: number | null;
  document_total?: number | null;
}

function resolveImage(p: string | null | undefined) {
  if (!p || !/\.(png|jpe?g)$/i.test(p)) return null;
  const full = p.startsWith('/uploads/') ? path.join(UPLOAD_DIR, p.replace('/uploads/', '')) : p;
  return fs.existsSync(full) ? full : null;
}

const rupees = (paise: number) => `Rs. ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function streamReceiptPdf(data: ReceiptDoc, company: any, stream: NodeJS.WritableStream) {
  const W = 419.53, H = 595.28, M = 34;
  const pdf = new PDFDocument({ size: 'A5', margin: M, bufferPages: true });
  pdf.pipe(stream as any);
  const navy = '#0B1B34', grey = '#5B6B82', blue = '#1D4ED8';
  const usable = W - M * 2;

  const logo = resolveImage(company.logo_path);
  let x = M;
  if (logo) { try { pdf.image(logo, M, M, { fit: [46, 46] }); x = M + 54; } catch { /* ignore */ } }
  pdf.font('Helvetica-Bold').fontSize(14).fillColor(navy).text(company.name, x, M);
  pdf.font('Helvetica').fontSize(7).fillColor(grey).text(
    [company.address1, company.city, company.phone, company.email].filter(Boolean).join(' · '), x, M + 18, { width: usable - (x - M) }
  );
  pdf.text([company.state, company.gstin ? 'GSTIN: ' + company.gstin : ''].filter(Boolean).join(' · '), x, M + 30, { width: usable - (x - M) });

  let y = M + 62;
  pdf.rect(M, y, usable, 2).fillColor(blue).fill();
  y += 18;
  pdf.font('Helvetica-Bold').fontSize(13).fillColor(navy).text('PAYMENT RECEIPT', M, y, { width: usable, align: 'center' });
  y += 22;
  pdf.font('Helvetica').fontSize(8).fillColor(grey).text(`Receipt No.`, M, y);
  pdf.font('Helvetica-Bold').fillColor(navy).text(data.receipt_no, M + 60, y);
  pdf.font('Helvetica').fillColor(grey).text(`Date`, W - M - 100, y);
  pdf.font('Helvetica-Bold').fillColor(navy).text(data.date, W - M - 65, y);
  y += 22;

  pdf.roundedRect(M, y, usable, 66, 4).fillColor('#F4F7FC').fill();
  pdf.font('Helvetica-Bold').fontSize(7).fillColor(blue).text(data.party_label.toUpperCase(), M + 12, y + 10);
  pdf.font('Helvetica-Bold').fontSize(10.5).fillColor(navy).text(data.party_name, M + 12, y + 22);
  pdf.font('Helvetica').fontSize(7.5).fillColor(grey);
  if (data.party_address) pdf.text(data.party_address, M + 12, y + 38, { width: usable - 24, height: 12, ellipsis: true });
  if (data.party_gstin) pdf.text(`GSTIN: ${data.party_gstin}`, M + 12, y + 52, { width: usable - 24 });
  y += 80;

  pdf.roundedRect(M, y, usable, 58, 4).fillColor(navy).fill();
  pdf.font('Helvetica').fontSize(7).fillColor('#C9D6EA').text('AMOUNT RECEIVED' + (data.party_label === 'Paid To' ? ' / PAID' : ''), M + 14, y + 11);
  pdf.font('Helvetica-Bold').fontSize(20).fillColor('#FFFFFF').text(rupees(data.amount), M + 14, y + 22);
  pdf.font('Helvetica-Oblique').fontSize(7).fillColor('#C9D6EA').text(data.amount_in_words, M + 14, y + 46, { width: usable - 28, height: 20, ellipsis: true });
  y += 72;

  const rows: Array<[string, string]> = [
    ['Payment Mode', data.mode.toUpperCase()],
    ['Transaction Reference', data.reference || '—'],
    ['Against Document', data.against || 'On account / advance'],
  ];
  pdf.font('Helvetica').fontSize(8);
  for (const [label, value] of rows) {
    pdf.fillColor(grey).text(label, M, y);
    pdf.fillColor(navy).font('Helvetica-Bold').text(value, M + 140, y, { width: usable - 140, align: 'right' });
    pdf.font('Helvetica');
    y += 16;
  }
  if (data.document_total !== undefined && data.document_total !== null) {
    pdf.fillColor(grey).text('Document Total', M, y);
    pdf.fillColor(navy).font('Helvetica-Bold').text(rupees(data.document_total), M + 140, y, { width: usable - 140, align: 'right' });
    pdf.font('Helvetica');
    y += 16;
  }
  if (data.balance !== undefined && data.balance !== null) {
    pdf.fillColor(grey).text('Balance Outstanding', M, y);
    pdf.fillColor(data.balance > 0 ? '#B42318' : '#0F7A5A').font('Helvetica-Bold')
      .text(rupees(data.balance), M + 140, y, { width: usable - 140, align: 'right' });
    y += 16;
  }
  y += 6;
  pdf.moveTo(M, y).lineTo(W - M, y).strokeColor('#D8E0EC').lineWidth(0.6).stroke();
  y += 10;
  if (data.notes) pdf.font('Helvetica-Oblique').fontSize(7).fillColor(grey).text(`Notes: ${data.notes}`, M, y, { width: usable });
  y = H - M - 55;
  pdf.font('Helvetica').fontSize(6.5).fillColor(grey).text('This is a computer generated payment receipt.', M, H - M - 10, { width: usable, align: 'center' });
  pdf.moveTo(W - M - 130, y).lineTo(W - M, y).strokeColor('#D8E0EC').stroke();
  pdf.font('Helvetica-Bold').fontSize(7.5).fillColor(navy).text(`For ${company.name}`, W - M - 130, y + 5, { width: 130, align: 'center' });
  pdf.font('Helvetica').fontSize(6.5).fillColor(grey).text('Authorised Signatory', W - M - 130, y + 16, { width: 130, align: 'center' });
  pdf.end();
}
