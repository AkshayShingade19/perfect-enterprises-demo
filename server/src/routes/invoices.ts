import { Router } from 'express';
import { z } from 'zod';
import { getDb } from '../db';
import { authRequired, requirePerm } from '../auth';
import { ApiError, ah, intParam, parse } from '../lib/http';
import { createInvoice, getInvoiceById, invoiceList, updateInvoiceMeta, cancelInvoice, amendInvoice, logPrint, invoiceForDuplicate } from '../services/invoices';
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

const invoiceSchema = z.object({
  invoice_date: z.string().optional(),
  due_date: z.string().optional(),
  customer_id: z.number().int().positive(),
  is_gst: z.boolean().optional(),
  reverse_charge: z.boolean().optional(),
  place_of_supply_code: z.string().optional(),
  payment_terms: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  terms: z.string().optional().nullable(),
  items: z.array(itemSchema).min(1),
  overall_discount: z.number().int().nonnegative().optional(),
  additional_charges: z.number().int().nonnegative().optional(),
  charges_gst_rate: z.number().min(0).max(50).optional(),
  payments: z.array(paymentSchema).optional(),
});

export function buildInvoicePdf(invoice: any, company: any): PdfDoc {
  return {
    title: invoice.is_gst ? 'Tax Invoice' : 'Bill of Supply',
    number: invoice.invoice_no,
    date: invoice.invoice_date,
    due_date: invoice.due_date,
    party_label: 'Customer',
    party_name: invoice.customer_name,
    party_gstin: invoice.customer_gstin,
    party_address: invoice.billing_address,
    party_state: invoice.state,
    place_of_supply: invoice.place_of_supply,
    items: invoice.items.map((i: any) => ({
      product_name: i.product_name, product_code: i.product_code, hsn_code: i.hsn_code, quantity: i.quantity, unit: i.unit,
      rate: i.rate, discount_amount: i.discount_amount, taxable_amount: i.taxable_amount, gst_rate: i.gst_rate, gst_amount: i.gst_amount, total: i.total,
    })),
    subtotal: invoice.subtotal, discount_total: invoice.discount_total, additional_charges: invoice.additional_charges,
    taxable_amount: invoice.taxable_amount, cgst: invoice.cgst, sgst: invoice.sgst, igst: invoice.igst,
    round_off: invoice.round_off, grand_total: invoice.grand_total, amount_paid: invoice.amount_paid, balance: invoice.balance,
    payment_status: invoice.payment_status, payment_terms: invoice.payment_terms, notes: invoice.notes, terms: invoice.terms,
    amount_in_words: invoice.amount_in_words, is_gst: !!invoice.is_gst, reverse_charge: !!invoice.reverse_charge,
    tax_type: invoice.igst > 0 ? 'IGST' : 'CGST + SGST',
    reference: null,
    company,
  } as any;
}

router.get('/', requirePerm('invoices.view', 'reports.view'), ah((req, res) => {
  res.json(invoiceList(req.query));
}));

router.get('/:id', requirePerm('invoices.view', 'payments.view'), ah((req, res) => {
  const invoice = getInvoiceById(intParam(req));
  if (!invoice) throw new ApiError(404, 'Invoice not found');
  res.json({ invoice });
}));

router.get('/:id/duplicate', requirePerm('invoices.write'), ah((req, res) => {
  res.json({ draft: invoiceForDuplicate(intParam(req)) });
}));

router.get('/:id/pdf', requirePerm('invoices.view'), ah((req, res) => {
  const invoice = getInvoiceById(intParam(req));
  if (!invoice) throw new ApiError(404, 'Invoice not found');
  const company = getDb().prepare('SELECT * FROM company WHERE id = 1').get();
  const size = (['a4', 'a5', 'thermal'].includes(String(req.query.size)) ? req.query.size : 'a4') as 'a4' | 'a5' | 'thermal';
  const filename = `${invoice.invoice_no.replace(/[^A-Za-z0-9-_]/g, '-')}-${size}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="${filename}"`);
  streamDocumentPdf(buildInvoicePdf(invoice, company), company, size, res);
}));

router.post('/', requirePerm('invoices.write'), ah((req, res) => {
  const payload = parse(invoiceSchema, req.body);
  const invoice = createInvoice(payload as any, req.user!);
  res.status(201).json({ invoice });
}));

router.patch('/:id', requirePerm('invoices.write'), ah((req, res) => {
  const invoice = updateInvoiceMeta(intParam(req), req.body, req.user!);
  res.json({ invoice });
}));

router.post('/:id/cancel', requirePerm('invoices.cancel'), ah((req, res) => {
  const reason = String(req.body?.reason || '');
  const invoice = cancelInvoice(intParam(req), reason, req.user!);
  res.json({ invoice });
}));

router.post('/:id/amend', requirePerm('invoices.amend'), ah((req, res) => {
  const id = intParam(req);
  const payload = parse(invoiceSchema, req.body);
  const result = amendInvoice(id, payload as any, req.user!);
  res.json(result);
}));

router.post('/:id/print-log', requirePerm('invoices.view'), ah((req, res) => {
  res.json(logPrint(intParam(req), req.user!, String(req.body?.size || 'a4')));
}));

class InvoicePdfError extends Error {}
void InvoicePdfError;

export default router;
