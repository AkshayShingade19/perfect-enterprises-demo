import { ReactNode } from 'react';
import { PreviewResult } from '../lib/calc';
import { inr } from '../lib/format';
import { Card, cn } from './ui';

export function DocTotals({
  preview,
  isGst = true,
  reverseCharge,
  intraState,
  title = 'Bill summary',
  extra,
  footer,
}: {
  preview: PreviewResult;
  isGst?: boolean;
  reverseCharge?: boolean;
  intraState?: boolean;
  title?: string;
  extra?: ReactNode;
  footer?: ReactNode;
}) {
  const taxShown = isGst && !reverseCharge;
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-ink-100 px-4 py-3">
        <h3 className="text-sm font-semibold text-ink-900">{title}</h3>
        <p className="mt-0.5 text-[11px] text-ink-400">
          {taxShown ? (intraState ? 'Intra-state · CGST + SGST' : 'Inter-state · IGST') : isGst ? 'Reverse charge · tax not collected' : 'Bill of supply · no GST'}
        </p>
      </div>
      <div className="space-y-1.5 px-4 py-3 text-[13px]">
        <Row label="Gross amount" value={inr(preview.subtotal)} />
        {preview.discount_total > 0 && <Row label="Discount" value={`− ${inr(preview.discount_total)}`} tone="rose" />}
        <Row label="Taxable value" value={inr(preview.taxable_amount)} />
        {preview.additional_charges > 0 && <Row label="Additional charges" value={inr(preview.additional_charges)} />}
        {taxShown && (
          <>
            {intraState ? (
              <>
                <Row label="CGST" value={inr(preview.cgst)} />
                <Row label="SGST" value={inr(preview.sgst)} />
              </>
            ) : (
              <Row label="IGST" value={inr(preview.igst)} />
            )}
          </>
        )}
        {preview.round_off !== 0 && <Row label="Round off" value={`${preview.round_off > 0 ? '+' : ''}${inr(preview.round_off)}`} />}
        {extra}
      </div>
      <div className="border-t border-ink-100 bg-ink-50/60 px-4 py-3.5">
        <div className="flex items-center justify-between">
          <span className="text-sm font-semibold text-ink-700">Grand total</span>
          <span className="text-xl font-bold tracking-tight text-ink-900 num">{inr(preview.grand_total)}</span>
        </div>
        <p className="mt-1 text-right text-[10px] text-ink-400">GST inclusive</p>
      </div>
      {footer && <div className="px-4 py-3">{footer}</div>}
    </Card>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: 'rose' }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-ink-500">{label}</span>
      <span className={cn('font-semibold num', tone === 'rose' ? 'text-rose-600' : 'text-ink-800')}>{value}</span>
    </div>
  );
}
