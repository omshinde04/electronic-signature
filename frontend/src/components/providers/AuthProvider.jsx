'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/apiClient';

const AuthContext = createContext(null);

/**
 * Manages cookie-backed user session state with transparent refresh-token retry.
 */
export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);

  const loadSession = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/me');
      setSession(res.data);
      return res.data;
    } catch (err) {
      if (err.status === 401) {
        try {
          const refreshed = await apiFetch('/api/auth/refresh', { method: 'POST' });
          setSession(refreshed.data);
          return refreshed.data;
        } catch {
          setSession(null);
          return null;
        }
      }
      setSession(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  const logout = useCallback(async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setSession(null);
  }, []);

  const switchOrg = useCallback(async (organizationId) => {
    const res = await apiFetch('/api/auth/switch-org', {
      method: 'POST',
      body: { organizationId },
    });
    setSession(res.data);
    return res.data;
  }, []);

  return (
    <AuthContext.Provider value={{ session, setSession, loading, reload: loadSession, logout, switchOrg }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
