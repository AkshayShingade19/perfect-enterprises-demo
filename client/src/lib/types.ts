export type Role = 'admin' | 'owner' | 'accountant' | 'billing_operator' | 'inventory_manager';

export interface SessionUser {
  id: number;
  name: string;
  email: string;
  role: Role;
  active?: number;
  permissions: string[];
}

export interface Company {
  id: number;
  name: string;
  legal_name?: string;
  logo_path?: string;
  signature_path?: string;
  gstin?: string;
  pan?: string;
  address1?: string;
  address2?: string;
  city?: string;
  state?: string;
  state_code?: string;
  pincode?: string;
  phone?: string;
  alt_phone?: string;
  email?: string;
  website?: string;
  bank_name?: string;
  bank_account_name?: string;
  bank_account_number?: string;
  bank_ifsc?: string;
  bank_branch?: string;
  invoice_prefix?: string;
  purchase_prefix?: string;
  invoice_format?: string;
  purchase_format?: string;
  receipt_format?: string;
  payment_format?: string;
  credit_note_format?: string;
  debit_note_format?: string;
  expense_format?: string;
  production_format?: string;
  default_gst_rate?: number;
  currency?: string;
  fy_start_month?: number;
  print_size?: string;
  invoice_terms?: string;
  invoice_notes?: string;
  manufacturing_enabled?: number;
  negative_stock_allowed?: number;
  low_stock_alerts?: number;
  due_days?: number;
  alert_prefs?: string;
  next_numbers?: { invoice: string; purchase: string };
  [key: string]: any;
}

export interface Paginated<T> {
  rows: T[];
  total: number;
  page: number;
  limit: number;
  pages: number;
  summary?: any;
}

export interface Product {
  id: number;
  name: string;
  code: string;
  barcode?: string;
  category_id?: number | null;
  category_name?: string;
  subcategory?: string;
  description?: string;
  hsn_code?: string;
  gst_rate: number;
  unit: string;
  purchase_price: number;
  selling_price: number;
  wholesale_price: number;
  min_stock: number;
  opening_stock: number;
  current_stock: number;
  avg_cost: number;
  storage_location?: string;
  status: 'active' | 'inactive' | 'archived';
  image_path?: string;
  is_manufactured: number;
  stock_value?: number;
  stock_status?: 'in' | 'low' | 'out';
  created_at: string;
  movements?: any[];
  sales?: any[];
  purchases?: any[];
}

export interface Customer {
  id: number;
  name: string;
  company_name?: string;
  mobile?: string;
  email?: string;
  gstin?: string;
  billing_address?: string;
  shipping_address?: string;
  city?: string;
  state?: string;
  state_code?: string;
  pincode?: string;
  customer_type: string;
  opening_balance: number;
  credit_limit: number;
  payment_terms_days: number;
  status: string;
  notes?: string;
  outstanding?: number;
  invoice_count?: number;
  total_sales?: number;
  total_paid?: number;
  total_received?: number;
  last_invoice_date?: string;
  created_at: string;
}

export interface Supplier {
  id: number;
  name: string;
  company_name?: string;
  mobile?: string;
  email?: string;
  gstin?: string;
  billing_address?: string;
  city?: string;
  state?: string;
  state_code?: string;
  pincode?: string;
  supplier_type: string;
  opening_balance: number;
  payment_terms_days: number;
  status: string;
  notes?: string;
  outstanding?: number;
  purchase_count?: number;
  total_purchases?: number;
  total_paid?: number;
  total_payments?: number;
  last_purchase_date?: string;
  created_at: string;
}

export interface Invoice {
  id: number;
  invoice_no: string;
  invoice_date: string;
  due_date?: string;
  customer_id: number;
  customer_name: string;
  customer_gstin?: string;
  customer_mobile?: string;
  customer_company?: string;
  customer_email?: string;
  billing_address?: string;
  shipping_address?: string;
  state?: string;
  state_code?: string;
  place_of_supply?: string;
  place_of_supply_code?: string;
  is_gst: number;
  reverse_charge: number;
  payment_terms?: string;
  subtotal: number;
  discount_total: number;
  overall_discount: number;
  additional_charges: number;
  charges_gst_rate: number;
  taxable_amount: number;
  cgst: number;
  sgst: number;
  igst: number;
  round_off: number;
  grand_total: number;
  amount_paid: number;
  credited_amount: number;
  balance?: number;
  payment_status: string;
  status: string;
  notes?: string;
  terms?: string;
  print_count: number;
  last_printed_at?: string;
  created_at: string;
  created_by_name?: string;
  items: InvoiceItem[];
  payments: Payment[];
  returns: any[];
  amount_in_words?: string;
  tax_type?: string;
}

export interface InvoiceItem {
  id?: number;
  product_id?: number | null;
  product_name: string;
  product_code?: string;
  hsn_code?: string;
  quantity: number;
  unit: string;
  rate: number;
  discount_type: 'percent' | 'amount';
  discount_value: number;
  discount_amount?: number;
  taxable_amount?: number;
  gst_rate: number;
  gst_amount?: number;
  cgst?: number;
  sgst?: number;
  igst?: number;
  total?: number;
  returned_quantity?: number;
  sort_order?: number;
}

export interface Purchase {
  id: number;
  purchase_no: string;
  supplier_bill_no?: string;
  supplier_id: number;
  supplier_name: string;
  supplier_gstin?: string;
  supplier_mobile?: string;
  supplier_company?: string;
  supplier_email?: string;
  purchase_date: string;
  due_date?: string;
  payment_terms?: string;
  is_gst: number;
  reverse_charge: number;
  subtotal: number;
  discount_total: number;
  overall_discount: number;
  additional_charges: number;
  charges_gst_rate: number;
  taxable_amount: number;
  cgst: number;
  sgst: number;
  igst: number;
  round_off: number;
  grand_total: number;
  amount_paid: number;
  debited_amount: number;
  balance?: number;
  payment_status: string;
  status: string;
  notes?: string;
  created_at: string;
  created_by_name?: string;
  items: InvoiceItem[];
  payments: Payment[];
  returns: any[];
  amount_in_words?: string;
  tax_type?: string;
}

export interface Payment {
  id: number;
  receipt_no: string;
  party_type: 'customer' | 'supplier';
  party_id: number;
  party_name: string;
  invoice_id?: number | null;
  purchase_id?: number | null;
  invoice_no?: string;
  purchase_no?: string;
  payment_date: string;
  amount: number;
  mode: string;
  reference?: string;
  notes?: string;
  kind: string;
  created_by_name?: string;
  created_at: string;
  voided_at?: string;
  void_reason?: string;
  balance?: number;
  invoice_total?: number;
  purchase_total?: number;
  document_total?: number;
  amount_in_words?: string;
}

export interface Expense {
  id: number;
  expense_no: string;
  expense_date: string;
  category: string;
  amount: number;
  payment_mode: string;
  reference?: string;
  vendor?: string;
  description?: string;
  receipt_path?: string;
  status: 'active' | 'void';
  void_reason?: string;
  created_by_name?: string;
  created_at: string;
}

export interface ReturnDoc {
  id: number;
  return_no: string;
  kind: 'sales_return' | 'purchase_return';
  invoice_id?: number;
  purchase_id?: number;
  invoice_no?: string;
  purchase_no?: string;
  party_id?: number;
  party_name: string;
  return_date: string;
  reason?: string;
  subtotal: number;
  taxable_amount: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
  restock: number;
  created_at: string;
  created_by_name?: string;
  amount_in_words?: string;
  items?: any[];
}
