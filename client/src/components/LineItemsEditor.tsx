import { Plus, Trash2 } from 'lucide-react';
import { Product } from '../lib/types';
import { DraftLine, lineFromProduct, newLine, toPreviewLines } from '../lib/draft';
import { PreviewResult } from '../lib/calc';
import { fromPaise, inr, toPaise } from '../lib/format';
import { Button, Input, Select, cn } from './ui';
import { SearchSelect, SelectOption } from './SearchSelect';

function NumberInput({ value, onChange, step = '1', className, min = 0, placeholder, disabled }: {
  value: number; onChange: (n: number) => void; step?: string; className?: string; min?: number; placeholder?: string; disabled?: boolean;
}) {
  return (
    <Input
      type="number"
      inputMode="decimal"
      min={min}
      step={step}
      value={Number.isFinite(value) ? value : 0}
      onFocus={(e) => e.target.select()}
      onChange={(e) => onChange(Number(e.target.value))}
      className={cn('h-9 py-1.5 text-right text-[13px] num', className)}
      placeholder={placeholder}
      disabled={disabled}
    />
  );
}

export function LineItemsEditor({
  products,
  lines,
  onChange,
  preview,
  rateField = 'selling_price',
  disabled,
  showDiscount = true,
}: {
  products: Product[];
  lines: DraftLine[];
  onChange: (lines: DraftLine[]) => void;
  preview?: PreviewResult;
  rateField?: 'selling_price' | 'purchase_price' | 'wholesale_price';
  disabled?: boolean;
  showDiscount?: boolean;
}) {
  const options: SelectOption[] = products.map((p) => ({
    value: p.id,
    label: p.name,
    sublabel: p.code,
    meta: `${inr(p[rateField], { decimals: false })} · ${p.unit}${
      rateField === 'selling_price' ? ` · stock ${p.current_stock}` : ''
    }`,
    disabled: p.status === 'archived',
  }));

  const filteredCount = toPreviewLines(lines).length;
  const totalsByKey = new Map<string, PreviewResult['lines'][number]>();
  if (preview && preview.lines.length === filteredCount) {
    let idx = 0;
    for (const l of lines) {
      if (l.product_id || l.product_name.trim()) {
        totalsByKey.set(l.key, preview.lines[idx]);
        idx += 1;
      }
    }
  }

  const update = (key: string, patch: Partial<DraftLine>) => {
    onChange(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  };

  const pickProduct = (key: string, productId: number | string | null) => {
    const line = lines.find((l) => l.key === key);
    if (!line) return;
    if (productId === null) {
      update(key, { product_id: null, product_name: '', product_code: '', hsn_code: '', rate: 0 });
      return;
    }
    const p = products.find((x) => String(x.id) === String(productId));
    if (!p) return;
    const fresh = lineFromProduct(p, rateField);
    update(key, {
      product_id: p.id,
      product_name: p.name,
      product_code: p.code,
      hsn_code: p.hsn_code,
      unit: p.unit || 'PCS',
      rate: fresh.rate,
      gst_rate: fresh.gst_rate,
    });
  };

  const remove = (key: string) => {
    const next = lines.filter((l) => l.key !== key);
    onChange(next.length ? next : [newLine()]);
  };

  return (
    <div>
      <div className="overflow-x-auto rounded-xl border border-ink-100">
        <table className="w-full min-w-[860px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-ink-100 bg-ink-50/70">
              <th className="th w-8 text-center">#</th>
              <th className="th min-w-[220px]">Item</th>
              <th className="th w-16 text-right">HSN</th>
              <th className="th w-24 text-right">Qty</th>
              <th className="th w-14">Unit</th>
              <th className="th w-28 text-right">Rate</th>
              {showDiscount && <th className="th w-32 text-right">Discount</th>}
              <th className="th w-20 text-right">GST%</th>
              <th className="th w-28 text-right">Amount</th>
              <th className="th w-10" />
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => {
              const total = totalsByKey.get(line.key);
              return (
                <tr key={line.key} className="border-b border-ink-50 align-top last:border-0">
                  <td className="td text-center text-xs text-ink-400">{index + 1}</td>
                  <td className="td">
                    <SearchSelect
                      value={line.product_id}
                      onChange={(v) => pickProduct(line.key, v)}
                      options={options}
                      placeholder="Choose product / service…"
                      searchPlaceholder="Search name, code…"
                      buttonClassName="h-9 text-[13px]"
                      clearable
                      disabled={disabled}
                    />
                    {!line.product_id && (
                      <Input
                        value={line.product_name}
                        onChange={(e) => update(line.key, { product_name: e.target.value })}
                        placeholder="Or type a custom item name"
                        className="mt-1.5 h-8 py-1 text-xs"
                        disabled={disabled}
                      />
                    )}
                  </td>
                  <td className="td">
                    <Input
                      value={line.hsn_code || ''}
                      onChange={(e) => update(line.key, { hsn_code: e.target.value })}
                      className="h-9 py-1.5 text-right text-[13px]"
                      disabled={disabled || !!line.product_id}
                    />
                  </td>
                  <td className="td">
                    <NumberInput value={line.quantity} step="0.001" onChange={(n) => update(line.key, { quantity: n })} disabled={disabled} />
                  </td>
                  <td className="td">
                    <Input
                      value={line.unit}
                      onChange={(e) => update(line.key, { unit: e.target.value })}
                      className="h-9 py-1.5 text-[13px]"
                      disabled={disabled}
                    />
                  </td>
                  <td className="td">
                    <Input
                      type="number"
                      step="0.01"
                      min={0}
                      value={fromPaise(line.rate)}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => update(line.key, { rate: toPaise(e.target.value) })}
                      className="h-9 py-1.5 text-right text-[13px] num"
                      disabled={disabled}
                    />
                  </td>
                  {showDiscount && (
                    <td className="td">
                      <div className="flex items-center gap-1">
                        <Input
                          type="number"
                          step="0.01"
                          min={0}
                          value={line.discount_type === 'percent' ? line.discount_value : fromPaise(line.discount_value)}
                          onFocus={(e) => e.target.select()}
                          onChange={(e) => update(line.key, {
                            discount_value: line.discount_type === 'percent' ? Number(e.target.value) : toPaise(e.target.value),
                          })}
                          className="h-9 min-w-0 flex-1 py-1.5 text-right text-[13px] num"
                          disabled={disabled}
                        />
                        <Select
                          value={line.discount_type}
                          onChange={(e) => update(line.key, { discount_type: e.target.value as 'percent' | 'amount', discount_value: 0 })}
                          className="h-9 w-12 shrink-0 py-0 text-center text-[11px]"
                          disabled={disabled}
                        >
                          <option value="percent">%</option>
                          <option value="amount">₹</option>
                        </Select>
                      </div>
                    </td>
                  )}
                  <td className="td">
                    <Input
                      type="number"
                      step="0.01"
                      min={0}
                      max={50}
                      value={line.gst_rate}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => update(line.key, { gst_rate: Number(e.target.value) })}
                      className="h-9 py-1.5 text-right text-[13px] num"
                      disabled={disabled}
                    />
                  </td>
                  <td className="td text-right">
                    <span className="text-[13px] font-semibold text-ink-800 num">{inr(total?.total ?? 0)}</span>
                    {total && total.gst_amount > 0 && <span className="block text-[10px] text-ink-400 num">incl. {inr(total.gst_amount)} tax</span>}
                  </td>
                  <td className="td text-right">
                    <button
                      type="button"
                      onClick={() => remove(line.key)}
                      className="rounded-lg p-1.5 text-ink-300 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                      disabled={disabled}
                      aria-label="Remove line"
                    >
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!disabled && (
        <div className="mt-2 flex items-center justify-between">
          <Button type="button" size="sm" variant="secondary" onClick={() => onChange([...lines, newLine()])}>
            <Plus size={14} /> Add line
          </Button>
          <span className="text-[11px] text-ink-400">{lines.length} line{lines.length === 1 ? '' : 's'}</span>
        </div>
      )}
    </div>
  );
}
