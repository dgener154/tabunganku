import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User as FirebaseUser } from 'firebase/auth';
import { auth, googleProvider } from '../firebase';
import { api, setCurrentUserCache, type BootstrapStatusResponse } from '../services/api';
import { formatFriendlyFirebaseError } from '../services/firestoreErrors';
import type { PengaturanMap, SafeUser } from '../types';

interface AuthContextValue {
  user: SafeUser | null;
  firebaseUser: FirebaseUser | null;
  needsParentClaim: boolean;
  settings: PengaturanMap | null;
  bootstrapStatus: BootstrapStatusResponse | null;
  serverError: string | null;
  loading: boolean;
  retryConnection: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  claimParentByNis: (nis: string, namaSiswa: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSettings: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SafeUser | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [needsParentClaim, setNeedsParentClaim] = useState(false);
  const [settings, setSettings] = useState<PengaturanMap | null>(null);
  const [bootstrapStatus, setBootstrapStatus] = useState<BootstrapStatusResponse | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Prevents onAuthStateChanged from racing with an active NIS claim flow
  const claimInFlightRef = useRef(false);

  const loadBranding = useCallback(async () => {
    try {
      const status = await api.getBootstrapStatus();
      setBootstrapStatus(status);
    } catch {
      setBootstrapStatus({
        needsSetup: false,
        schoolName: 'MI Muslimat NU',
        schoolAddress: '',
        academicYear: '2026/2027',
        schoolLogo: '',
      });
    }
  }, []);

  const syncFirebaseUser = useCallback(async (fbUser: FirebaseUser | null) => {
    setFirebaseUser(fbUser);
    if (!fbUser) {
      setCurrentUserCache(null);
      setUser(null);
      setSettings(null);
      setNeedsParentClaim(false);
      setLoading(false);
      return;
    }

    if (claimInFlightRef.current) {
      return;
    }

    setServerError(null);
    try {
      const resolved = await api.resolveSignedInProfile(fbUser);
      setUser(resolved.user);
      setSettings(resolved.settings);
      setNeedsParentClaim(resolved.needsParentClaim);
      if (resolved.settings) {
        setBootstrapStatus((prev) => ({
          needsSetup: false,
          schoolName: resolved.settings?.NAMA_SEKOLAH || prev?.schoolName || 'MI Muslimat NU',
          schoolAddress: resolved.settings?.ALAMAT_SEKOLAH || prev?.schoolAddress || '',
          academicYear: resolved.settings?.TAHUN_PELAJARAN || prev?.academicYear || '2026/2027',
          schoolLogo: resolved.settings?.LOGO_SEKOLAH || '',
        }));
      }
    } catch (err) {
      setCurrentUserCache(null);
      setUser(null);
      setSettings(null);
      setNeedsParentClaim(false);
      setServerError(formatFriendlyFirebaseError(err, 'Gagal memuat profil akun SITAB Anda.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBranding();
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      void syncFirebaseUser(fbUser);
    });
    return () => unsub();
  }, [loadBranding, syncFirebaseUser]);

  const retryConnection = useCallback(async () => {
    setLoading(true);
    setServerError(null);
    await loadBranding();
    await syncFirebaseUser(auth.currentUser);
  }, [loadBranding, syncFirebaseUser]);

  const refreshSettings = useCallback(async () => {
    try {
      const res = await api.getSettings();
      setSettings(res.settings);
      setBootstrapStatus((prev) => ({
        needsSetup: false,
        schoolName: res.settings.NAMA_SEKOLAH || prev?.schoolName || 'MI Muslimat NU',
        schoolAddress: res.settings.ALAMAT_SEKOLAH || prev?.schoolAddress || '',
        academicYear: res.settings.TAHUN_PELAJARAN || prev?.academicYear || '2026/2027',
        schoolLogo: res.settings.LOGO_SEKOLAH || '',
      }));
    } catch {
      // Ignore if not signed in
    }
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setServerError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await syncFirebaseUser(cred.user);
    } catch (err) {
      throw new Error(formatFriendlyFirebaseError(err, 'Gagal masuk dengan akun Google.'));
    }
  }, [syncFirebaseUser]);

  const claimParentByNis = useCallback(async (nis: string, namaSiswa: string) => {
    setServerError(null);
    claimInFlightRef.current = true;
    try {
      let fbUser = auth.currentUser;
      if (!fbUser) {
        const cred = await signInWithPopup(auth, googleProvider);
        fbUser = cred.user;
        setFirebaseUser(fbUser);
      }
      const res = await api.claimParentStudentByNis(fbUser, nis, namaSiswa);
      setUser(res.user);
      setSettings(res.settings);
      setNeedsParentClaim(false);
      setBootstrapStatus((prev) => ({
        needsSetup: false,
        schoolName: res.settings.NAMA_SEKOLAH || prev?.schoolName || 'MI Muslimat NU',
        schoolAddress: res.settings.ALAMAT_SEKOLAH || prev?.schoolAddress || '',
        academicYear: res.settings.TAHUN_PELAJARAN || prev?.academicYear || '2026/2027',
        schoolLogo: res.settings.LOGO_SEKOLAH || '',
      }));
    } catch (err) {
      throw new Error(
        formatFriendlyFirebaseError(err, 'NIS atau Nama Lengkap Siswa tidak cocok dengan data sekolah.')
      );
    } finally {
      claimInFlightRef.current = false;
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await signOut(auth);
    } finally {
      setCurrentUserCache(null);
      setFirebaseUser(null);
      setUser(null);
      setSettings(null);
      setNeedsParentClaim(false);
      setServerError(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        firebaseUser,
        needsParentClaim,
        settings,
        bootstrapStatus,
        serverError,
        loading,
        retryConnection,
        signInWithGoogle,
        claimParentByNis,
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
