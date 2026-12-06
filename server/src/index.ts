import express, { NextFunction, Request, Response } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { CLIENT_ORIGIN, PORT, UPLOAD_DIR } from './config';
import { closeDb, getDb, initDb } from './db';
import { ApiError, errorHandler } from './lib/http';
import { autoBackupIfDue } from './lib/backups';

import authRoutes from './routes/auth';
import userRoutes from './routes/users';
import categoryRoutes from './routes/categories';
import productRoutes from './routes/products';
import customerRoutes from './routes/customers';
import supplierRoutes from './routes/suppliers';
import invoiceRoutes from './routes/invoices';
import purchaseRoutes from './routes/purchases';
import paymentRoutes from './routes/payments';
import expenseRoutes from './routes/expenses';
import returnRoutes from './routes/returns';
import inventoryRoutes from './routes/inventory';
import manufacturingRoutes from './routes/manufacturing';
import reportRoutes from './routes/reports';
import gstRoutes from './routes/gst';
import dashboardRoutes from './routes/dashboard';
import searchRoutes from './routes/search';
import notificationRoutes from './routes/notifications';
import settingsRoutes from './routes/settings';
import uploadRoutes from './routes/uploads';
import backupRoutes from './routes/backups';

const CLIENT_DIST = path.resolve(__dirname, '../../client/dist');

export function createApp() {
  initDb();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(cors({ origin: CLIENT_ORIGIN, credentials: true }));
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));
  app.use(cookieParser());

  app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d', fallthrough: true }));

  app.get('/api/health', (_req, res) => {
    let dbOk = true;
    try { getDb().prepare('SELECT 1').get(); } catch { dbOk = false; }
    res.json({
      ok: dbOk,
      service: 'Perfect Enterprises ERP',
      version: '1.0.0',
      database: dbOk ? 'connected' : 'unavailable',
      time: new Date().toISOString(),
      uptime: Math.round(process.uptime()),
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/categories', categoryRoutes);
  app.use('/api/products', productRoutes);
  app.use('/api/customers', customerRoutes);
  app.use('/api/suppliers', supplierRoutes);
  app.use('/api/invoices', invoiceRoutes);
  app.use('/api/purchases', purchaseRoutes);
  app.use('/api/payments', paymentRoutes);
  app.use('/api/expenses', expenseRoutes);
  app.use('/api/returns', returnRoutes);
  app.use('/api/inventory', inventoryRoutes);
  app.use('/api/manufacturing', manufacturingRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/gst', gstRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/search', searchRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/uploads', uploadRoutes);
  app.use('/api/backups', backupRoutes);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  if (fs.existsSync(CLIENT_DIST)) {
    app.use(express.static(CLIENT_DIST, { index: false, maxAge: '1h' }));
    app.get('*', (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
      const indexFile = path.join(CLIENT_DIST, 'index.html');
      if (!fs.existsSync(indexFile)) return next();
      res.sendFile(indexFile);
    });
  } else {
    app.get('/', (_req, res) => {
      res.json({
        service: 'Perfect Enterprises ERP API',
        status: 'running',
        message: 'Frontend build not found. Run "npm run build" or use the Vite dev server on port 5173.',
        health: '/api/health',
      });
    });
  }

  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  app.use(errorHandler);
  return app;
}

let backupTimer: NodeJS.Timeout | null = null;

export function startServer() {
  const app = createApp();
  const server = app.listen(PORT, () => {
    console.log('');
    console.log('  PERFECT ENTERPRISES — Business Management Suite');
    console.log(`  API ready on http://localhost:${PORT}`);
    console.log(`  Health: http://localhost:${PORT}/api/health`);
    if (!fs.existsSync(CLIENT_DIST)) console.log('  Frontend: Vite dev server expected on http://localhost:5173');
    console.log('');
  });

  autoBackupIfDue();
  if (!backupTimer) {
    backupTimer = setInterval(() => autoBackupIfDue(), 6 * 60 * 60 * 1000);
    backupTimer.unref?.();
  }

  const shutdown = (signal: string) => {
    console.log(`\n[server] ${signal} received, shutting down...`);
    if (backupTimer) clearInterval(backupTimer);
    server.close(() => {
      closeDb();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  return { app, server };
}

if (require.main === module) {
  startServer();
}

export { ApiError };
