import { lazy, ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from './context/AuthContext';
import { AppShell } from './components/AppShell';
import { PageLoader, Button, EmptyState } from './components/ui';
import Login from './pages/Login';
import NotFound from './pages/NotFound';

// Route-level code splitting keeps the initial login/dashboard payload small.
const Dashboard = lazy(() => import('./pages/Dashboard'));
const NewBilling = lazy(() => import('./pages/NewBilling'));
const Invoices = lazy(() => import('./pages/Invoices'));
const InvoiceView = lazy(() => import('./pages/InvoiceView'));
const Sales = lazy(() => import('./pages/Sales'));
const Products = lazy(() => import('./pages/Products'));
const Inventory = lazy(() => import('./pages/Inventory'));
const Customers = lazy(() => import('./pages/Customers'));
const CustomerDetail = lazy(() => import('./pages/CustomerDetail'));
const Suppliers = lazy(() => import('./pages/Suppliers'));
const SupplierDetail = lazy(() => import('./pages/SupplierDetail'));
const Purchases = lazy(() => import('./pages/Purchases'));
const PurchaseForm = lazy(() => import('./pages/PurchaseForm'));
const PurchaseView = lazy(() => import('./pages/PurchaseView'));
const Payments = lazy(() => import('./pages/Payments'));
const Expenses = lazy(() => import('./pages/Expenses'));
const Returns = lazy(() => import('./pages/Returns'));
const Reports = lazy(() => import('./pages/Reports'));
const GST = lazy(() => import('./pages/GST'));
const Manufacturing = lazy(() => import('./pages/Manufacturing'));
const Settings = lazy(() => import('./pages/Settings'));
const Users = lazy(() => import('./pages/Users'));
const Audit = lazy(() => import('./pages/Audit'));
const Backups = lazy(() => import('./pages/Backups'));

function ProtectedLayout() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="grid min-h-screen place-items-center bg-canvas"><PageLoader /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <AppShell />;
}

function Guard({ perms, children }: { perms: string[]; children: ReactNode }) {
  const { hasPerm } = useAuth();
  if (!hasPerm(...perms)) {
    return (
      <div className="py-16">
        <EmptyState
          icon={<ShieldAlert size={24} />}
          title="You don't have access to this area"
          message="Your role does not include permission for this page. Contact an administrator if you believe this is a mistake."
          action={<Button variant="secondary" onClick={() => window.history.back()}>Go back</Button>}
        />
      </div>
    );
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<ProtectedLayout />}>
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<Guard perms={['dashboard.view']}><Dashboard /></Guard>} />
        <Route path="/billing/new" element={<Guard perms={['invoices.write']}><NewBilling /></Guard>} />
        <Route path="/invoices" element={<Guard perms={['invoices.view']}><Invoices /></Guard>} />
        <Route path="/invoices/:id" element={<Guard perms={['invoices.view']}><InvoiceView /></Guard>} />
        <Route path="/sales" element={<Guard perms={['invoices.view', 'reports.view']}><Sales /></Guard>} />
        <Route path="/products" element={<Guard perms={['products.view']}><Products /></Guard>} />
        <Route path="/inventory" element={<Guard perms={['inventory.view']}><Inventory /></Guard>} />
        <Route path="/customers" element={<Guard perms={['customers.view']}><Customers /></Guard>} />
        <Route path="/customers/:id" element={<Guard perms={['customers.view']}><CustomerDetail /></Guard>} />
        <Route path="/suppliers" element={<Guard perms={['suppliers.view']}><Suppliers /></Guard>} />
        <Route path="/suppliers/:id" element={<Guard perms={['suppliers.view']}><SupplierDetail /></Guard>} />
        <Route path="/purchases" element={<Guard perms={['purchases.view']}><Purchases /></Guard>} />
        <Route path="/purchases/new" element={<Guard perms={['purchases.write']}><PurchaseForm /></Guard>} />
        <Route path="/purchases/:id/edit" element={<Guard perms={['purchases.write']}><PurchaseForm /></Guard>} />
        <Route path="/purchases/:id" element={<Guard perms={['purchases.view']}><PurchaseView /></Guard>} />
        <Route path="/payments" element={<Guard perms={['payments.view']}><Payments /></Guard>} />
        <Route path="/expenses" element={<Guard perms={['expenses.view']}><Expenses /></Guard>} />
        <Route path="/returns" element={<Guard perms={['invoices.view', 'purchases.view']}><Returns /></Guard>} />
        <Route path="/reports" element={<Guard perms={['reports.view']}><Reports /></Guard>} />
        <Route path="/gst" element={<Guard perms={['gst.view', 'reports.view']}><GST /></Guard>} />
        <Route path="/manufacturing" element={<Guard perms={['manufacturing.view']}><Manufacturing /></Guard>} />
        <Route path="/settings" element={<Guard perms={['settings.view']}><Settings /></Guard>} />
        <Route path="/users" element={<Guard perms={['users.manage']}><Users /></Guard>} />
        <Route path="/audit" element={<Guard perms={['audit.view']}><Audit /></Guard>} />
        <Route path="/backups" element={<Guard perms={['backup.manage']}><Backups /></Guard>} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
