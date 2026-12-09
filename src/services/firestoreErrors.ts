import { auth } from '../firebase';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatFriendlyFirebaseError(error: unknown, fallback = 'Terjadi kesalahan saat memproses data.'): string {
  const raw = error instanceof Error ? error.message : String(error || '');
  if (!raw) return fallback;

  // Check if wrapped FirestoreErrorInfo JSON
  let inner = raw;
  if (raw.startsWith('{') && raw.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(raw) as Partial<FirestoreErrorInfo>;
      if (parsed.error) inner = parsed.error;
    } catch {
      // ignore
    }
  }

  if (inner.includes('Quota exceeded') || inner.includes('resource-exhausted')) {
    return 'Kuota harian database cloud tercapai. Kuota akan diperbarui otomatis besok.';
  }
  if (inner.includes('auth/unauthorized-domain')) {
    return 'Domain website ini belum didaftarkan di Firebase Console (Authentication → Settings → Authorized domains). Tambahkan domain Vercel Anda di Firebase Console lalu coba lagi.';
  }
  if (inner.includes('auth/popup-closed-by-user')) {
    return 'Jendela login Google ditutup sebelum selesai. Silakan klik tombol masuk kembali.';
  }
  if (inner.includes('auth/popup-blocked')) {
    return 'Popup login Google diblokir oleh browser. Izinkan popup untuk situs ini lalu coba lagi.';
  }
  if (inner.includes('Missing or insufficient permissions') || inner.includes('permission-denied')) {
    return 'Akses ditolak oleh aturan keamanan database. Pastikan akun Anda sudah terdaftar aktif dengan peran yang sesuai.';
  }
  if (inner.includes('client is offline') || inner.includes('unavailable')) {
    return 'Koneksi internet atau layanan cloud sedang tidak tersedia. Periksa koneksi Anda lalu coba lagi.';
  }
  return inner || fallback;
}
