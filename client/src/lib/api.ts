export class ApiError extends Error {
  status: number;
  details?: any;
  constructor(status: number, message: string, details?: any) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

interface RequestOptions {
  query?: Record<string, any>;
  body?: any;
  form?: FormData;
  signal?: AbortSignal;
  silentAuth?: boolean;
}

export function qs(query?: Record<string, any>): string {
  if (!query) return '';
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '' || value === 'all') continue;
    params.set(key, String(value));
  }
  const out = params.toString();
  return out ? `?${out}` : '';
}

async function request<T>(method: Method, path: string, opts: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  let body: BodyInit | undefined;
  if (opts.form) body = opts.form;
  else if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`/api${path}${qs(opts.query)}`, {
    method,
    headers,
    body,
    credentials: 'include',
    signal: opts.signal,
  });
  const contentType = res.headers.get('content-type') || '';
  const payload = contentType.includes('application/json') ? await res.json().catch(() => null) : await res.text();
  if (!res.ok) {
    if (res.status === 401 && !opts.silentAuth && !path.startsWith('/auth/login')) {
      window.dispatchEvent(new CustomEvent('auth:expired'));
    }
    const message = (payload && typeof payload === 'object' && (payload.error || payload.message)) || (typeof payload === 'string' && payload) || `Request failed (${res.status})`;
    throw new ApiError(res.status, message, (payload as any)?.details);
  }
  return payload as T;
}

export const api = {
  get: <T = any>(path: string, query?: Record<string, any>, opts?: Omit<RequestOptions, 'query'>) => request<T>('GET', path, { ...opts, query }),
  post: <T = any>(path: string, body?: any) => request<T>('POST', path, { body }),
  patch: <T = any>(path: string, body?: any) => request<T>('PATCH', path, { body }),
  put: <T = any>(path: string, body?: any) => request<T>('PUT', path, { body }),
  del: <T = any>(path: string) => request<T>('DELETE', path),
  upload: <T = any>(path: string, form: FormData) => request<T>('POST', path, { form }),
};

function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star) return decodeURIComponent(star[1]);
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain ? plain[1] : fallback;
}

/** Download a file through fetch so the httpOnly session cookie is sent. */
export async function download(path: string, fallbackName = 'download', query?: Record<string, any>) {
  const res = await fetch(`/api${path}${qs(query)}`, { credentials: 'include' });
  if (!res.ok) {
    let message = `Download failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch { /* ignore */ }
    throw new ApiError(res.status, message);
  }
  const blob = await res.blob();
  const name = filenameFromDisposition(res.headers.get('content-disposition'), fallbackName);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function openPdf(path: string, query?: Record<string, any>) {
  window.open(`/api${path}${qs(query)}`, '_blank', 'noopener,noreferrer');
}

export function getErrorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return 'Something went wrong';
}
