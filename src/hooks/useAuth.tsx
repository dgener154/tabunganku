import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, onApiUnauthorized, setApiToken, type BootstrapStatusResponse } from '../services/api';
import type { PengaturanMap, SafeUser } from '../types';

interface AuthContextValue {
  user: SafeUser | null;
  settings: PengaturanMap | null;
  bootstrapStatus: BootstrapStatusResponse | null;
  serverError: string | null;
  loading: boolean;
  retryConnection: () => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  parentLogin: (nis: string, namaSiswa: string) => Promise<void>;
  bootstrapAdmin: (payload: {
    username: string;
    namaLengkap: string;
    email?: string;
    password: string;
  }) => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSettings: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [settings, setSettings] = useState<PengaturanMap | null>(null);
  const [bootstrapStatus, setBootstrapStatus] = useState<BootstrapStatusResponse | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadBootstrap = useCallback(async () => {
    setLoading(true);
    setServerError(null);
    try {
      const status = await api.getBootstrapStatus();
      setBootstrapStatus(status);
    } catch (err) {
      setServerError(
        err instanceof Error
          ? err.message
          : 'Tidak dapat terhubung ke server SITAB. Silakan muat ulang halaman.'
      );
      setBootstrapStatus({
        needsSetup: false,
        schoolName: 'MI Muslimat NU',
        schoolAddress: '',
        academicYear: '2026/2027',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    onApiUnauthorized(() => {
      setApiToken(null);
      setUser(null);
    });
    void loadBootstrap();
  }, [loadBootstrap]);

  const refreshSettings = useCallback(async () => {
    try {
      const res = await api.getSettings();
      setSettings(res.settings);
      setBootstrapStatus((prev) =>
        prev
          ? {
              ...prev,
              schoolName: res.settings.NAMA_SEKOLAH || prev.schoolName,
              schoolAddress: res.settings.ALAMAT_SEKOLAH || prev.schoolAddress,
              academicYear: res.settings.TAHUN_PELAJARAN || prev.academicYear,
              schoolLogo: res.settings.LOGO_SEKOLAH || '',
            }
          : prev
      );
    } catch {
      // Ignore if not signed in
    }
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const res = await api.login(username, password);
    if (!res?.token || !res?.user) {
      throw new Error('Respons server tidak valid saat login. Silakan coba lagi.');
    }
    setApiToken(res.token);
    setUser(res.user);
    if (!res.user.MUST_CHANGE_PASSWORD) {
      const me = await api.me();
      setSettings(me.settings);
    }
  }, []);

  const parentLogin = useCallback(async (nis: string, namaSiswa: string) => {
    const res = await api.parentLogin(nis, namaSiswa);
    if (!res?.token || !res?.user) {
      throw new Error('Respons server tidak valid saat masuk sebagai wali murid. Silakan coba lagi.');
    }
    setApiToken(res.token);
    setUser(res.user);
    const me = await api.me();
    setSettings(me.settings);
  }, []);

  const bootstrapAdmin = useCallback(
    async (payload: { username: string; namaLengkap: string; email?: string; password: string }) => {
      const res = await api.bootstrapAdmin(payload);
      if (!res?.token || !res?.user) {
        throw new Error('Respons server tidak valid saat aktivasi admin. Silakan coba lagi.');
      }
      setApiToken(res.token);
      setUser(res.user);
      setBootstrapStatus((prev) => (prev ? { ...prev, needsSetup: false } : prev));
      const me = await api.me();
      setSettings(me.settings);
    },
    []
  );

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const res = await api.changePassword(currentPassword, newPassword);
    setUser(res.user);
    const me = await api.me();
    setSettings(me.settings);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Session already expired
    } finally {
      setApiToken(null);
      setUser(null);
      setSettings(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        settings,
        bootstrapStatus,
        serverError,
        loading,
        retryConnection: loadBootstrap,
        login,
        parentLogin,
        bootstrapAdmin,
        changePassword,
        logout,
        refreshSettings,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth harus digunakan di dalam AuthProvider.');
  return ctx;
}
