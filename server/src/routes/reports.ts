import { Router } from 'express';
import ExcelJS from 'exceljs';
import { getDb } from '../db';
import { authRequired, requirePerm } from '../auth';
import { ah } from '../lib/http';
import { buildReport } from '../services/reports';
import { streamReportPdf, formatValue } from '../pdf/report';
import { todayISO } from '../lib/dates';

const router = Router();
router.use(authRequired);

const TYPES = ['sales', 'purchases', 'inventory', 'movements', 'adjustments', 'expenses', 'financial', 'profit', 'gst-sales', 'gst-purchase', 'gst-hsn', 'receivables', 'payables', 'returns', 'manufacturing'];

router.get('/:type', requirePerm('reports.view', 'gst.view'), ah((req, res) => {
  if (!TYPES.includes(req.params.type)) {
    return res.status(404).json({ error: 'Unknown report type' });
  }
  res.json({ report: buildReport(req.params.type, req.query) });
}));

router.get('/:type/export', requirePerm('reports.view', 'gst.view'), ah(async (req, res) => {
  const type = req.params.type;
  if (!TYPES.includes(type)) return res.status(404).json({ error: 'Unknown report type' });
  const report = buildReport(type, req.query);
  const company = getDb().prepare('SELECT * FROM company WHERE id = 1').get() as any;
  const format = String(req.query.format || 'xlsx');
  const stamp = todayISO();
  const safeName = `${type}-report-${stamp}`;

  if (format === 'pdf') {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${safeName}.pdf"`);
    return streamReportPdf(report as any, company, res);
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = company.name;
  const ws = wb.addWorksheet(report.title.slice(0, 30));
  const colCount = report.columns.length;
  ws.mergeCells(1, 1, 1, colCount);
  const titleCell = ws.getCell(1, 1);
  titleCell.value = company.name;
  titleCell.font = { bold: true, size: 15, color: { argb: 'FF0B1B34' } };
  ws.mergeCells(2, 1, 2, colCount);
  ws.getCell(2, 1).value = report.title;
  ws.getCell(2, 1).font = { bold: true, size: 12 };
  ws.mergeCells(3, 1, 3, colCount);
  ws.getCell(3, 1).value = report.meta.join('  |  ');
  ws.getCell(3, 1).font = { size: 9, color: { argb: 'FF5B6B82' } };

  let headerRow = 5;
  if (report.summary?.length) {
    ws.getRow(4).values = report.summary.map((s) => `${s.label}: ${formatValue(s.value, s.format)}`);
    ws.getRow(4).font = { bold: true, size: 9 };
    headerRow = 6;
  }
  ws.columns = report.columns.map((c) => ({ width: Math.max(10, Math.min(42, c.width + 2)) }));
  const hr = ws.getRow(headerRow);
  report.columns.forEach((c, i) => {
    const cell = hr.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 9 };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1B34' } };
    cell.alignment = { horizontal: c.align || 'left', vertical: 'middle', wrapText: true };
  });
  hr.height = 22;

  report.rows.forEach((row, idx) => {
    const excelRow = ws.addRow(report.columns.map((c) => {
      const v = row[c.key];
      if (c.format === 'currency' || c.format === 'number' || c.format === 'percent') return Number(v || 0);
      return v === null || v === undefined ? '' : v;
    }));
    report.columns.forEach((c, i) => {
      const cell = excelRow.getCell(i + 1);
      cell.font = { size: 9 };
      cell.alignment = { horizontal: c.align || 'left', vertical: 'middle' };
      if (c.format === 'currency') cell.numFmt = '#,##0.00';
      if (c.format === 'number') cell.numFmt = '#,##0.###';
      if (c.format === 'percent') cell.numFmt = '0.00"%"';
      if (idx % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF7F9FD' } };
    });
  });

  if (report.totals) {
    const trow = ws.addRow(report.columns.map((c) => {
      if (c.key === 'period' || c.key === 'code' || c.key === 'name') return c.key === 'period' ? 'TOTAL' : '';
      const v = report.totals![c.key];
      return typeof v === 'number' ? v : '';
    }));
    trow.font = { bold: true, size: 9 };
    report.columns.forEach((c, i) => {
      const cell = trow.getCell(i + 1);
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF1FB' } };
      if (c.format === 'currency') cell.numFmt = '#,##0.00';
      if (c.format === 'number') cell.numFmt = '#,##0.###';
      if (c.format === 'percent') cell.numFmt = '0.00"%"';
    });
  }

  if (report.notes) {
    ws.addRow([]);
    const note = ws.addRow([report.notes]);
    note.font = { italic: true, size: 8, color: { argb: 'FF5B6B82' } };
  }
  ws.views = [{ state: 'frozen', ySplit: headerRow }];
  ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow + report.rows.length, column: colCount } };

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}.xlsx"`);
  await wb.xlsx.write(res);
  res.end();
}));

export default router;
