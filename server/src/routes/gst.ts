import { Router } from 'express';
import { getDb } from '../db';
import { authRequired, requirePerm } from '../auth';
import { ah } from '../lib/http';
import { getRange } from '../services/reports';

const router = Router();
router.use(authRequired);

router.get('/summary', requirePerm('gst.view', 'reports.view'), ah((req, res) => {
  const db = getDb();
  const range = getRange(req.query);
  const args: any[] = [];
  const dateSql = `${range.from ? 'AND invoice_date >= ?' : ''} ${range.to ? 'AND invoice_date <= ?' : ''}`;
  if (range.from) args.push(range.from);
  if (range.to) args.push(range.to);
  const output = db.prepare(`SELECT COUNT(*) as invoices, COALESCE(SUM(taxable_amount),0) as taxable, COALESCE(SUM(cgst),0) as cgst,
      COALESCE(SUM(sgst),0) as sgst, COALESCE(SUM(igst),0) as igst, COALESCE(SUM(cgst+sgst+igst),0) as tax, COALESCE(SUM(grand_total),0) as total
    FROM invoices WHERE status='finalized' AND is_gst=1 ${dateSql}`).get(...args) as any;
  const pargs: any[] = [];
  const pDateSql = `${range.from ? 'AND purchase_date >= ?' : ''} ${range.to ? 'AND purchase_date <= ?' : ''}`;
  if (range.from) pargs.push(range.from);
  if (range.to) pargs.push(range.to);
  const input = db.prepare(`SELECT COUNT(*) as invoices, COALESCE(SUM(taxable_amount),0) as taxable, COALESCE(SUM(cgst),0) as cgst,
      COALESCE(SUM(sgst),0) as sgst, COALESCE(SUM(igst),0) as igst, COALESCE(SUM(cgst+sgst+igst),0) as tax, COALESCE(SUM(grand_total),0) as total
    FROM purchases WHERE status='finalized' AND is_gst=1 ${pDateSql}`).get(...pargs) as any;
  const rateWise = db.prepare(`SELECT ii.gst_rate as rate, SUM(ii.taxable_amount) as taxable, SUM(ii.cgst) as cgst, SUM(ii.sgst) as sgst,
      SUM(ii.igst) as igst, SUM(ii.gst_amount) as tax
    FROM invoice_items ii JOIN invoices i ON i.id = ii.invoice_id WHERE i.status='finalized' AND i.is_gst=1 ${dateSql.replace(/invoice_date/g, 'i.invoice_date')}
    GROUP BY ii.gst_rate ORDER BY ii.gst_rate`).all(...args);
  const purchaseRates = db.prepare(`SELECT pi.gst_rate as rate, SUM(pi.taxable_amount) as taxable, SUM(pi.cgst) as cgst, SUM(pi.sgst) as sgst,
      SUM(pi.igst) as igst, SUM(pi.gst_amount) as tax
    FROM purchase_items pi JOIN purchases p ON p.id = pi.purchase_id WHERE p.status='finalized' AND p.is_gst=1 ${pDateSql.replace(/purchase_date/g, 'p.purchase_date')}
    GROUP BY pi.gst_rate ORDER BY pi.gst_rate`).all(...pargs);
  const returns = db.prepare(`SELECT CASE WHEN kind='sales_return' THEN 'credit' ELSE 'debit' END as kind, COUNT(*) as count,
      COALESCE(SUM(taxable_amount),0) as taxable, COALESCE(SUM(cgst+sgst+igst),0) as tax, COALESCE(SUM(total),0) as total
    FROM returns WHERE 1=1 ${range.from ? 'AND return_date >= ?' : ''} ${range.to ? 'AND return_date <= ?' : ''} GROUP BY kind`)
    .all(...(range.from || range.to ? [range.from, range.to].filter((v): v is string => !!v) : []));
  const nilRated = db.prepare(`SELECT COUNT(*) as count FROM invoices WHERE status='finalized' AND is_gst=0 ${dateSql}`).get(...args) as any;
  res.json({
    range,
    output, input, net_liability: output.tax - input.tax,
    rate_wise: rateWise, purchase_rates: purchaseRates, returns,
    bill_of_supply: nilRated.count,
    gstin: (db.prepare("SELECT gstin, state_code, state FROM company WHERE id=1").get() as any),
  });
}));

router.get('/recent', requirePerm('gst.view', 'reports.view'), ah((_req, res) => {
  const db = getDb();
  const invoices = db.prepare(`SELECT id, invoice_no, invoice_date, customer_name, customer_gstin, place_of_supply, taxable_amount, cgst, sgst, igst, grand_total, is_gst
    FROM invoices WHERE status='finalized' ORDER BY invoice_date DESC, id DESC LIMIT 20`).all();
  res.json({ invoices });
}));

export default router;
