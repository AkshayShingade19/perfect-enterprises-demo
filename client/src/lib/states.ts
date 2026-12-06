/** Indian state codes — mirrors server/src/lib/states.ts (GST place-of-supply codes). */
export const STATES: Array<{ code: string; name: string }> = [
  { code: '01', name: 'Jammu & Kashmir' }, { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' }, { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' }, { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' }, { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' }, { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' }, { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' }, { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' }, { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' }, { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' }, { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' }, { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' }, { code: '24', name: 'Gujarat' },
  { code: '27', name: 'Maharashtra' }, { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' }, { code: '31', name: 'Lakshadweep' },
  { code: '32', name: 'Kerala' }, { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' }, { code: '35', name: 'Andaman & Nicobar Islands' },
  { code: '36', name: 'Telangana' }, { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' }, { code: '97', name: 'Other Territory' },
];

export function stateName(code?: string | null): string {
  if (!code) return '';
  return STATES.find((s) => s.code === String(code))?.name || '';
}

export function stateCodeByName(name?: string | null): string {
  if (!name) return '';
  return STATES.find((s) => s.name.toLowerCase() === String(name).toLowerCase())?.code || '';
}

export const GST_RATES = [0, 0.25, 3, 5, 12, 18, 28];
export const UNITS = ['PCS', 'NOS', 'KG', 'GM', 'LTR', 'ML', 'MTR', 'BOX', 'SET', 'PAIR', 'ROLL', 'BAG'];
export const PAYMENT_MODES = ['cash', 'upi', 'bank', 'cheque', 'card', 'credit', 'other'] as const;
