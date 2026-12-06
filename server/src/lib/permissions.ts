export type Role = 'admin' | 'owner' | 'accountant' | 'billing_operator' | 'inventory_manager';

export const PERMISSIONS = [
  'dashboard.view',
  'invoices.view', 'invoices.write', 'invoices.cancel', 'invoices.amend',
  'purchases.view', 'purchases.write', 'purchases.cancel',
  'products.view', 'products.write',
  'inventory.view', 'inventory.write',
  'customers.view', 'customers.write',
  'suppliers.view', 'suppliers.write',
  'payments.view', 'payments.write',
  'expenses.view', 'expenses.write',
  'reports.view', 'gst.view',
  'manufacturing.view', 'manufacturing.write',
  'settings.view', 'settings.write',
  'users.manage', 'audit.view', 'backup.manage',
] as const;

export type Permission = typeof PERMISSIONS[number];

const ALL: Permission[] = [...PERMISSIONS];

const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  admin: ALL,
  owner: ALL,
  accountant: [
    'dashboard.view', 'invoices.view', 'invoices.write', 'invoices.cancel', 'invoices.amend',
    'purchases.view', 'purchases.write', 'purchases.cancel',
    'products.view', 'inventory.view', 'customers.view', 'customers.write', 'suppliers.view', 'suppliers.write',
    'payments.view', 'payments.write', 'expenses.view', 'expenses.write', 'reports.view', 'gst.view',
    'manufacturing.view', 'settings.view', 'audit.view',
  ],
  billing_operator: [
    'dashboard.view', 'invoices.view', 'invoices.write', 'products.view', 'inventory.view',
    'customers.view', 'customers.write', 'payments.view', 'payments.write',
  ],
  inventory_manager: [
    'dashboard.view', 'products.view', 'products.write', 'inventory.view', 'inventory.write',
    'suppliers.view', 'suppliers.write', 'purchases.view', 'purchases.write',
    'manufacturing.view', 'manufacturing.write', 'reports.view',
  ],
};

export function permissionsForRole(role: Role): Permission[] {
  return ROLE_PERMISSIONS[role] || [];
}

export function hasPermission(role: Role, permission: Permission): boolean {
  return permissionsForRole(role).includes(permission);
}

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'Administrator',
  owner: 'Owner',
  accountant: 'Accountant',
  billing_operator: 'Billing Operator',
  inventory_manager: 'Inventory Manager',
};
