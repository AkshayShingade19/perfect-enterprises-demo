import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db';
import { authRequired, requirePerm } from '../auth';
import { ApiError, ah, intParam, parse } from '../lib/http';
import { createReturn, getReturnById, returnList } from '../services/returns';
import { streamDocumentPdf, PdfDoc } from '../pdf/invoice';

const router = Router();
router.use(authRequired);

const schema = z.object({
  kind: z.enum(['sales_return', 'purchase_return']),
  invoice_id: z.number().int().positive().optional(),
  purchase_id: z.number().int().positive().optional(),
  return_date: z.string().optional(),
  reason: z.string().optional(),
  restock: z.boolean().optional(),
  items: z.array(z.object({ item_id: z.number().int().positive(), quantity: z.number().positive() })).min(1),
});

router.get('/', requirePerm('invoices.view', 'purchases.view'), ah((req, res) => res.json(returnList(req.query))));

router.get('/:id', requirePerm('invoices.view', 'purchases.view'), ah((req, res) => {
  const ret = getReturnById(intParam(req));
  if (!ret) throw new ApiError(404, 'Return not found');
  res.json({ return: ret });
}));

router.get('/:id/pdf', requirePerm('invoices.view', 'purchases.view'), ah((req, res) => {
  const ret = getReturnById(intParam(req));
  if (!ret) throw new ApiError(404, 'Return not found');
  const db = getDb();
  const company = db.prepare('SELECT * FROM company WHERE id = 1').get() as any;
  const isSales = ret.kind === 'sales_return';
  let party: any = null;
  if (isSales) party = db.prepare('SELECT * FROM invoices WHERE id = ?').get(ret.invoice_id);
  else party = db.prepare('SELECT * FROM purchases WHERE id = ?').get(ret.purchase_id);
  const doc: PdfDoc = {
    title: isSales ? 'Credit Note' : 'Debit Note',
    number: ret.return_no,
    date: ret.return_date,
    due_date: null,
    party_label: isSales ? 'Customer' : 'Supplier',
    party_name: ret.party_name,
    party_gstin: isSales ? party?.customer_gstin : party?.supplier_gstin,
    party_address: isSales ? party?.billing_address : '',
    party_state: isSales ? party?.state : '',
    place_of_supply: isSales ? party?.place_of_supply : '',
    reference: isSales ? ret.invoice_no : ret.purchase_no,
    items: ret.items.map((i: any) => ({
      product_name: i.product_name, product_code: i.product_code, hsn_code: i.hsn_code, quantity: i.quantity, unit: i.unit,
      rate: i.rate, discount_amount: 0, taxable_amount: i.taxable_amount, gst_rate: i.gst_rate, gst_amount: i.gst_amount, total: i.total,
    })),
    subtotal: ret.subtotal, discount_total: 0, additional_charges: 0, taxable_amount: ret.taxable_amount,
    cgst: ret.cgst, sgst: ret.sgst, igst: ret.igst, round_off: ret.total - (ret.taxable_amount + ret.cgst + ret.sgst + ret.igst),
    grand_total: ret.total, amount_in_words: ret.amount_in_words, is_gst: true, reverse_charge: false,
    payment_terms: null, notes: ret.reason, terms: `Original document: ${isSales ? ret.invoice_no : ret.purchase_no}`,
    tax_type: ret.igst > 0 ? 'IGST' : 'CGST + SGST',
  };
  void company;
  const size = (['a4', 'a5', 'thermal'].includes(String(req.query.size)) ? req.query.size : 'a4') as 'a4' | 'a5' | 'thermal';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${ret.return_no}.pdf"`);
  streamDocumentPdf(doc, company, size, res);
}));

router.post('/', requirePerm('invoices.write', 'purchases.write'), ah((req, res) => {
  const payload = parse(schema, req.body);
  res.status(201).json({ return: createReturn(payload as any, req.user!) });
}));

export default router;
