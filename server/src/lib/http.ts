import { NextFunction, Request, Response } from 'express';
import { ZodSchema } from 'zod';

export class ApiError extends Error {
  status: number;
  details?: unknown;
  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function ah(fn: (req: Request, res: Response, next: NextFunction) => unknown) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function parse<T>(schema: ZodSchema<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
    throw new ApiError(400, `Validation failed - ${issues}`, result.error.issues);
  }
  return result.data;
}

export function intParam(req: Request, name = 'id'): number {
  const v = Number(req.params[name] ?? req.query[name]);
  if (!Number.isInteger(v) || v <= 0) throw new ApiError(400, 'Invalid id');
  return v;
}

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ApiError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }
  if (err?.code === 'SQLITE_CONSTRAINT_UNIQUE') {
    return res.status(409).json({ error: 'A record with this unique value already exists.' });
  }
  if (err?.code?.startsWith?.('SQLITE')) {
    return res.status(500).json({ error: 'Database error: ' + err.message });
  }
  console.error('[api]', err);
  res.status(500).json({ error: err?.message || 'Internal server error' });
}
