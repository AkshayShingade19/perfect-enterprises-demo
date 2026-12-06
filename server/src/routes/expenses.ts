import { Router } from 'express';
import ExcelJS from 'exceljs';
import { getDb } from '../db';
import { authRequired, requirePerm } from '../auth';
import { ApiError, ah, intParam } from '../lib/http';
import { createExpense, updateExpense, voidExpense, expenseList, EXPENSE_CATEGORIES } from '../services/expenses';

const router = Router();
router.use(authRequired);

router.get('/', requirePerm('expenses.view'), ah((req, res) => {
  res.json({ ...expenseList(req.query), categories: EXPENSE_CATEGORIES });
}));

router.get('/export', requirePerm('expenses.view'), ah(async (req, res) => {
  const result = expenseList({ ...req.query, page: 1, limit: 100000 });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Expenses');
  ws.columns = [
    { header: 'Expense No', key: 'no', width: 16 }, { header: 'Date', key: 'date', width: 13 },
    { header: 'Category', key: 'category', width: 24 }, { header: 'Vendor', key: 'vendor', width: 24 },
    { header: 'Amount', key: 'amount', width: 14 }, { header: 'Mode', key: 'mode', width: 12 },
    { header: 'Reference', key: 'reference', width: 20 }, { header: 'Description', key: 'description', width: 40 },
    { header: 'Status', key: 'status', width: 10 },
  ];
  for (const e of result.rows as any[]) {
    ws.addRow({ no: e.expense_no, date: e.expense_date, category: e.category, vendor: e.vendor, amount: e.amount / 100, mode: e.payment_mode, reference: e.reference, description: e.description, status: e.status });
  }
  ws.getRow(1).font = { bold: true };
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="expenses.xlsx"');
  await wb.xlsx.write(res);
  res.end();
}));

router.post('/', requirePerm('expenses.write'), ah((req, res) => {
  res.status(201).json({ expense: createExpense(req.body, req.user!) });
}));

router.patch('/:id', requirePerm('expenses.write'), ah((req, res) => {
  res.json({ expense: updateExpense(intParam(req), req.body, req.user!) });
}));

router.post('/:id/void', requirePerm('expenses.write'), ah((req, res) => {
  res.json(voidExpense(intParam(req), String(req.body?.reason || ''), req.user!));
}));

router.delete('/:id', requirePerm('expenses.write'), ah((_req, _res) => {
  throw new ApiError(405, 'Expenses cannot be deleted. Void the expense with a reason so the audit trail remains intact.');
}));

export default router;
