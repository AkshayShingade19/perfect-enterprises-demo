import { CalendarDays } from 'lucide-react';
import { Input, Select } from './ui';

export interface RangeValue { preset: string; from?: string; to?: string }
export const DEFAULT_RANGE: RangeValue = { preset: 'this_month' };

const PRESETS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: 'this_fy', label: 'This financial year' },
  { value: 'last_fy', label: 'Last financial year' },
  { value: 'all', label: 'All time' },
  { value: 'custom', label: 'Custom range' },
];

export function rangeQuery(range: RangeValue): Record<string, any> {
  return { preset: range.preset, from: range.from, to: range.to };
}

export function DateRangeSelect({ value, onChange, className }: { value: RangeValue; onChange: (v: RangeValue) => void; className?: string }) {
  return (
    <div className={className}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <CalendarDays className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" size={15} />
          <Select value={value.preset} onChange={(e) => onChange({ ...value, preset: e.target.value })} className="h-9 w-auto min-w-[170px] py-1.5 pl-9 text-[13px]">
            {PRESETS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </Select>
        </div>
        {value.preset === 'custom' && (
          <div className="flex items-center gap-1.5">
            <Input type="date" value={value.from || ''} onChange={(e) => onChange({ ...value, from: e.target.value })} className="h-9 w-[145px] py-1.5 text-[13px]" />
            <span className="text-xs text-ink-400">to</span>
            <Input type="date" value={value.to || ''} onChange={(e) => onChange({ ...value, to: e.target.value })} className="h-9 w-[145px] py-1.5 text-[13px]" />
          </div>
        )}
      </div>
    </div>
  );
}
