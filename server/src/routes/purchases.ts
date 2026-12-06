import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db';
import { authRequired, requirePerm } from '../auth';
import { ApiError, ah, intParam, parse } from '../lib/http';
import { createPurchase, getPurchaseById, purchaseList, updatePurchase, cancelPurchase } from '../services/purchases';
import { streamDocumentPdf, PdfDoc } from '../pdf/invoice';

const router = Router();
router.use(authRequired);

const itemSchema = z.object({
  product_id: z.number().int().positive().nullable().optional(),
  product_name: z.string().optional(),
  product_code: z.string().optional().nullable(),
  hsn_code: z.string().optional().nullable(),
  quantity: z.number().positive(),
  unit: z.string().optional(),
  rate: z.number().int().nonnegative(),
  discount_type: z.enum(['percent', 'amount']).optional(),
  discount_value: z.number().nonnegative().optional(),
  gst_rate: z.number().min(0).max(50).optional(),
});
const paymentSchema = z.object({
  amount: z.number().int().positive(),
  mode: z.string().optional(),
  reference: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  payment_date: z.string().optional(),
});
const purchaseSchema = z.object({
  supplier_id: z.number().int().positive(),
  supplier_bill_no: z.string().optional().nullable(),
  purchase_date: z.string().optional(),
  due_date: z.string().optional(),
  payment_terms: z.string().optional().nullable(),
  is_gst: z.boolean().optional(),
  reverse_charge: z.boolean().optional(),
  notes: z.string().optional().nullable(),
  items: z.array(itemSchema).min(1),
  overall_discount: z.number().int().nonnegative().optional(),
  additional_charges: z.number().int().nonnegative().optional(),
  charges_gst_rate: z.number().min(0).max(50).optional(),
  payments: z.array(paymentSchema).optional(),
});

function buildPurchasePdf(p: any): PdfDoc {
  return {
    title: 'Purchase Invoice',
    number: p.purchase_no,
    date: p.purchase_date,
    due_date: p.due_date,
    party_label: 'Supplier',
    party_name: p.supplier_name,
    party_gstin: p.supplier_gstin,
    party_address: p.supplier_company || '',
    party_state: '',
    place_of_supply: '',
    reference: p.supplier_bill_no,
    items: p.items.map((i: any) => ({
      product_name: i.product_name, product_code: i.product_code, hsn_code: i.hsn_code, quantity: i.quantity, unit: i.unit,
      rate: i.rate, discount_amount: i.discount_amount, taxable_amount: i.taxable_amount, gst_rate: i.gst_rate, gst_amount: i.gst_amount, total: i.total,
    })),
    subtotal: p.subtotal, discount_total: p.discount_total, additional_charges: p.additional_charges,
    taxable_amount: p.taxable_amount, cgst: p.cgst, sgst: p.sgst, igst: p.igst, round_off: p.round_off, grand_total: p.grand_total,
    amount_paid: p.amount_paid, balance: p.balance, payment_status: p.payment_status, payment_terms: p.payment_terms,
    notes: p.notes, terms: 'This is a purchase record. Supplier bill reference is shown above.', amount_in_words: p.amount_in_words,
    is_gst: !!p.is_gst, reverse_charge: !!p.reverse_charge, tax_type: p.igst > 0 ? 'IGST' : 'CGST + SGST',
  };
}

router.get('/', requirePerm('purchases.view', 'reports.view'), ah((req, res) => res.json(purchaseList(req.query))));

router.get('/:id', requirePerm('purchases.view', 'payments.view'), ah((req, res) => {
  const purchase = getPurchaseById(intParam(req));
  if (!purchase) throw new ApiError(404, 'Purchase not found');
  res.json({ purchase });
}));

router.get('/:id/pdf', requirePerm('purchases.view'), ah((req, res) => {
  const purchase = getPurchaseById(intParam(req));
  if (!purchase) throw new ApiError(404, 'Purchase not found');
  const company = getDb().prepare('SELECT * FROM company WHERE id = 1').get();
  const size = (['a4', 'a5', 'thermal'].includes(String(req.query.size)) ? req.query.size : 'a4') as 'a4' | 'a5' | 'thermal';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${purchase.purchase_no.replace(/[^A-Za-z0-9-_]/g, '-')}.pdf"`);
  streamDocumentPdf(buildPurchasePdf(purchase), company, size, res);
}));

router.post('/', requirePerm('purchases.write'), ah((req, res) => {
  const payload = parse(purchaseSchema, req.body);
  res.status(201).json({ purchase: createPurchase(payload as any, req.user!) });
}));

router.put('/:id', requirePerm('purchases.write'), ah((req, res) => {
  const payload = parse(purchaseSchema, req.body);
  res.json({ purchase: updatePurchase(intParam(req), payload as any, req.user!) });
}));

router.post('/:id/cancel', requirePerm('purchases.cancel', 'purchases.write'), ah((req, res) => {
  res.json({ purchase: cancelPurchase(intParam(req), String(req.body?.reason || ''), req.user!) });
}));

export default router;
