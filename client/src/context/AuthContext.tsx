import { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import { api, ApiError } from '../lib/api';
import { Company, SessionUser } from '../lib/types';

interface AuthValue {
  user: SessionUser | null;
  company: Company | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  refreshCompany: () => Promise<void>;
  hasPerm: (...perms: string[]) => boolean;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [company, setCompany] = useState<Company | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await api.get<{ user: SessionUser; company: Company }>('/auth/me', undefined, { silentAuth: true });
      setUser(data.user);
      setCompany(data.company);
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 401) console.warn(e);
      setUser(null);
      setCompany(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    const onExpired = () => { setUser(null); setCompany(null); };
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const data = await api.post<{ user: SessionUser; company: Company }>('/auth/login', { email, password });
    setUser(data.user);
    setCompany(data.company);
    setLoading(false);
  }, []);

  const logout = useCallback(async () => {
    try { await api.post('/auth/logout'); } catch { /* ignore */ }
    setUser(null);
    setCompany(null);
  }, []);

  const refreshCompany = useCallback(async () => {
    try {
      const data = await api.get<{ company: Company }>('/settings');
      setCompany(data.company);
    } catch { /* ignore */ }
  }, []);

  const hasPerm = useCallback((...perms: string[]) => {
    if (!user) return false;
    return perms.some((p) => user.permissions.includes(p));
  }, [user]);

  const value = useMemo(() => ({ user, company, loading, login, logout, refresh, refreshCompany, hasPerm }), [user, company, loading, login, logout, refresh, refreshCompany, hasPerm]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
