import type { User as FirebaseUser } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { auth, BOOTSTRAP_ADMIN_EMAIL, db } from '../firebase';
import type {
  AccountStatus,
  AuditLogRecord,
  BackupRecord,
  DashboardData,
  KelasRecord,
  OrangTuaRecord,
  PengajuanPenarikanRecord,
  PengaturanMap,
  RelasiOrangTuaRecord,
  Role,
  SafeUser,
  SessionType,
  SiswaRecord,
  StudentBalanceSummary,
  TransaksiRecord,
  UserInviteRecord,
} from '../types';
import { ACADEMIC_MONTHS, getTodayJakarta } from '../utils/format';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import {
  postSnapshotToGoogleAppsScript,
  type GasSyncPayload,
  type GasSyncResult,
} from './gasSync';

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface BootstrapStatusResponse {
  needsSetup: boolean;
  schoolName: string;
  schoolAddress: string;
  academicYear: string;
  schoolLogo?: string;
}

export interface ReportsResponse {
  rekapanHarian: Array<{
    tanggal: string;
    kelasId: string;
    namaKelas: string;
    wajib: number;
    reguler: number;
    potongan: number;
    penarikan: number;
    totalSetoran: number;
    jumlahTransaksi: number;
  }>;
  dataUrutTanggal: TransaksiRecord[];
  rekapanBulanan: Array<{
    bulanKey: string;
    bulan: string;
    wajib: number;
    reguler: number;
    potongan: number;
    penarikan: number;
    sesiPagi: number;
    sesiSiang: number;
    neto: number;
    jumlahTransaksi: number;
  }>;
  rekapanSiswaBulanan: Array<{
    siswaId: string;
    namaSiswa: string;
    kelasId: string;
    namaKelas: string;
    perBulan: Record<
      string,
      { wajib: number; reguler: number; potongan: number; penarikan: number; neto: number }
    >;
    totalWajib: number;
    totalReguler: number;
    totalPotongan: number;
    totalPenarikan: number;
    totalPeriode: number;
    saldoAkhir: number;
  }>;
}

export const INITIAL_CLASSES: KelasRecord[] = [
  { KELAS_ID: 'KLS-1A', NAMA_KELAS: 'KELAS 1A', TINGKAT: 1, WALI_KELAS_ID: '', WALI_KELAS_NAMA: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-1B', NAMA_KELAS: 'KELAS 1B', TINGKAT: 1, WALI_KELAS_ID: '', WALI_KELAS_NAMA: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-2A', NAMA_KELAS: 'KELAS 2A', TINGKAT: 2, WALI_KELAS_ID: '', WALI_KELAS_NAMA: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-2B', NAMA_KELAS: 'KELAS 2B', TINGKAT: 2, WALI_KELAS_ID: '', WALI_KELAS_NAMA: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-3', NAMA_KELAS: 'KELAS 3', TINGKAT: 3, WALI_KELAS_ID: '', WALI_KELAS_NAMA: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-4', NAMA_KELAS: 'KELAS 4', TINGKAT: 4, WALI_KELAS_ID: '', WALI_KELAS_NAMA: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-5A', NAMA_KELAS: 'KELAS 5A', TINGKAT: 5, WALI_KELAS_ID: '', WALI_KELAS_NAMA: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-5B', NAMA_KELAS: 'KELAS 5B', TINGKAT: 5, WALI_KELAS_ID: '', WALI_KELAS_NAMA: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-6A', NAMA_KELAS: 'KELAS 6A', TINGKAT: 6, WALI_KELAS_ID: '', WALI_KELAS_NAMA: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-6B', NAMA_KELAS: 'KELAS 6B', TINGKAT: 6, WALI_KELAS_ID: '', WALI_KELAS_NAMA: '', STATUS: 'AKTIF' },
];

export const INITIAL_SETTINGS: PengaturanMap = {
  NAMA_SEKOLAH: 'MI Muslimat NU',
  ALAMAT_SEKOLAH: 'Jl. Pendidikan Islam No. 12, Indonesia',
  KEPALA_SEKOLAH: 'Hj. Siti Aminah, S.Pd.I',
  TAHUN_PELAJARAN: '2026/2027',
  NOMINAL_TABUNGAN_WAJIB: '2000',
  JAM_SESI_PAGI: '07:00 - 10:30 WIB',
  JAM_SESI_SIANG: '10:31 - 14:30 WIB',
  GAS_WEBAPP_URL: '',
  GAS_SYNC_TOKEN: '',
  LAST_GAS_SYNC_AT: '',
  LOGO_SEKOLAH: '',
};

let currentUserCache: SafeUser | null = null;

export function setCurrentUserCache(user: SafeUser | null): void {
  currentUserCache = user;
}

function nowISO(): string {
  return new Date().toISOString();
}

function generateId(prefix: string): string {
  const ts = Date.now().toString(36).toUpperCase();
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const rand = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `${prefix}-${ts}-${rand}`;
}

export function normalizePersonName(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function computeInviteKey(email: string): Promise<string> {
  return sha256Hex(normalizeEmail(email));
}

export async function computeParentClaimKey(nis: string, namaSiswa: string): Promise<string> {
  const cleanNis = String(nis || '').trim().toLowerCase();
  const cleanName = normalizePersonName(namaSiswa);
  return sha256Hex(`${cleanNis}::${cleanName}`);
}

function sanitizeUsernameFromEmail(email: string): string {
  const base = normalizeEmail(email).split('@')[0] || 'pengguna';
  return base.replace(/[^a-z0-9._-]/g, '').slice(0, 60) || 'pengguna';
}

function toSafeUser(raw: DocumentData): SafeUser {
  return {
    USER_ID: String(raw.USER_ID || ''),
    USERNAME: String(raw.USERNAME || ''),
    NAMA_LENGKAP: String(raw.NAMA_LENGKAP || ''),
    ROLE: (raw.ROLE as Role) || 'ORANG_TUA',
    STATUS: (raw.STATUS as AccountStatus) || 'AKTIF',
    EMAIL: String(raw.EMAIL || ''),
    TERAKHIR_LOGIN: raw.TERAKHIR_LOGIN ? String(raw.TERAKHIR_LOGIN) : null,
    CREATED_AT: String(raw.CREATED_AT || ''),
    UPDATED_AT: String(raw.UPDATED_AT || ''),
    MUST_CHANGE_PASSWORD: Boolean(raw.MUST_CHANGE_PASSWORD),
    assignedClassIds: Array.isArray(raw.assignedClassIds) ? raw.assignedClassIds.map(String) : [],
    linkedStudentIds: Array.isArray(raw.linkedStudentIds) ? raw.linkedStudentIds.map(String) : [],
  };
}

function requireSignedInProfile(): SafeUser {
  const fb = auth.currentUser;
  if (!fb || !currentUserCache) {
    throw new ApiError('Sesi login tidak aktif. Silakan masuk kembali dengan akun Google Anda.', 401);
  }
  return currentUserCache;
}

function buildValidSettingsPayload(input: Partial<PengaturanMap>): Record<string, string> {
  const merged = { ...INITIAL_SETTINGS, ...input };
  return {
    NAMA_SEKOLAH: String(merged.NAMA_SEKOLAH || 'MI Muslimat NU').trim().slice(0, 120) || 'MI Muslimat NU',
    ALAMAT_SEKOLAH: String(merged.ALAMAT_SEKOLAH || '').trim().slice(0, 240),
    KEPALA_SEKOLAH: String(merged.KEPALA_SEKOLAH || '').trim().slice(0, 120),
    TAHUN_PELAJARAN: String(merged.TAHUN_PELAJARAN || '2026/2027').trim().slice(0, 32) || '2026/2027',
    NOMINAL_TABUNGAN_WAJIB: String(merged.NOMINAL_TABUNGAN_WAJIB ?? '2000').trim().slice(0, 20) || '2000',
    JAM_SESI_PAGI: String(merged.JAM_SESI_PAGI || '').trim().slice(0, 60),
    JAM_SESI_SIANG: String(merged.JAM_SESI_SIANG || '').trim().slice(0, 60),
    GAS_WEBAPP_URL: String(merged.GAS_WEBAPP_URL || '').trim().slice(0, 500),
    GAS_SYNC_TOKEN: String(merged.GAS_SYNC_TOKEN || '').trim().slice(0, 128),
    LAST_GAS_SYNC_AT: String(merged.LAST_GAS_SYNC_AT || '').trim().slice(0, 64),
    LOGO_SEKOLAH: String(merged.LOGO_SEKOLAH || '').slice(0, 300000),
    updatedAt: nowISO(),
  };
}

function buildPublicBrandingPayload(settings: Record<string, string>): Record<string, string> {
  return {
    NAMA_SEKOLAH: settings.NAMA_SEKOLAH,
    ALAMAT_SEKOLAH: settings.ALAMAT_SEKOLAH,
    TAHUN_PELAJARAN: settings.TAHUN_PELAJARAN,
    LOGO_SEKOLAH: settings.LOGO_SEKOLAH,
    updatedAt: nowISO(),
  };
}

async function writeAuditLog(
  aktivitas: string,
  modul: string,
  referensi: string,
  keterangan: string
): Promise<void> {
  const fb = auth.currentUser;
  if (!fb) return;
  const logId = generateId('LOG');
  const username = currentUserCache?.USERNAME || sanitizeUsernameFromEmail(fb.email || 'user');
  const payload: AuditLogRecord = {
    LOG_ID: logId,
    TIMESTAMP: nowISO(),
    USER_ID: fb.uid,
    USERNAME: username.slice(0, 120),
    AKTIVITAS: aktivitas.slice(0, 80),
    MODUL: modul.slice(0, 60),
    REFERENSI: referensi.slice(0, 128),
    KETERANGAN: keterangan.slice(0, 400),
  };
  try {
    await setDoc(doc(db, 'auditLogs', logId), payload);
  } catch (err) {
    console.warn('Audit log write skipped:', err);
  }
}

async function ensureSchoolSeeded(): Promise<void> {
  const settingsRef = doc(db, 'settings', 'school');
  let settingsSnap;
  try {
    settingsSnap = await getDoc(settingsRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/school');
  }

  if (!settingsSnap.exists()) {
    const payload = buildValidSettingsPayload(INITIAL_SETTINGS);
    try {
      await setDoc(settingsRef, payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'settings/school');
    }
    try {
      await setDoc(doc(db, 'publicBranding', 'school'), buildPublicBrandingPayload(payload));
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'publicBranding/school');
    }
  } else {
    const brandingSnap = await getDoc(doc(db, 'publicBranding', 'school')).catch(() => null);
    if (!brandingSnap || !brandingSnap.exists()) {
      const payload = buildValidSettingsPayload(settingsSnap.data() as Partial<PengaturanMap>);
      await setDoc(doc(db, 'publicBranding', 'school'), buildPublicBrandingPayload(payload)).catch(() => {});
    }
  }

  let existingClassesSnap;
  try {
    existingClassesSnap = await getDocs(query(collection(db, 'classes'), limit(50)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'classes');
  }

  if (existingClassesSnap.empty) {
    const batch = writeBatch(db);
    for (const k of INITIAL_CLASSES) {
      batch.set(doc(db, 'classes', k.KELAS_ID), {
        KELAS_ID: k.KELAS_ID,
        NAMA_KELAS: k.NAMA_KELAS,
        TINGKAT: k.TINGKAT,
        WALI_KELAS_ID: '',
        WALI_KELAS_NAMA: '',
        STATUS: 'AKTIF',
      });
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'classes');
    }
  }
}

function computeBalancesByStudent(transactions: TransaksiRecord[]): Map<string, StudentBalanceSummary> {
  const map = new Map<string, StudentBalanceSummary>();
  for (const t of transactions) {
    if (t.STATUS !== 'AKTIF') continue;
    const prev = map.get(t.SISWA_ID) || {
      totalWajib: 0,
      totalReguler: 0,
      totalPotongan: 0,
      totalPenarikan: 0,
      saldoAkhir: 0,
      jumlahTransaksi: 0,
    };
    prev.totalWajib += Number(t.TABUNGAN_WAJIB || 0);
    prev.totalReguler += Number(t.TABUNGAN_REGULER || 0);
    prev.totalPotongan += Number(t.POTONGAN || 0);
    prev.totalPenarikan += Number(t.JUMLAH_PENARIKAN || 0);
    prev.saldoAkhir = prev.totalWajib + prev.totalReguler - prev.totalPotongan - prev.totalPenarikan;
    prev.jumlahTransaksi += 1;
    map.set(t.SISWA_ID, prev);
  }
  return map;
}

const EMPTY_BALANCE: StudentBalanceSummary = {
  totalWajib: 0,
  totalReguler: 0,
  totalPotongan: 0,
  totalPenarikan: 0,
  saldoAkhir: 0,
  jumlahTransaksi: 0,
};

async function fetchScopedStudents(user: SafeUser): Promise<SiswaRecord[]> {
  try {
    if (user.ROLE === 'ADMIN' || user.ROLE === 'PETUGAS') {
      const snap = await getDocs(query(collection(db, 'students'), limit(2500)));
      return snap.docs.map((d) => d.data() as SiswaRecord);
    }
    if (user.ROLE === 'GURU') {
      const classIds = (user.assignedClassIds || []).slice(0, 20);
      if (classIds.length === 0) return [];
      const snap = await getDocs(query(collection(db, 'students'), where('KELAS_ID', 'in', classIds)));
      return snap.docs.map((d) => d.data() as SiswaRecord);
    }
    const studentIds = (user.linkedStudentIds || []).slice(0, 20);
    if (studentIds.length === 0) return [];
    const snap = await getDocs(query(collection(db, 'students'), where('SISWA_ID', 'in', studentIds)));
    return snap.docs.map((d) => d.data() as SiswaRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'students');
  }
}

async function fetchScopedClasses(user: SafeUser, studentsForParent?: SiswaRecord[]): Promise<KelasRecord[]> {
  try {
    if (user.ROLE === 'ADMIN' || user.ROLE === 'PETUGAS') {
      const snap = await getDocs(query(collection(db, 'classes'), limit(100)));
      return snap.docs.map((d) => d.data() as KelasRecord);
    }
    if (user.ROLE === 'GURU') {
      const classIds = (user.assignedClassIds || []).slice(0, 20);
      if (classIds.length === 0) return [];
      const snap = await getDocs(query(collection(db, 'classes'), where('KELAS_ID', 'in', classIds)));
      return snap.docs.map((d) => d.data() as KelasRecord);
    }
    const kids = studentsForParent || (await fetchScopedStudents(user));
    const uniqueClassIds = Array.from(new Set(kids.map((s) => s.KELAS_ID).filter(Boolean)));
    const results: KelasRecord[] = [];
    for (const cid of uniqueClassIds) {
      const snap = await getDoc(doc(db, 'classes', cid));
      if (snap.exists()) {
        results.push(snap.data() as KelasRecord);
      }
    }
    return results;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'classes');
  }
}

async function fetchScopedTransactions(user: SafeUser): Promise<TransaksiRecord[]> {
  try {
    if (user.ROLE === 'ADMIN' || user.ROLE === 'PETUGAS') {
      const snap = await getDocs(query(collection(db, 'transactions'), limit(5000)));
      return snap.docs.map((d) => d.data() as TransaksiRecord);
    }
    if (user.ROLE === 'GURU') {
      const classIds = (user.assignedClassIds || []).slice(0, 20);
      if (classIds.length === 0) return [];
      const snap = await getDocs(query(collection(db, 'transactions'), where('KELAS_ID', 'in', classIds)));
      return snap.docs.map((d) => d.data() as TransaksiRecord);
    }
    const studentIds = (user.linkedStudentIds || []).slice(0, 20);
    if (studentIds.length === 0) return [];
    const snap = await getDocs(query(collection(db, 'transactions'), where('SISWA_ID', 'in', studentIds)));
    return snap.docs.map((d) => d.data() as TransaksiRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'transactions');
  }
}

async function fetchScopedWithdrawals(user: SafeUser): Promise<PengajuanPenarikanRecord[]> {
  if (user.ROLE === 'GURU') return [];
  try {
    if (user.ROLE === 'ADMIN' || user.ROLE === 'PETUGAS') {
      const snap = await getDocs(query(collection(db, 'withdrawals'), limit(2000)));
      return snap.docs.map((d) => d.data() as PengajuanPenarikanRecord);
    }
    const studentIds = (user.linkedStudentIds || []).slice(0, 20);
    if (studentIds.length === 0) return [];
    const snap = await getDocs(query(collection(db, 'withdrawals'), where('SISWA_ID', 'in', studentIds)));
    return snap.docs.map((d) => d.data() as PengajuanPenarikanRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'withdrawals');
  }
}

async function syncParentLinkForStudent(student: SiswaRecord, previous?: SiswaRecord): Promise<void> {
  if (previous && previous.NIS.trim()) {
    const oldKey = await computeParentClaimKey(previous.NIS, previous.NAMA_SISWA);
    const newKey = student.NIS.trim() ? await computeParentClaimKey(student.NIS, student.NAMA_SISWA) : '';
    if (oldKey !== newKey) {
      await deleteDoc(doc(db, 'parentLinks', oldKey)).catch(() => {});
    }
  }
  if (!student.NIS.trim()) return;
  const claimKey = await computeParentClaimKey(student.NIS, student.NAMA_SISWA);
  try {
    await setDoc(doc(db, 'parentLinks', claimKey), {
      claimKey,
      siswaId: student.SISWA_ID,
      kelasId: student.KELAS_ID,
      namaSiswa: student.NAMA_SISWA,
      nis: student.NIS.trim(),
      status: student.STATUS,
      updatedAt: nowISO(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `parentLinks/${claimKey}`);
  }
}

function sortClasses(list: KelasRecord[]): KelasRecord[] {
  return [...list].sort((a, b) => {
    if (a.TINGKAT !== b.TINGKAT) return a.TINGKAT - b.TINGKAT;
    return a.NAMA_KELAS.localeCompare(b.NAMA_KELAS, 'id');
  });
}

function normalizeClassMatchKey(val: string): string {
  return String(val || '')
    .toUpperCase()
    .replace(/^KELAS\s*/i, '')
    .replace(/^KLS-/i, '')
    .replace(/\s+/g, '')
    .trim();
}

function resolveClassId(rawClass: string, classes: KelasRecord[]): string | null {
  const target = normalizeClassMatchKey(rawClass);
  if (!target) return null;
  const match = classes.find(
    (k) =>
      normalizeClassMatchKey(k.KELAS_ID) === target || normalizeClassMatchKey(k.NAMA_KELAS) === target
  );
  return match ? match.KELAS_ID : null;
}

export const api = {
  getBootstrapStatus: async (): Promise<BootstrapStatusResponse> => {
    try {
      const snap = await getDoc(doc(db, 'publicBranding', 'school'));
      if (snap.exists()) {
        const d = snap.data();
        return {
          needsSetup: false,
          schoolName: String(d.NAMA_SEKOLAH || INITIAL_SETTINGS.NAMA_SEKOLAH),
          schoolAddress: String(d.ALAMAT_SEKOLAH || INITIAL_SETTINGS.ALAMAT_SEKOLAH),
          academicYear: String(d.TAHUN_PELAJARAN || INITIAL_SETTINGS.TAHUN_PELAJARAN),
          schoolLogo: String(d.LOGO_SEKOLAH || ''),
        };
      }
    } catch {
      // Fall back to default branding on cold start
    }
    return {
      needsSetup: false,
      schoolName: INITIAL_SETTINGS.NAMA_SEKOLAH,
      schoolAddress: INITIAL_SETTINGS.ALAMAT_SEKOLAH,
      academicYear: INITIAL_SETTINGS.TAHUN_PELAJARAN,
      schoolLogo: '',
    };
  },

  resolveSignedInProfile: async (
    fbUser: FirebaseUser
  ): Promise<{ user: SafeUser | null; settings: PengaturanMap | null; needsParentClaim: boolean }> => {
    const email = fbUser.email || '';
    if (!email) {
      throw new ApiError('Akun Google Anda tidak memiliki alamat email terverifikasi.', 400);
    }

    const userRef = doc(db, 'users', fbUser.uid);
    let userSnap;
    try {
      userSnap = await getDoc(userRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${fbUser.uid}`);
    }

    const now = nowISO();

    if (userSnap.exists()) {
      const profile = toSafeUser(userSnap.data());
      if (profile.STATUS !== 'AKTIF') {
        throw new ApiError('Akun Anda berstatus NONAKTIF. Silakan hubungi Administrator sekolah.', 403);
      }
      setCurrentUserCache(profile);
      try {
        await updateDoc(userRef, {
          TERAKHIR_LOGIN: now,
          UPDATED_AT: now,
        });
        profile.TERAKHIR_LOGIN = now;
        profile.UPDATED_AT = now;
      } catch {
        // Non-blocking timestamp update
      }
      if (profile.ROLE === 'ADMIN') {
        await ensureSchoolSeeded();
      }
      const settingsRes = await api.getSettings();
      return { user: profile, settings: settingsRes.settings, needsParentClaim: false };
    }

    // 1) Bootstrap Admin auto-activation
    if (normalizeEmail(email) === normalizeEmail(BOOTSTRAP_ADMIN_EMAIL)) {
      const adminProfile: SafeUser = {
        USER_ID: fbUser.uid,
        USERNAME: sanitizeUsernameFromEmail(email),
        NAMA_LENGKAP: (fbUser.displayName || 'Administrator MI Muslimat NU').slice(0, 120),
        ROLE: 'ADMIN',
        STATUS: 'AKTIF',
        EMAIL: email,
        TERAKHIR_LOGIN: now,
        CREATED_AT: now,
        UPDATED_AT: now,
        MUST_CHANGE_PASSWORD: false,
        assignedClassIds: [],
        linkedStudentIds: [],
      };
      try {
        await setDoc(userRef, adminProfile);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${fbUser.uid}`);
      }
      setCurrentUserCache(adminProfile);
      await ensureSchoolSeeded();
      await writeAuditLog('ACTIVATION', 'AUTH', fbUser.uid, `Aktivasi Administrator utama (${email})`);
      const settingsRes = await api.getSettings();
      return { user: adminProfile, settings: settingsRes.settings, needsParentClaim: false };
    }

    // 2) Check if invited by Admin via Google email
    const inviteKey = await computeInviteKey(email);
    let inviteData: UserInviteRecord | null = null;
    try {
      const inviteSnap = await getDoc(doc(db, 'userInvites', inviteKey));
      if (inviteSnap.exists()) {
        inviteData = inviteSnap.data() as UserInviteRecord;
      }
    } catch {
      // Missing doc fails existing().EMAIL check in rules -> treated as no invite
      inviteData = null;
    }

    if (inviteData) {
      if (inviteData.STATUS !== 'AKTIF') {
        throw new ApiError('Undangan akun Anda saat ini NONAKTIF. Hubungi Administrator sekolah.', 403);
      }
      const assignedClassIds = Array.isArray(inviteData.assignedClassIds) ? inviteData.assignedClassIds : [];
      const linkedStudentIds = Array.isArray(inviteData.linkedStudentIds) ? inviteData.linkedStudentIds : [];
      const claimedProfile = {
        USER_ID: fbUser.uid,
        USERNAME: inviteData.USERNAME || sanitizeUsernameFromEmail(email),
        NAMA_LENGKAP: inviteData.NAMA_LENGKAP || fbUser.displayName || sanitizeUsernameFromEmail(email),
        ROLE: inviteData.ROLE,
        STATUS: inviteData.STATUS,
        EMAIL: email,
        TERAKHIR_LOGIN: now,
        CREATED_AT: now,
        UPDATED_AT: now,
        MUST_CHANGE_PASSWORD: false,
        assignedClassIds,
        linkedStudentIds,
        inviteKey,
      };
      try {
        await setDoc(userRef, claimedProfile);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${fbUser.uid}`);
      }
      const safe = toSafeUser(claimedProfile);
      setCurrentUserCache(safe);
      await writeAuditLog('CLAIM_INVITE', 'AUTH', fbUser.uid, `Aktivasi undangan ${safe.ROLE} (${email})`);
      const settingsRes = await api.getSettings();
      return { user: safe, settings: settingsRes.settings, needsParentClaim: false };
    }

    // 3) Signed in with Google, not staff/invited yet -> eligible for Wali Murid NIS claim
    setCurrentUserCache(null);
    return { user: null, settings: null, needsParentClaim: true };
  },

  claimParentStudentByNis: async (
    fbUser: FirebaseUser,
    nis: string,
    namaSiswa: string
  ): Promise<{ user: SafeUser; settings: PengaturanMap }> => {
    const cleanNis = nis.trim();
    const cleanName = namaSiswa.trim();
    if (!cleanNis || !cleanName) {
      throw new ApiError('NIS dan Nama Lengkap Siswa wajib diisi.', 400);
    }

    const email = fbUser.email || '';
    if (!email) {
      throw new ApiError('Akun Google Anda tidak memiliki alamat email terverifikasi.', 400);
    }

    const claimKey = await computeParentClaimKey(cleanNis, cleanName);
    let linkSnap;
    try {
      linkSnap = await getDoc(doc(db, 'parentLinks', claimKey));
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `parentLinks/${claimKey}`);
    }

    if (!linkSnap.exists()) {
      throw new ApiError(
        'Data siswa tidak ditemukan. Pastikan NIS dan Nama Lengkap Siswa sama persis dengan data yang terdaftar di sekolah.',
        404
      );
    }

    const link = linkSnap.data() as {
      claimKey: string;
      siswaId: string;
      kelasId: string;
      namaSiswa: string;
      nis: string;
      status: AccountStatus;
    };

    if (link.status !== 'AKTIF') {
      throw new ApiError('Data siswa tersebut berstatus NONAKTIF. Hubungi Administrator sekolah.', 403);
    }

    const userRef = doc(db, 'users', fbUser.uid);
    const now = nowISO();
    let existingSnap;
    try {
      existingSnap = await getDoc(userRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${fbUser.uid}`);
    }

    let profile: SafeUser;
    if (!existingSnap.exists()) {
      const newProfile = {
        USER_ID: fbUser.uid,
        USERNAME: `wali.${cleanNis.toLowerCase().replace(/[^a-z0-9]/g, '')}`.slice(0, 60) || sanitizeUsernameFromEmail(email),
        NAMA_LENGKAP: (fbUser.displayName || `Wali ${link.namaSiswa}`).slice(0, 120),
        ROLE: 'ORANG_TUA' as Role,
        STATUS: 'AKTIF' as AccountStatus,
        EMAIL: email,
        TERAKHIR_LOGIN: now,
        CREATED_AT: now,
        UPDATED_AT: now,
        MUST_CHANGE_PASSWORD: false,
        assignedClassIds: [] as string[],
        linkedStudentIds: [link.siswaId],
        claimKey,
      };
      try {
        await setDoc(userRef, newProfile);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, `users/${fbUser.uid}`);
      }
      profile = toSafeUser(newProfile);
    } else {
      const current = toSafeUser(existingSnap.data());
      if (current.ROLE !== 'ORANG_TUA') {
        // Already registered as Staff/Guru -> log them in directly
        profile = current;
      } else {
        const nextLinked = current.linkedStudentIds?.includes(link.siswaId)
          ? current.linkedStudentIds
          : [...(current.linkedStudentIds || []), link.siswaId];
        try {
          await updateDoc(userRef, {
            linkedStudentIds: nextLinked,
            claimKey,
            UPDATED_AT: now,
            TERAKHIR_LOGIN: now,
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `users/${fbUser.uid}`);
        }
        profile = {
          ...current,
          linkedStudentIds: nextLinked,
          UPDATED_AT: now,
          TERAKHIR_LOGIN: now,
        };
      }
    }

    setCurrentUserCache(profile);
    await writeAuditLog(
      'LINK_PARENT_NIS',
      'AUTH',
      link.siswaId,
      `Wali murid (${email}) menautkan siswa ${link.namaSiswa} (NIS ${link.nis})`
    );
    const settingsRes = await api.getSettings();
    return { user: profile, settings: settingsRes.settings };
  },

  getSettings: async (): Promise<{ settings: PengaturanMap }> => {
    try {
      const snap = await getDoc(doc(db, 'settings', 'school'));
      if (snap.exists()) {
        return { settings: { ...INITIAL_SETTINGS, ...(snap.data() as Partial<PengaturanMap>) } };
      }
      return { settings: { ...INITIAL_SETTINGS } };
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, 'settings/school');
    }
  },

  updateSettings: async (payload: Partial<PengaturanMap>): Promise<{ settings: PengaturanMap }> => {
    requireSignedInProfile();
    const current = (await api.getSettings()).settings;
    const valid = buildValidSettingsPayload({ ...current, ...payload });
    try {
      await setDoc(doc(db, 'settings', 'school'), valid);
      await setDoc(doc(db, 'publicBranding', 'school'), buildPublicBrandingPayload(valid));
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/school');
    }
    await writeAuditLog('UPDATE_SETTINGS', 'PENGATURAN', 'school', 'Memperbarui identitas & konfigurasi sekolah');
    return { settings: valid as unknown as PengaturanMap };
  },

  getDashboard: async (): Promise<DashboardData> => {
    const user = requireSignedInProfile();
    const students = await fetchScopedStudents(user);
    const [classes, transactions, withdrawals] = await Promise.all([
      fetchScopedClasses(user, students),
      fetchScopedTransactions(user),
      fetchScopedWithdrawals(user),
    ]);

    const classMap = new Map(classes.map((k) => [k.KELAS_ID, k]));
    const studentMap = new Map(students.map((s) => [s.SISWA_ID, s]));
    const balances = computeBalancesByStudent(transactions);
    const activeTrx = transactions.filter((t) => t.STATUS === 'AKTIF');
    const today = getTodayJakarta();

    let totalWajib = 0;
    let totalReguler = 0;
    let totalPotongan = 0;
    let totalPenarikan = 0;
    let transaksiHariIni = 0;
    let setoranHariIni = 0;

    for (const t of activeTrx) {
      totalWajib += Number(t.TABUNGAN_WAJIB || 0);
      totalReguler += Number(t.TABUNGAN_REGULER || 0);
      totalPotongan += Number(t.POTONGAN || 0);
      totalPenarikan += Number(t.JUMLAH_PENARIKAN || 0);
      if (t.TANGGAL_TRANSAKSI === today) {
        transaksiHariIni += 1;
        setoranHariIni += Number(t.TOTAL_KREDIT || 0);
      }
    }

    const totalSaldo = totalWajib + totalReguler - totalPotongan - totalPenarikan;
    const pendingWithdrawals = withdrawals
      .filter((w) => w.STATUS === 'MENUNGGU')
      .map((w) => {
        const st = studentMap.get(w.SISWA_ID);
        return {
          ...w,
          NAMA_SISWA: w.NAMA_SISWA || st?.NAMA_SISWA || w.SISWA_ID,
          NAMA_KELAS: w.NAMA_KELAS || classMap.get(w.KELAS_ID || st?.KELAS_ID || '')?.NAMA_KELAS || '',
          saldoSiswaSaatIni: balances.get(w.SISWA_ID)?.saldoAkhir ?? 0,
        };
      })
      .sort((a, b) => b.TANGGAL_PENGAJUAN.localeCompare(a.TANGGAL_PENGAJUAN));

    const monthlyMap = new Map<
      string,
      { bulan: string; wajib: number; reguler: number; potongan: number; penarikan: number; neto: number }
    >();
    for (const m of ACADEMIC_MONTHS) {
      monthlyMap.set(m.key, {
        bulan: m.label.slice(0, 3),
        wajib: 0,
        reguler: 0,
        potongan: 0,
        penarikan: 0,
        neto: 0,
      });
    }
    for (const t of activeTrx) {
      const mKey = (t.TANGGAL_TRANSAKSI || '').slice(5, 7);
      const bucket = monthlyMap.get(mKey);
      if (bucket) {
        bucket.wajib += Number(t.TABUNGAN_WAJIB || 0);
        bucket.reguler += Number(t.TABUNGAN_REGULER || 0);
        bucket.potongan += Number(t.POTONGAN || 0);
        bucket.penarikan += Number(t.JUMLAH_PENARIKAN || 0);
        bucket.neto += Number(t.SALDO_DAMPAK || 0);
      }
    }

    const perClass = sortClasses(classes).map((k) => {
      const classStudents = students.filter((s) => s.KELAS_ID === k.KELAS_ID && s.STATUS === 'AKTIF');
      let wajib = 0;
      let reguler = 0;
      let saldo = 0;
      for (const s of classStudents) {
        const b = balances.get(s.SISWA_ID);
        if (b) {
          wajib += b.totalWajib;
          reguler += b.totalReguler;
          saldo += b.saldoAkhir;
        }
      }
      return {
        kelasId: k.KELAS_ID,
        namaKelas: k.NAMA_KELAS,
        saldo,
        siswaCount: classStudents.length,
        wajib,
        reguler,
      };
    });

    const sessionTotals: Record<SessionType, { jumlahTransaksi: number; totalNominal: number }> = {
      PAGI: { jumlahTransaksi: 0, totalNominal: 0 },
      SIANG: { jumlahTransaksi: 0, totalNominal: 0 },
    };
    for (const t of activeTrx) {
      const sesi: SessionType = t.SESI === 'SIANG' ? 'SIANG' : 'PAGI';
      sessionTotals[sesi].jumlahTransaksi += 1;
      sessionTotals[sesi].totalNominal += Number(t.TOTAL_KREDIT || 0);
    }

    const recentTransactions = [...transactions]
      .sort((a, b) => (b.TIMESTAMP || b.CREATED_AT).localeCompare(a.TIMESTAMP || a.CREATED_AT))
      .slice(0, 12)
      .map((t) => ({
        ...t,
        NAMA_SISWA: t.NAMA_SISWA || studentMap.get(t.SISWA_ID)?.NAMA_SISWA || t.SISWA_ID,
        NAMA_KELAS: t.NAMA_KELAS || classMap.get(t.KELAS_ID)?.NAMA_KELAS || t.KELAS_ID,
      }));

    const enrichedStudents = students.map((s) => ({
      ...s,
      NAMA_KELAS: classMap.get(s.KELAS_ID)?.NAMA_KELAS || s.KELAS_ID,
      saldo: balances.get(s.SISWA_ID) || { ...EMPTY_BALANCE },
    }));

    return {
      role: user.ROLE,
      summary: {
        totalSaldo,
        totalWajib,
        totalReguler,
        totalPotongan,
        totalPenarikan,
        jumlahSiswa: students.filter((s) => s.STATUS === 'AKTIF').length,
        transaksiHariIni,
        setoranHariIni,
        penarikanMenunggu: pendingWithdrawals.length,
      },
      monthlyTrend: Array.from(monthlyMap.values()),
      perClass,
      sessionBreakdown: [
        { sesi: 'PAGI', ...sessionTotals.PAGI },
        { sesi: 'SIANG', ...sessionTotals.SIANG },
      ],
      recentTransactions,
      assignedClasses: user.ROLE === 'GURU' ? sortClasses(classes) : undefined,
      children: user.ROLE === 'ORANG_TUA' ? enrichedStudents : undefined,
      pendingWithdrawals,
    };
  },

  getClasses: async (): Promise<{ classes: KelasRecord[] }> => {
    const user = requireSignedInProfile();
    const students = await fetchScopedStudents(user);
    const [classes, transactions] = await Promise.all([
      fetchScopedClasses(user, students),
      fetchScopedTransactions(user),
    ]);
    const balances = computeBalancesByStudent(transactions);

    const enriched = sortClasses(classes).map((k) => {
      const classStudents = students.filter((s) => s.KELAS_ID === k.KELAS_ID && s.STATUS === 'AKTIF');
      const totalSaldo = classStudents.reduce((acc, s) => acc + (balances.get(s.SISWA_ID)?.saldoAkhir || 0), 0);
      return {
        ...k,
        jumlahSiswa: classStudents.length,
        totalSaldo,
      };
    });
    return { classes: enriched };
  },

  updateClass: async (
    kelasId: string,
    payload: { WALI_KELAS_ID?: string; STATUS?: AccountStatus }
  ): Promise<{ kelas: KelasRecord }> => {
    requireSignedInProfile();
    const classRef = doc(db, 'classes', kelasId);
    let snap;
    try {
      snap = await getDoc(classRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `classes/${kelasId}`);
    }
    if (!snap.exists()) {
      throw new ApiError('Kelas tidak ditemukan.', 404);
    }
    const existing = snap.data() as KelasRecord;
    const nextWaliId = payload.WALI_KELAS_ID !== undefined ? payload.WALI_KELAS_ID : existing.WALI_KELAS_ID;
    let nextWaliNama = existing.WALI_KELAS_NAMA || '';

    if (payload.WALI_KELAS_ID !== undefined) {
      if (nextWaliId) {
        const uSnap = await getDoc(doc(db, 'users', nextWaliId)).catch(() => null);
        if (uSnap && uSnap.exists()) {
          const u = toSafeUser(uSnap.data());
          nextWaliNama = u.NAMA_LENGKAP;
          const nextClasses = Array.from(new Set([...(u.assignedClassIds || []), kelasId]));
          await updateDoc(doc(db, 'users', nextWaliId), {
            assignedClassIds: nextClasses,
            UPDATED_AT: nowISO(),
          }).catch(() => {});
        }
      } else {
        nextWaliNama = '';
      }

      if (existing.WALI_KELAS_ID && existing.WALI_KELAS_ID !== nextWaliId) {
        const prevSnap = await getDoc(doc(db, 'users', existing.WALI_KELAS_ID)).catch(() => null);
        if (prevSnap && prevSnap.exists()) {
          const prevUser = toSafeUser(prevSnap.data());
          await updateDoc(doc(db, 'users', existing.WALI_KELAS_ID), {
            assignedClassIds: (prevUser.assignedClassIds || []).filter((id) => id !== kelasId),
            UPDATED_AT: nowISO(),
          }).catch(() => {});
        }
      }
    }

    const updated: KelasRecord = {
      KELAS_ID: existing.KELAS_ID,
      NAMA_KELAS: existing.NAMA_KELAS,
      TINGKAT: existing.TINGKAT,
      WALI_KELAS_ID: nextWaliId,
      WALI_KELAS_NAMA: nextWaliNama,
      STATUS: payload.STATUS || existing.STATUS,
    };
    try {
      await updateDoc(classRef, {
        WALI_KELAS_ID: updated.WALI_KELAS_ID,
        WALI_KELAS_NAMA: updated.WALI_KELAS_NAMA,
        STATUS: updated.STATUS,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `classes/${kelasId}`);
    }
    await writeAuditLog('UPDATE_CLASS', 'KELAS', kelasId, `Memperbarui wali kelas ${existing.NAMA_KELAS}`);
    return { kelas: updated };
  },

  getStudents: async (params?: {
    kelasId?: string;
    search?: string;
    includeInactive?: boolean;
  }): Promise<{ students: SiswaRecord[] }> => {
    const user = requireSignedInProfile();
    const students = await fetchScopedStudents(user);
    const [classes, transactions] = await Promise.all([
      fetchScopedClasses(user, students),
      fetchScopedTransactions(user),
    ]);
    const classMap = new Map(classes.map((k) => [k.KELAS_ID, k.NAMA_KELAS]));
    const balances = computeBalancesByStudent(transactions);

    let filtered = students;
    if (!params?.includeInactive) {
      filtered = filtered.filter((s) => s.STATUS === 'AKTIF');
    }
    if (params?.kelasId) {
      filtered = filtered.filter((s) => s.KELAS_ID === params.kelasId);
    }
    if (params?.search && params.search.trim()) {
      const q = params.search.trim().toLowerCase();
      filtered = filtered.filter(
        (s) =>
          s.NAMA_SISWA.toLowerCase().includes(q) ||
          s.NIS.toLowerCase().includes(q) ||
          s.NISN.toLowerCase().includes(q) ||
          s.SISWA_ID.toLowerCase().includes(q)
      );
    }

    const enriched = filtered
      .map((s) => ({
        ...s,
        NAMA_KELAS: classMap.get(s.KELAS_ID) || s.KELAS_ID,
        saldo: balances.get(s.SISWA_ID) || { ...EMPTY_BALANCE },
      }))
      .sort((a, b) => {
        const clsCmp = (a.NAMA_KELAS || '').localeCompare(b.NAMA_KELAS || '', 'id');
        if (clsCmp !== 0) return clsCmp;
        return a.NAMA_SISWA.localeCompare(b.NAMA_SISWA, 'id');
      });

    return { students: enriched };
  },

  getStudentLedger: async (
    siswaId: string
  ): Promise<{
    student: SiswaRecord;
    transactions: TransaksiRecord[];
    withdrawals: PengajuanPenarikanRecord[];
  }> => {
    const user = requireSignedInProfile();
    let stSnap;
    try {
      stSnap = await getDoc(doc(db, 'students', siswaId));
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `students/${siswaId}`);
    }
    if (!stSnap.exists()) {
      throw new ApiError('Data siswa tidak ditemukan.', 404);
    }
    const studentRaw = stSnap.data() as SiswaRecord;
    const [classes, allTrx, allWd] = await Promise.all([
      fetchScopedClasses(user, [studentRaw]),
      fetchScopedTransactions(user),
      fetchScopedWithdrawals(user),
    ]);

    const classMap = new Map(classes.map((k) => [k.KELAS_ID, k.NAMA_KELAS]));
    const studentTrx = allTrx
      .filter((t) => t.SISWA_ID === siswaId)
      .sort((a, b) => {
        const d = a.TANGGAL_TRANSAKSI.localeCompare(b.TANGGAL_TRANSAKSI);
        if (d !== 0) return d;
        return (a.TIMESTAMP || a.CREATED_AT).localeCompare(b.TIMESTAMP || b.CREATED_AT);
      })
      .map((t) => ({
        ...t,
        NAMA_SISWA: studentRaw.NAMA_SISWA,
        NAMA_KELAS: classMap.get(t.KELAS_ID) || t.KELAS_ID,
      }));

    const studentWd = allWd
      .filter((w) => w.SISWA_ID === siswaId)
      .sort((a, b) => b.TANGGAL_PENGAJUAN.localeCompare(a.TANGGAL_PENGAJUAN));

    const balances = computeBalancesByStudent(studentTrx);
    const student: SiswaRecord = {
      ...studentRaw,
      NAMA_KELAS: classMap.get(studentRaw.KELAS_ID) || studentRaw.KELAS_ID,
      saldo: balances.get(siswaId) || { ...EMPTY_BALANCE },
    };

    return { student, transactions: studentTrx, withdrawals: studentWd };
  },

  createStudent: async (payload: {
    NIS?: string;
    NISN?: string;
    NAMA_SISWA: string;
    KELAS_ID: string;
    NAMA_AYAH?: string;
    NAMA_IBU?: string;
    NO_HP_ORANG_TUA?: string;
  }): Promise<{ student: SiswaRecord }> => {
    requireSignedInProfile();
    const nama = payload.NAMA_SISWA.trim();
    if (!nama || !payload.KELAS_ID) {
      throw new ApiError('Nama lengkap siswa dan kelas wajib diisi.', 400);
    }
    const siswaId = generateId('SIS');
    const now = nowISO();
    const record: SiswaRecord = {
      SISWA_ID: siswaId,
      NIS: String(payload.NIS || '').trim().slice(0, 40),
      NISN: String(payload.NISN || '').trim().slice(0, 40),
      NAMA_SISWA: nama.slice(0, 120),
      KELAS_ID: payload.KELAS_ID,
      NAMA_AYAH: String(payload.NAMA_AYAH || '').trim().slice(0, 120),
      NAMA_IBU: String(payload.NAMA_IBU || '').trim().slice(0, 120),
      NO_HP_ORANG_TUA: String(payload.NO_HP_ORANG_TUA || '').trim().slice(0, 40),
      STATUS: 'AKTIF',
      CREATED_AT: now,
      UPDATED_AT: now,
    };

    try {
      await setDoc(doc(db, 'students', siswaId), record);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `students/${siswaId}`);
    }
    await syncParentLinkForStudent(record);
    await writeAuditLog('CREATE_STUDENT', 'SISWA', siswaId, `Menambahkan siswa ${record.NAMA_SISWA} (${record.KELAS_ID})`);
    return { student: { ...record, saldo: { ...EMPTY_BALANCE } } };
  },

  importStudents: async (
    rows: Array<Record<string, unknown>>
  ): Promise<{ inserted: number; skipped: number }> => {
    const user = requireSignedInProfile();
    const [classes, existingStudents] = await Promise.all([
      fetchScopedClasses(user),
      fetchScopedStudents(user),
    ]);
    const existingKeys = new Set(
      existingStudents.map((s) => `${s.KELAS_ID}::${normalizePersonName(s.NAMA_SISWA)}`)
    );

    let inserted = 0;
    let skipped = 0;
    const now = nowISO();
    const ops: Array<{ refPath: [string, string]; data: Record<string, unknown> }> = [];

    for (const row of rows) {
      const nama = String(row.NAMA_SISWA || row.namaSiswa || row.NAMA || '').trim();
      const rawKelas = String(row.KELAS_ID || row.KELAS || row.kelas || '').trim();
      const kelasId = resolveClassId(rawKelas, classes);
      if (!nama || !kelasId) {
        skipped += 1;
        continue;
      }
      const dedupeKey = `${kelasId}::${normalizePersonName(nama)}`;
      if (existingKeys.has(dedupeKey)) {
        skipped += 1;
        continue;
      }
      existingKeys.add(dedupeKey);

      const siswaId = generateId('SIS');
      const nis = String(row.NIS || row.nis || '').trim().slice(0, 40);
      const record: SiswaRecord = {
        SISWA_ID: siswaId,
        NIS: nis,
        NISN: String(row.NISN || row.nisn || '').trim().slice(0, 40),
        NAMA_SISWA: nama.slice(0, 120),
        KELAS_ID: kelasId,
        NAMA_AYAH: String(row.NAMA_AYAH || row.namaAyah || '').trim().slice(0, 120),
        NAMA_IBU: String(row.NAMA_IBU || row.namaIbu || '').trim().slice(0, 120),
        NO_HP_ORANG_TUA: String(row.NO_HP_ORANG_TUA || row.noHp || '').trim().slice(0, 40),
        STATUS: 'AKTIF',
        CREATED_AT: now,
        UPDATED_AT: now,
      };
      ops.push({ refPath: ['students', siswaId], data: record as unknown as Record<string, unknown> });

      if (nis) {
        const claimKey = await computeParentClaimKey(nis, record.NAMA_SISWA);
        ops.push({
          refPath: ['parentLinks', claimKey],
          data: {
            claimKey,
            siswaId,
            kelasId,
            namaSiswa: record.NAMA_SISWA,
            nis,
            status: 'AKTIF',
            updatedAt: now,
          },
        });
      }
      inserted += 1;
    }

    for (let i = 0; i < ops.length; i += 400) {
      const chunk = ops.slice(i, i + 400);
      const batch = writeBatch(db);
      for (const item of chunk) {
        batch.set(doc(db, item.refPath[0], item.refPath[1]), item.data);
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'students');
      }
    }

    await writeAuditLog('IMPORT_STUDENTS', 'SISWA', 'BATCH', `Impor ${inserted} siswa (${skipped} dilewati)`);
    return { inserted, skipped };
  },

  updateStudent: async (
    siswaId: string,
    payload: Partial<
      Pick<
        SiswaRecord,
        'NIS' | 'NISN' | 'NAMA_SISWA' | 'KELAS_ID' | 'NAMA_AYAH' | 'NAMA_IBU' | 'NO_HP_ORANG_TUA' | 'STATUS'
      >
    >
  ): Promise<{ student: SiswaRecord }> => {
    requireSignedInProfile();
    const ref = doc(db, 'students', siswaId);
    let snap;
    try {
      snap = await getDoc(ref);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `students/${siswaId}`);
    }
    if (!snap.exists()) {
      throw new ApiError('Data siswa tidak ditemukan.', 404);
    }
    const existing = snap.data() as SiswaRecord;
    const now = nowISO();
    const updatedFields = {
      NIS: payload.NIS !== undefined ? String(payload.NIS).trim().slice(0, 40) : existing.NIS,
      NISN: payload.NISN !== undefined ? String(payload.NISN).trim().slice(0, 40) : existing.NISN,
      NAMA_SISWA:
        payload.NAMA_SISWA !== undefined
          ? String(payload.NAMA_SISWA).trim().slice(0, 120) || existing.NAMA_SISWA
          : existing.NAMA_SISWA,
      KELAS_ID: payload.KELAS_ID || existing.KELAS_ID,
      NAMA_AYAH: payload.NAMA_AYAH !== undefined ? String(payload.NAMA_AYAH).trim().slice(0, 120) : existing.NAMA_AYAH,
      NAMA_IBU: payload.NAMA_IBU !== undefined ? String(payload.NAMA_IBU).trim().slice(0, 120) : existing.NAMA_IBU,
      NO_HP_ORANG_TUA:
        payload.NO_HP_ORANG_TUA !== undefined
          ? String(payload.NO_HP_ORANG_TUA).trim().slice(0, 40)
          : existing.NO_HP_ORANG_TUA,
      STATUS: payload.STATUS || existing.STATUS,
      UPDATED_AT: now,
    };

    try {
      await updateDoc(ref, updatedFields);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `students/${siswaId}`);
    }

    const updatedRecord: SiswaRecord = { ...existing, ...updatedFields };
    await syncParentLinkForStudent(updatedRecord, existing);
    await writeAuditLog('UPDATE_STUDENT', 'SISWA', siswaId, `Memperbarui data siswa ${updatedRecord.NAMA_SISWA}`);
    return { student: updatedRecord };
  },

  getTransactions: async (params?: {
    kelasId?: string;
    siswaId?: string;
    sesi?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
  }): Promise<{ transactions: TransaksiRecord[] }> => {
    const user = requireSignedInProfile();
    const students = await fetchScopedStudents(user);
    const [classes, transactions] = await Promise.all([
      fetchScopedClasses(user, students),
      fetchScopedTransactions(user),
    ]);
    const classMap = new Map(classes.map((k) => [k.KELAS_ID, k.NAMA_KELAS]));
    const studentMap = new Map(students.map((s) => [s.SISWA_ID, s.NAMA_SISWA]));

    let filtered = transactions.map((t) => ({
      ...t,
      NAMA_SISWA: t.NAMA_SISWA || studentMap.get(t.SISWA_ID) || t.SISWA_ID,
      NAMA_KELAS: t.NAMA_KELAS || classMap.get(t.KELAS_ID) || t.KELAS_ID,
    }));

    if (params?.kelasId) filtered = filtered.filter((t) => t.KELAS_ID === params.kelasId);
    if (params?.siswaId) filtered = filtered.filter((t) => t.SISWA_ID === params.siswaId);
    if (params?.sesi) filtered = filtered.filter((t) => t.SESI === params.sesi);
    if (params?.startDate) filtered = filtered.filter((t) => t.TANGGAL_TRANSAKSI >= params.startDate!);
    if (params?.endDate) filtered = filtered.filter((t) => t.TANGGAL_TRANSAKSI <= params.endDate!);
    if (params?.search && params.search.trim()) {
      const q = params.search.trim().toLowerCase();
      filtered = filtered.filter(
        (t) =>
          (t.NAMA_SISWA || '').toLowerCase().includes(q) ||
          (t.KETERANGAN || '').toLowerCase().includes(q) ||
          t.TRANSAKSI_ID.toLowerCase().includes(q)
      );
    }

    filtered.sort((a, b) => {
      const d = b.TANGGAL_TRANSAKSI.localeCompare(a.TANGGAL_TRANSAKSI);
      if (d !== 0) return d;
      return (b.TIMESTAMP || b.CREATED_AT).localeCompare(a.TIMESTAMP || a.CREATED_AT);
    });

    return { transactions: filtered };
  },

  createTransaction: async (payload: {
    TANGGAL_TRANSAKSI: string;
    KELAS_ID: string;
    SISWA_ID: string;
    TABUNGAN_WAJIB: number;
    TABUNGAN_REGULER: number;
    POTONGAN: number;
    KETERANGAN: string;
    SESI: SessionType;
    clientRequestId: string;
  }): Promise<{ transaction: TransaksiRecord; updatedBalance: StudentBalanceSummary }> => {
    const user = requireSignedInProfile();
    const fb = auth.currentUser!;
    const wajib = Math.max(0, Math.round(Number(payload.TABUNGAN_WAJIB || 0)));
    const reguler = Math.max(0, Math.round(Number(payload.TABUNGAN_REGULER || 0)));
    const potongan = Math.max(0, Math.round(Number(payload.POTONGAN || 0)));

    if (wajib === 0 && reguler === 0 && potongan === 0) {
      throw new ApiError('Minimal salah satu nominal (Wajib, Reguler, atau Potongan) harus lebih dari Rp 0.', 400);
    }

    const totalKredit = wajib + reguler;
    const totalDebit = potongan;
    const saldoDampak = totalKredit - totalDebit;

    // Fetch student & class info + verify non-negative balance if potongan > 0
    const [stSnap, clsSnap, existingTrx] = await Promise.all([
      getDoc(doc(db, 'students', payload.SISWA_ID)),
      getDoc(doc(db, 'classes', payload.KELAS_ID)),
      fetchScopedTransactions(user),
    ]);
    if (!stSnap.exists()) throw new ApiError('Siswa tidak ditemukan.', 404);
    const student = stSnap.data() as SiswaRecord;
    const namaKelas = clsSnap.exists() ? String((clsSnap.data() as KelasRecord).NAMA_KELAS) : payload.KELAS_ID;

    const studentTrx = existingTrx.filter((t) => t.SISWA_ID === payload.SISWA_ID && t.STATUS === 'AKTIF');
    const prevBal = computeBalancesByStudent(studentTrx).get(payload.SISWA_ID) || { ...EMPTY_BALANCE };
    if (prevBal.saldoAkhir + saldoDampak < 0) {
      throw new ApiError('Potongan melebihi saldo akhir siswa saat ini.', 400);
    }

    const trxId = generateId('TRX');
    const now = nowISO();
    const record: TransaksiRecord = {
      TRANSAKSI_ID: trxId,
      TIMESTAMP: now,
      TANGGAL_TRANSAKSI: payload.TANGGAL_TRANSAKSI || getTodayJakarta(),
      SISWA_ID: payload.SISWA_ID,
      NAMA_SISWA: student.NAMA_SISWA,
      KELAS_ID: payload.KELAS_ID,
      NAMA_KELAS: namaKelas,
      JENIS_TRANSAKSI: 'SETORAN',
      TABUNGAN_WAJIB: wajib,
      TABUNGAN_REGULER: reguler,
      POTONGAN: potongan,
      JUMLAH_PENARIKAN: 0,
      TOTAL_KREDIT: totalKredit,
      TOTAL_DEBIT: totalDebit,
      SALDO_DAMPAK: saldoDampak,
      KETERANGAN: String(payload.KETERANGAN || '').trim().slice(0, 300),
      PENGIMPUT_ID: fb.uid,
      PENGIMPUT_NAMA: user.NAMA_LENGKAP.slice(0, 120),
      SESI: payload.SESI === 'SIANG' ? 'SIANG' : 'PAGI',
      STATUS: 'AKTIF',
      REFERENSI_ID: String(payload.clientRequestId || '').slice(0, 128),
      CREATED_AT: now,
      UPDATED_AT: now,
    };

    try {
      await setDoc(doc(db, 'transactions', trxId), record);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `transactions/${trxId}`);
    }

    const updatedBalance: StudentBalanceSummary = {
      totalWajib: prevBal.totalWajib + wajib,
      totalReguler: prevBal.totalReguler + reguler,
      totalPotongan: prevBal.totalPotongan + potongan,
      totalPenarikan: prevBal.totalPenarikan,
      saldoAkhir: prevBal.saldoAkhir + saldoDampak,
      jumlahTransaksi: prevBal.jumlahTransaksi + 1,
    };

    await writeAuditLog(
      'CREATE_TRANSACTION',
      'TRANSAKSI',
      trxId,
      `Setoran ${student.NAMA_SISWA} (${namaKelas}): Wajib ${wajib}, Reguler ${reguler}, Potongan ${potongan}`
    );

    return { transaction: record, updatedBalance };
  },

  cancelTransaction: async (transaksiId: string, reason: string): Promise<{ transaction: TransaksiRecord }> => {
    requireSignedInProfile();
    const ref = doc(db, 'transactions', transaksiId);
    let snap;
    try {
      snap = await getDoc(ref);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `transactions/${transaksiId}`);
    }
    if (!snap.exists()) throw new ApiError('Transaksi tidak ditemukan.', 404);
    const existing = snap.data() as TransaksiRecord;
    if (existing.STATUS === 'BATAL') {
      throw new ApiError('Transaksi ini sudah dibatalkan sebelumnya.', 400);
    }
    const now = nowISO();
    const nextKeterangan = `[BATAL: ${String(reason || 'Koreksi').trim()}] ${existing.KETERANGAN || ''}`.slice(0, 300);

    try {
      await updateDoc(ref, {
        STATUS: 'BATAL',
        KETERANGAN: nextKeterangan,
        UPDATED_AT: now,
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `transactions/${transaksiId}`);
    }

    const updated: TransaksiRecord = {
      ...existing,
      STATUS: 'BATAL',
      KETERANGAN: nextKeterangan,
      UPDATED_AT: now,
    };
    await writeAuditLog('CANCEL_TRANSACTION', 'TRANSAKSI', transaksiId, `Pembatalan transaksi: ${reason}`);
    return { transaction: updated };
  },

  getWithdrawals: async (status?: string): Promise<{ withdrawals: PengajuanPenarikanRecord[] }> => {
    const user = requireSignedInProfile();
    const students = await fetchScopedStudents(user);
    const [classes, transactions, withdrawals] = await Promise.all([
      fetchScopedClasses(user, students),
      fetchScopedTransactions(user),
      fetchScopedWithdrawals(user),
    ]);
    const classMap = new Map(classes.map((k) => [k.KELAS_ID, k.NAMA_KELAS]));
    const studentMap = new Map(students.map((s) => [s.SISWA_ID, s]));
    const balances = computeBalancesByStudent(transactions);

    let list = withdrawals.map((w) => {
      const st = studentMap.get(w.SISWA_ID);
      return {
        ...w,
        NAMA_SISWA: w.NAMA_SISWA || st?.NAMA_SISWA || w.SISWA_ID,
        KELAS_ID: w.KELAS_ID || st?.KELAS_ID || '',
        NAMA_KELAS: w.NAMA_KELAS || classMap.get(w.KELAS_ID || st?.KELAS_ID || '') || '',
        saldoSiswaSaatIni: balances.get(w.SISWA_ID)?.saldoAkhir ?? 0,
      };
    });

    if (status && status !== 'ALL') {
      list = list.filter((w) => w.STATUS === status);
    }

    list.sort((a, b) => b.TANGGAL_PENGAJUAN.localeCompare(a.TANGGAL_PENGAJUAN));
    return { withdrawals: list };
  },

  createWithdrawal: async (payload: {
    SISWA_ID: string;
    JUMLAH_PENARIKAN: number;
    ALASAN: string;
  }): Promise<{ withdrawal: PengajuanPenarikanRecord }> => {
    const user = requireSignedInProfile();
    const fb = auth.currentUser!;
    const amount = Math.round(Number(payload.JUMLAH_PENARIKAN || 0));
    const alasan = String(payload.ALASAN || '').trim();
    if (amount <= 0) throw new ApiError('Jumlah penarikan harus lebih dari Rp 0.', 400);
    if (!alasan) throw new ApiError('Alasan penarikan wajib diisi.', 400);

    const [stSnap, transactions] = await Promise.all([
      getDoc(doc(db, 'students', payload.SISWA_ID)),
      fetchScopedTransactions(user),
    ]);
    if (!stSnap.exists()) throw new ApiError('Data siswa tidak ditemukan.', 404);
    const student = stSnap.data() as SiswaRecord;
    const balance = computeBalancesByStudent(transactions).get(payload.SISWA_ID)?.saldoAkhir || 0;
    if (amount > balance) {
      throw new ApiError('Jumlah penarikan melebihi saldo tabungan siswa saat ini.', 400);
    }
    const clsSnap = await getDoc(doc(db, 'classes', student.KELAS_ID)).catch(() => null);
    const namaKelas = clsSnap && clsSnap.exists() ? String((clsSnap.data() as KelasRecord).NAMA_KELAS) : student.KELAS_ID;

    const pengajuanId = generateId('WD');
    const now = nowISO();
    const record: PengajuanPenarikanRecord = {
      PENGAJUAN_ID: pengajuanId,
      TANGGAL_PENGAJUAN: now,
      SISWA_ID: payload.SISWA_ID,
      NAMA_SISWA: student.NAMA_SISWA,
      KELAS_ID: student.KELAS_ID,
      NAMA_KELAS: namaKelas,
      ORANG_TUA_ID: fb.uid,
      PEMOHON_NAMA: user.NAMA_LENGKAP.slice(0, 120),
      JUMLAH_PENARIKAN: amount,
      ALASAN: alasan.slice(0, 300),
      STATUS: 'MENUNGGU',
      CATATAN_ADMIN: '',
      DIPROSES_OLEH: '',
      DIPROSES_OLEH_NAMA: '',
      TANGGAL_KEPUTUSAN: '',
      TRANSAKSI_ID: '',
    };

    try {
      await setDoc(doc(db, 'withdrawals', pengajuanId), record);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `withdrawals/${pengajuanId}`);
    }

    await writeAuditLog(
      'CREATE_WITHDRAWAL',
      'PENARIKAN',
      pengajuanId,
      `Pengajuan penarikan ${student.NAMA_SISWA} sebesar Rp ${amount}`
    );
    return { withdrawal: { ...record, saldoSiswaSaatIni: balance } };
  },

  approveWithdrawal: async (
    pengajuanId: string,
    payload: { CATATAN_ADMIN?: string; SESI?: SessionType }
  ): Promise<{ withdrawal: PengajuanPenarikanRecord; transaction: TransaksiRecord }> => {
    const user = requireSignedInProfile();
    const fb = auth.currentUser!;
    const wdRef = doc(db, 'withdrawals', pengajuanId);
    let wdSnap;
    try {
      wdSnap = await getDoc(wdRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `withdrawals/${pengajuanId}`);
    }
    if (!wdSnap.exists()) throw new ApiError('Pengajuan penarikan tidak ditemukan.', 404);
    const wd = wdSnap.data() as PengajuanPenarikanRecord;
    if (wd.STATUS !== 'MENUNGGU') {
      throw new ApiError('Pengajuan penarikan ini sudah diproses sebelumnya.', 400);
    }

    const transactions = await fetchScopedTransactions(user);
    const currentSaldo = computeBalancesByStudent(transactions).get(wd.SISWA_ID)?.saldoAkhir || 0;
    if (wd.JUMLAH_PENARIKAN > currentSaldo) {
      throw new ApiError('Saldo siswa tidak mencukupi untuk menyetujui penarikan ini.', 400);
    }

    const now = nowISO();
    const trxId = generateId('TRX');
    const trxRecord: TransaksiRecord = {
      TRANSAKSI_ID: trxId,
      TIMESTAMP: now,
      TANGGAL_TRANSAKSI: getTodayJakarta(),
      SISWA_ID: wd.SISWA_ID,
      NAMA_SISWA: wd.NAMA_SISWA || '',
      KELAS_ID: wd.KELAS_ID || '',
      NAMA_KELAS: wd.NAMA_KELAS || '',
      JENIS_TRANSAKSI: 'PENARIKAN',
      TABUNGAN_WAJIB: 0,
      TABUNGAN_REGULER: 0,
      POTONGAN: 0,
      JUMLAH_PENARIKAN: wd.JUMLAH_PENARIKAN,
      TOTAL_KREDIT: 0,
      TOTAL_DEBIT: wd.JUMLAH_PENARIKAN,
      SALDO_DAMPAK: -wd.JUMLAH_PENARIKAN,
      KETERANGAN: `Penarikan disetujui: ${wd.ALASAN}`.slice(0, 300),
      PENGIMPUT_ID: fb.uid,
      PENGIMPUT_NAMA: user.NAMA_LENGKAP.slice(0, 120),
      SESI: payload.SESI === 'SIANG' ? 'SIANG' : 'PAGI',
      STATUS: 'AKTIF',
      REFERENSI_ID: pengajuanId,
      CREATED_AT: now,
      UPDATED_AT: now,
    };

    try {
      await setDoc(doc(db, 'transactions', trxId), trxRecord);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `transactions/${trxId}`);
    }

    const catatan = String(payload.CATATAN_ADMIN || 'Disetujui Admin').trim().slice(0, 300);
    const updatePayload = {
      STATUS: 'DISETUJUI' as const,
      CATATAN_ADMIN: catatan,
      DIPROSES_OLEH: fb.uid,
      DIPROSES_OLEH_NAMA: user.NAMA_LENGKAP.slice(0, 120),
      TANGGAL_KEPUTUSAN: now,
      TRANSAKSI_ID: trxId,
    };

    try {
      await updateDoc(wdRef, updatePayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `withdrawals/${pengajuanId}`);
    }

    await writeAuditLog(
      'APPROVE_WITHDRAWAL',
      'PENARIKAN',
      pengajuanId,
      `Menyetujui penarikan ${wd.NAMA_SISWA} Rp ${wd.JUMLAH_PENARIKAN} (${trxId})`
    );
    return {
      withdrawal: { ...wd, ...updatePayload },
      transaction: trxRecord,
    };
  },

  rejectWithdrawal: async (
    pengajuanId: string,
    CATATAN_ADMIN: string
  ): Promise<{ withdrawal: PengajuanPenarikanRecord }> => {
    const user = requireSignedInProfile();
    const fb = auth.currentUser!;
    const wdRef = doc(db, 'withdrawals', pengajuanId);
    let wdSnap;
    try {
      wdSnap = await getDoc(wdRef);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `withdrawals/${pengajuanId}`);
    }
    if (!wdSnap.exists()) throw new ApiError('Pengajuan penarikan tidak ditemukan.', 404);
    const wd = wdSnap.data() as PengajuanPenarikanRecord;
    if (wd.STATUS !== 'MENUNGGU') {
      throw new ApiError('Pengajuan penarikan ini sudah diproses sebelumnya.', 400);
    }

    const now = nowISO();
    const updatePayload = {
      STATUS: 'DITOLAK' as const,
      CATATAN_ADMIN: String(CATATAN_ADMIN || 'Ditolak oleh Admin').trim().slice(0, 300),
      DIPROSES_OLEH: fb.uid,
      DIPROSES_OLEH_NAMA: user.NAMA_LENGKAP.slice(0, 120),
      TANGGAL_KEPUTUSAN: now,
      TRANSAKSI_ID: '',
    };

    try {
      await updateDoc(wdRef, updatePayload);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `withdrawals/${pengajuanId}`);
    }

    await writeAuditLog('REJECT_WITHDRAWAL', 'PENARIKAN', pengajuanId, `Menolak penarikan ${wd.NAMA_SISWA}`);
    return { withdrawal: { ...wd, ...updatePayload } };
  },

  getUsers: async (): Promise<{
    users: SafeUser[];
    invites: UserInviteRecord[];
    orangTua: OrangTuaRecord[];
    relasi: RelasiOrangTuaRecord[];
  }> => {
    requireSignedInProfile();
    try {
      const [usersSnap, invitesSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(500))),
        getDocs(query(collection(db, 'userInvites'), limit(500))),
      ]);
      const users = usersSnap.docs
        .map((d) => toSafeUser(d.data()))
        .sort((a, b) => a.NAMA_LENGKAP.localeCompare(b.NAMA_LENGKAP, 'id'));
      const activeEmails = new Set(users.map((u) => normalizeEmail(u.EMAIL)));
      const invites = invitesSnap.docs
        .map((d) => d.data() as UserInviteRecord)
        .filter((inv) => !activeEmails.has(normalizeEmail(inv.EMAIL)))
        .sort((a, b) => b.CREATED_AT.localeCompare(a.CREATED_AT));

      return { users, invites, orangTua: [], relasi: [] };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'users');
    }
  },

  createUser: async (payload: {
    USERNAME?: string;
    PASSWORD?: string;
    NAMA_LENGKAP: string;
    ROLE: Role;
    EMAIL: string;
    NO_HP?: string;
    assignedClassIds?: string[];
    linkedStudents?: Array<{ siswaId: string; hubungan?: string }>;
  }): Promise<{ invite: UserInviteRecord }> => {
    requireSignedInProfile();
    const email = normalizeEmail(payload.EMAIL || '');
    if (!email || !email.includes('@')) {
      throw new ApiError('Alamat Email Google yang valid wajib diisi.', 400);
    }
    const nama = String(payload.NAMA_LENGKAP || '').trim();
    if (!nama) {
      throw new ApiError('Nama lengkap pengguna wajib diisi.', 400);
    }

    const inviteId = await computeInviteKey(email);
    const now = nowISO();
    const assignedClassIds = payload.ROLE === 'GURU' ? Array.from(new Set(payload.assignedClassIds || [])).slice(0, 20) : [];
    const linkedStudentIds =
      payload.ROLE === 'ORANG_TUA'
        ? Array.from(new Set((payload.linkedStudents || []).map((s) => s.siswaId))).slice(0, 20)
        : [];

    const invite: UserInviteRecord = {
      INVITE_ID: inviteId,
      EMAIL: email,
      USERNAME: (payload.USERNAME || sanitizeUsernameFromEmail(email)).trim().toLowerCase().slice(0, 120),
      NAMA_LENGKAP: nama.slice(0, 120),
      ROLE: payload.ROLE,
      STATUS: 'AKTIF',
      assignedClassIds,
      linkedStudentIds,
      CREATED_AT: now,
      UPDATED_AT: now,
    };

    try {
      await setDoc(doc(db, 'userInvites', inviteId), invite);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `userInvites/${inviteId}`);
    }

    // If this email already has an active /users/{uid} doc, immediately sync their role & scoping too
    try {
      const existingSnap = await getDocs(query(collection(db, 'users'), where('EMAIL', '==', email), limit(1)));
      if (!existingSnap.empty) {
        const target = existingSnap.docs[0];
        await updateDoc(target.ref, {
          NAMA_LENGKAP: invite.NAMA_LENGKAP,
          ROLE: invite.ROLE,
          STATUS: 'AKTIF',
          assignedClassIds,
          linkedStudentIds,
          UPDATED_AT: now,
        });
      }
    } catch {
      // Non-blocking sync
    }

    await writeAuditLog('INVITE_USER', 'PENGGUNA', inviteId, `Mengundang ${email} sebagai ${payload.ROLE}`);
    return { invite };
  },

  deleteUserInvite: async (inviteId: string): Promise<void> => {
    requireSignedInProfile();
    try {
      await deleteDoc(doc(db, 'userInvites', inviteId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `userInvites/${inviteId}`);
    }
    await writeAuditLog('DELETE_INVITE', 'PENGGUNA', inviteId, 'Menghapus undangan pengguna');
  },

  updateUser: async (
    userId: string,
    payload: {
      NAMA_LENGKAP?: string;
      EMAIL?: string;
      ROLE?: Role;
      STATUS?: AccountStatus;
      assignedClassIds?: string[];
      linkedStudents?: Array<{ siswaId: string; hubungan?: string }>;
    }
  ): Promise<{ user: SafeUser }> => {
    requireSignedInProfile();
    const ref = doc(db, 'users', userId);
    let snap;
    try {
      snap = await getDoc(ref);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${userId}`);
    }
    if (!snap.exists()) throw new ApiError('Pengguna tidak ditemukan.', 404);
    const existing = toSafeUser(snap.data());
    const now = nowISO();

    const nextRole = payload.ROLE || existing.ROLE;
    const updates: Record<string, unknown> = {
      NAMA_LENGKAP: payload.NAMA_LENGKAP?.trim() || existing.NAMA_LENGKAP,
      ROLE: nextRole,
      STATUS: payload.STATUS || existing.STATUS,
      UPDATED_AT: now,
    };
    if (payload.assignedClassIds !== undefined) {
      updates.assignedClassIds = payload.assignedClassIds.slice(0, 20);
    }
    if (payload.linkedStudents !== undefined) {
      updates.linkedStudentIds = payload.linkedStudents.map((s) => s.siswaId).slice(0, 20);
    }

    try {
      await updateDoc(ref, updates);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${userId}`);
    }

    const updated: SafeUser = {
      ...existing,
      NAMA_LENGKAP: String(updates.NAMA_LENGKAP),
      ROLE: nextRole,
      STATUS: (updates.STATUS as AccountStatus) || existing.STATUS,
      assignedClassIds: (updates.assignedClassIds as string[] | undefined) ?? existing.assignedClassIds,
      linkedStudentIds: (updates.linkedStudentIds as string[] | undefined) ?? existing.linkedStudentIds,
      UPDATED_AT: now,
    };

    await writeAuditLog('UPDATE_USER', 'PENGGUNA', userId, `Memperbarui akun ${existing.EMAIL} (${updated.ROLE} / ${updated.STATUS})`);
    return { user: updated };
  },

  getReports: async (params?: {
    kelasId?: string;
    siswaId?: string;
    month?: string;
    startDate?: string;
    endDate?: string;
  }): Promise<ReportsResponse> => {
    const user = requireSignedInProfile();
    const students = await fetchScopedStudents(user);
    const [classes, allTransactions] = await Promise.all([
      fetchScopedClasses(user, students),
      fetchScopedTransactions(user),
    ]);
    const classMap = new Map(classes.map((k) => [k.KELAS_ID, k.NAMA_KELAS]));
    const studentMap = new Map(students.map((s) => [s.SISWA_ID, s]));
    const totalBalances = computeBalancesByStudent(allTransactions);

    let active = allTransactions
      .filter((t) => t.STATUS === 'AKTIF')
      .map((t) => ({
        ...t,
        NAMA_SISWA: t.NAMA_SISWA || studentMap.get(t.SISWA_ID)?.NAMA_SISWA || t.SISWA_ID,
        NAMA_KELAS: t.NAMA_KELAS || classMap.get(t.KELAS_ID) || t.KELAS_ID,
      }));

    if (params?.kelasId) active = active.filter((t) => t.KELAS_ID === params.kelasId);
    if (params?.siswaId) active = active.filter((t) => t.SISWA_ID === params.siswaId);
    if (params?.month) active = active.filter((t) => (t.TANGGAL_TRANSAKSI || '').slice(5, 7) === params.month);
    if (params?.startDate) active = active.filter((t) => t.TANGGAL_TRANSAKSI >= params.startDate!);
    if (params?.endDate) active = active.filter((t) => t.TANGGAL_TRANSAKSI <= params.endDate!);

    // 1. Rekapan Harian
    const dailyMap = new Map<
      string,
      {
        tanggal: string;
        kelasId: string;
        namaKelas: string;
        wajib: number;
        reguler: number;
        potongan: number;
        penarikan: number;
        totalSetoran: number;
        jumlahTransaksi: number;
      }
    >();
    for (const t of active) {
      const key = `${t.TANGGAL_TRANSAKSI}::${t.KELAS_ID}`;
      const prev = dailyMap.get(key) || {
        tanggal: t.TANGGAL_TRANSAKSI,
        kelasId: t.KELAS_ID,
        namaKelas: t.NAMA_KELAS || t.KELAS_ID,
        wajib: 0,
        reguler: 0,
        potongan: 0,
        penarikan: 0,
        totalSetoran: 0,
        jumlahTransaksi: 0,
      };
      prev.wajib += Number(t.TABUNGAN_WAJIB || 0);
      prev.reguler += Number(t.TABUNGAN_REGULER || 0);
      prev.potongan += Number(t.POTONGAN || 0);
      prev.penarikan += Number(t.JUMLAH_PENARIKAN || 0);
      prev.totalSetoran += Number(t.SALDO_DAMPAK || 0);
      prev.jumlahTransaksi += 1;
      dailyMap.set(key, prev);
    }
    const rekapanHarian = Array.from(dailyMap.values()).sort((a, b) => {
      const d = b.tanggal.localeCompare(a.tanggal);
      return d !== 0 ? d : a.namaKelas.localeCompare(b.namaKelas, 'id');
    });

    // 2. Data Urut Tanggal
    const dataUrutTanggal = [...active].sort((a, b) => {
      const d = a.TANGGAL_TRANSAKSI.localeCompare(b.TANGGAL_TRANSAKSI);
      return d !== 0 ? d : (a.TIMESTAMP || a.CREATED_AT).localeCompare(b.TIMESTAMP || b.CREATED_AT);
    });

    // 3. Rekapan Bulanan
    const monthlyMap = new Map<
      string,
      {
        bulanKey: string;
        bulan: string;
        wajib: number;
        reguler: number;
        potongan: number;
        penarikan: number;
        sesiPagi: number;
        sesiSiang: number;
        neto: number;
        jumlahTransaksi: number;
      }
    >();
    for (const m of ACADEMIC_MONTHS) {
      monthlyMap.set(m.key, {
        bulanKey: m.key,
        bulan: m.label,
        wajib: 0,
        reguler: 0,
        potongan: 0,
        penarikan: 0,
        sesiPagi: 0,
        sesiSiang: 0,
        neto: 0,
        jumlahTransaksi: 0,
      });
    }
    for (const t of active) {
      const mKey = (t.TANGGAL_TRANSAKSI || '').slice(5, 7);
      const bucket = monthlyMap.get(mKey);
      if (bucket) {
        bucket.wajib += Number(t.TABUNGAN_WAJIB || 0);
        bucket.reguler += Number(t.TABUNGAN_REGULER || 0);
        bucket.potongan += Number(t.POTONGAN || 0);
        bucket.penarikan += Number(t.JUMLAH_PENARIKAN || 0);
        if (t.SESI === 'SIANG') bucket.sesiSiang += Number(t.TOTAL_KREDIT || 0);
        else bucket.sesiPagi += Number(t.TOTAL_KREDIT || 0);
        bucket.neto += Number(t.SALDO_DAMPAK || 0);
        bucket.jumlahTransaksi += 1;
      }
    }

    // 4. Rekapan Siswa Bulanan
    const scopedStudents = students.filter((s) => {
      if (params?.kelasId && s.KELAS_ID !== params.kelasId) return false;
      if (params?.siswaId && s.SISWA_ID !== params.siswaId) return false;
      return true;
    });

    const rekapanSiswaBulanan = scopedStudents
      .map((s) => {
        const perBulan: Record<
          string,
          { wajib: number; reguler: number; potongan: number; penarikan: number; neto: number }
        > = {};
        let totalWajib = 0;
        let totalReguler = 0;
        let totalPotongan = 0;
        let totalPenarikan = 0;

        for (const t of active) {
          if (t.SISWA_ID !== s.SISWA_ID) continue;
          const mKey = (t.TANGGAL_TRANSAKSI || '').slice(5, 7);
          const b = perBulan[mKey] || { wajib: 0, reguler: 0, potongan: 0, penarikan: 0, neto: 0 };
          b.wajib += Number(t.TABUNGAN_WAJIB || 0);
          b.reguler += Number(t.TABUNGAN_REGULER || 0);
          b.potongan += Number(t.POTONGAN || 0);
          b.penarikan += Number(t.JUMLAH_PENARIKAN || 0);
          b.neto += Number(t.SALDO_DAMPAK || 0);
          perBulan[mKey] = b;

          totalWajib += Number(t.TABUNGAN_WAJIB || 0);
          totalReguler += Number(t.TABUNGAN_REGULER || 0);
          totalPotongan += Number(t.POTONGAN || 0);
          totalPenarikan += Number(t.JUMLAH_PENARIKAN || 0);
        }

        const totalPeriode = totalWajib + totalReguler - totalPotongan - totalPenarikan;
        return {
          siswaId: s.SISWA_ID,
          namaSiswa: s.NAMA_SISWA,
          kelasId: s.KELAS_ID,
          namaKelas: classMap.get(s.KELAS_ID) || s.KELAS_ID,
          perBulan,
          totalWajib,
          totalReguler,
          totalPotongan,
          totalPenarikan,
          totalPeriode,
          saldoAkhir: totalBalances.get(s.SISWA_ID)?.saldoAkhir ?? 0,
        };
      })
      .sort((a, b) => {
        const c = a.namaKelas.localeCompare(b.namaKelas, 'id');
        return c !== 0 ? c : a.namaSiswa.localeCompare(b.namaSiswa, 'id');
      });

    return {
      rekapanHarian,
      dataUrutTanggal,
      rekapanBulanan: Array.from(monthlyMap.values()),
      rekapanSiswaBulanan,
    };
  },

  commitMigration: async (payload: {
    rows: Array<{
      timestamp: string;
      kelas: string;
      namaSiswa: string;
      tanggalTransaksi: string;
      tabunganWajib: number;
      tabunganReguler: number;
      potongan: number;
      keterangan: string;
      pengimput: string;
      sesi: SessionType;
      fingerprint: string;
    }>;
    autoCreateUnmatched: boolean;
    sourceFileName: string;
  }): Promise<{
    importedTransactions: number;
    createdStudents: number;
    skippedDuplicates: number;
    unmatchedRows: number;
    totalWajibImported: number;
    totalRegulerImported: number;
    totalPotonganImported: number;
    totalNetoImported: number;
  }> => {
    const user = requireSignedInProfile();
    const fb = auth.currentUser!;
    const [classes, existingStudents, existingTransactions] = await Promise.all([
      fetchScopedClasses(user),
      fetchScopedStudents(user),
      fetchScopedTransactions(user),
    ]);

    const classMap = new Map(classes.map((k) => [k.KELAS_ID, k.NAMA_KELAS]));
    const studentLookup = new Map<string, SiswaRecord>();
    for (const s of existingStudents) {
      studentLookup.set(`${s.KELAS_ID}::${normalizePersonName(s.NAMA_SISWA)}`, s);
    }
    const existingFingerprints = new Set(existingTransactions.map((t) => t.REFERENSI_ID).filter(Boolean));

    const now = nowISO();
    const studentOps: Array<{ id: string; data: SiswaRecord }> = [];
    const trxOps: Array<{ id: string; data: TransaksiRecord }> = [];

    let importedTransactions = 0;
    let createdStudents = 0;
    let skippedDuplicates = 0;
    let unmatchedRows = 0;
    let totalWajibImported = 0;
    let totalRegulerImported = 0;
    let totalPotonganImported = 0;
    let totalNetoImported = 0;

    for (const row of payload.rows) {
      const fp = String(row.fingerprint || '').slice(0, 128);
      if (fp && existingFingerprints.has(fp)) {
        skippedDuplicates += 1;
        continue;
      }

      const kelasId = resolveClassId(row.kelas, classes);
      const cleanName = String(row.namaSiswa || '').trim();
      if (!kelasId || !cleanName) {
        unmatchedRows += 1;
        continue;
      }

      const key = `${kelasId}::${normalizePersonName(cleanName)}`;
      let student = studentLookup.get(key);
      if (!student) {
        if (!payload.autoCreateUnmatched) {
          unmatchedRows += 1;
          continue;
        }
        const siswaId = generateId('SIS');
        student = {
          SISWA_ID: siswaId,
          NIS: '',
          NISN: '',
          NAMA_SISWA: cleanName.slice(0, 120),
          KELAS_ID: kelasId,
          NAMA_AYAH: '',
          NAMA_IBU: '',
          NO_HP_ORANG_TUA: '',
          STATUS: 'AKTIF',
          CREATED_AT: now,
          UPDATED_AT: now,
        };
        studentLookup.set(key, student);
        studentOps.push({ id: siswaId, data: student });
        createdStudents += 1;
      }

      const wajib = Math.max(0, Math.round(Number(row.tabunganWajib || 0)));
      const reguler = Math.max(0, Math.round(Number(row.tabunganReguler || 0)));
      const potongan = Math.max(0, Math.round(Number(row.potongan || 0)));
      const totalKredit = wajib + reguler;
      const totalDebit = potongan;
      const saldoDampak = totalKredit - totalDebit;

      const trxId = generateId('MIG');
      const trxDate = /^\d{4}-\d{2}-\d{2}$/.test(row.tanggalTransaksi)
        ? row.tanggalTransaksi
        : getTodayJakarta();

      const trx: TransaksiRecord = {
        TRANSAKSI_ID: trxId,
        TIMESTAMP: (row.timestamp || now).slice(0, 64),
        TANGGAL_TRANSAKSI: trxDate,
        SISWA_ID: student.SISWA_ID,
        NAMA_SISWA: student.NAMA_SISWA,
        KELAS_ID: kelasId,
        NAMA_KELAS: classMap.get(kelasId) || kelasId,
        JENIS_TRANSAKSI: 'SETORAN',
        TABUNGAN_WAJIB: wajib,
        TABUNGAN_REGULER: reguler,
        POTONGAN: potongan,
        JUMLAH_PENARIKAN: 0,
        TOTAL_KREDIT: totalKredit,
        TOTAL_DEBIT: totalDebit,
        SALDO_DAMPAK: saldoDampak,
        KETERANGAN: String(row.keterangan || `Migrasi: ${payload.sourceFileName}`).slice(0, 300),
        PENGIMPUT_ID: fb.uid,
        PENGIMPUT_NAMA: String(row.pengimput || user.NAMA_LENGKAP).slice(0, 120),
        SESI: row.sesi === 'SIANG' ? 'SIANG' : 'PAGI',
        STATUS: 'AKTIF',
        REFERENSI_ID: fp,
        CREATED_AT: now,
        UPDATED_AT: now,
      };
      if (fp) existingFingerprints.add(fp);
      trxOps.push({ id: trxId, data: trx });

      importedTransactions += 1;
      totalWajibImported += wajib;
      totalRegulerImported += reguler;
      totalPotonganImported += potongan;
      totalNetoImported += saldoDampak;
    }

    // Commit students FIRST so transaction rules `exists(/students/...)` succeed
    for (let i = 0; i < studentOps.length; i += 400) {
      const batch = writeBatch(db);
      for (const s of studentOps.slice(i, i + 400)) {
        batch.set(doc(db, 'students', s.id), s.data);
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'students');
      }
    }

    for (let i = 0; i < trxOps.length; i += 400) {
      const batch = writeBatch(db);
      for (const t of trxOps.slice(i, i + 400)) {
        batch.set(doc(db, 'transactions', t.id), t.data);
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'transactions');
      }
    }

    await writeAuditLog(
      'COMMIT_MIGRATION',
      'MIGRASI',
      payload.sourceFileName.slice(0, 128),
      `Impor ${importedTransactions} transaksi, ${createdStudents} siswa baru, ${skippedDuplicates} duplikat dilewati`
    );

    return {
      importedTransactions,
      createdStudents,
      skippedDuplicates,
      unmatchedRows,
      totalWajibImported,
      totalRegulerImported,
      totalPotonganImported,
      totalNetoImported,
    };
  },

  buildFullSnapshot: async (): Promise<GasSyncPayload['snapshot']> => {
    const user = requireSignedInProfile();
    const [usersRes, classes, students, transactions, withdrawals, settingsRes, auditRes] = await Promise.all([
      api.getUsers(),
      fetchScopedClasses(user),
      fetchScopedStudents(user),
      fetchScopedTransactions(user),
      fetchScopedWithdrawals(user),
      api.getSettings(),
      api.getAuditLogs(),
    ]);

    const orangTuaRows: Array<Record<string, unknown>> = [];
    const relasiRows: Array<Record<string, unknown>> = [];
    for (const u of usersRes.users) {
      if (u.ROLE === 'ORANG_TUA') {
        orangTuaRows.push({
          ORANG_TUA_ID: u.USER_ID,
          USER_ID: u.USER_ID,
          NAMA_ORANG_TUA: u.NAMA_LENGKAP,
          EMAIL: u.EMAIL,
          STATUS: u.STATUS,
          CREATED_AT: u.CREATED_AT,
        });
        for (const sid of u.linkedStudentIds || []) {
          relasiRows.push({
            RELASI_ID: `${u.USER_ID}_${sid}`,
            ORANG_TUA_ID: u.USER_ID,
            SISWA_ID: sid,
            HUBUNGAN: 'Orang Tua / Wali',
            STATUS: u.STATUS,
          });
        }
      }
    }

    const pengaturanRows = Object.entries(settingsRes.settings)
      .filter(([key]) => key !== 'LOGO_SEKOLAH' && key !== 'GAS_SYNC_TOKEN')
      .map(([k, v]) => ({
        SETTING_KEY: k,
        SETTING_VALUE: String(v ?? ''),
        KETERANGAN: 'Pengaturan SITAB',
      }));

    return {
      USERS: usersRes.users as unknown as Array<Record<string, unknown>>,
      SISWA: students as unknown as Array<Record<string, unknown>>,
      KELAS: sortClasses(classes) as unknown as Array<Record<string, unknown>>,
      ORANG_TUA: orangTuaRows,
      RELASI_ORANG_TUA: relasiRows,
      TRANSAKSI: transactions as unknown as Array<Record<string, unknown>>,
      PENGAJUAN_PENARIKAN: withdrawals as unknown as Array<Record<string, unknown>>,
      PENGATURAN: pengaturanRows,
      AUDIT_LOG: auditRes.logs as unknown as Array<Record<string, unknown>>,
    };
  },

  syncToGoogleSheets: async (options?: {
    gasWebAppUrl?: string;
    syncToken?: string;
    saveDriveBackup?: boolean;
  }): Promise<GasSyncResult> => {
    requireSignedInProfile();
    const settings = (await api.getSettings()).settings;
    const url = (options?.gasWebAppUrl ?? settings.GAS_WEBAPP_URL ?? '').trim();
    const syncToken = (options?.syncToken ?? settings.GAS_SYNC_TOKEN ?? '').trim();
    const snapshot = await api.buildFullSnapshot();

    const result = await postSnapshotToGoogleAppsScript(url, {
      syncToken: syncToken || undefined,
      saveDriveBackup: options?.saveDriveBackup !== false,
      snapshot,
    });

    const syncedAt = result.syncedAt || nowISO();
    await api.updateSettings({
      GAS_WEBAPP_URL: url,
      GAS_SYNC_TOKEN: syncToken,
      LAST_GAS_SYNC_AT: syncedAt,
    });
    await writeAuditLog(
      'SYNC_GOOGLE_SHEETS',
      'BACKUP',
      'GAS',
      `Sinkronisasi ke Google Spreadsheet (${snapshot.SISWA.length} siswa, ${snapshot.TRANSAKSI.length} transaksi)`
    );
    return result;
  },

  getBackups: async (): Promise<{ backups: BackupRecord[] }> => {
    requireSignedInProfile();
    try {
      const snap = await getDocs(query(collection(db, 'backups'), limit(100)));
      const backups = snap.docs
        .map((d) => d.data() as BackupRecord)
        .sort((a, b) => b.CREATED_AT.localeCompare(a.CREATED_AT));
      return { backups };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'backups');
    }
  },

  createBackup: async (keterangan: string): Promise<{ backup: BackupRecord }> => {
    const user = requireSignedInProfile();
    const snapshot = await api.buildFullSnapshot();
    const jsonText = JSON.stringify(snapshot, null, 2);
    const sizeBytes = new Blob([jsonText]).size;
    const backupId = generateId('BKP');
    const now = nowISO();

    const record: BackupRecord = {
      BACKUP_ID: backupId,
      CREATED_AT: now,
      CREATED_BY: user.USERNAME || user.NAMA_LENGKAP,
      TYPE: 'MANUAL',
      TOTAL_SISWA: snapshot.SISWA.length,
      TOTAL_TRANSAKSI: snapshot.TRANSAKSI.length,
      FILE_SIZE_BYTES: sizeBytes,
      KETERANGAN: String(keterangan || 'Backup manual oleh Admin').trim().slice(0, 300),
    };

    try {
      await setDoc(doc(db, 'backups', backupId), record);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `backups/${backupId}`);
    }

    // Trigger immediate download of JSON archive to Admin's device
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${backupId}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    await writeAuditLog(
      'CREATE_BACKUP',
      'BACKUP',
      backupId,
      `Membuat backup JSON (${record.TOTAL_SISWA} siswa, ${record.TOTAL_TRANSAKSI} transaksi)`
    );
    return { backup: record };
  },

  downloadBackup: async (backupId: string): Promise<void> => {
    const snapshot = await api.buildFullSnapshot();
    const jsonText = JSON.stringify(snapshot, null, 2);
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${backupId || 'SITAB-SNAPSHOT'}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  restoreBackupFromJson: async (
    jsonText: string
  ): Promise<{ ok: boolean; studentsRestored: number; transactionsRestored: number }> => {
    requireSignedInProfile();
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(jsonText) as Record<string, unknown>;
    } catch {
      throw new ApiError('File backup JSON tidak valid atau rusak.', 400);
    }

    const classes = Array.isArray(parsed.KELAS) ? (parsed.KELAS as KelasRecord[]) : [];
    const students = Array.isArray(parsed.SISWA) ? (parsed.SISWA as SiswaRecord[]) : [];
    const transactions = Array.isArray(parsed.TRANSAKSI) ? (parsed.TRANSAKSI as TransaksiRecord[]) : [];
    const now = nowISO();

    // Restore classes first
    for (let i = 0; i < classes.length; i += 400) {
      const batch = writeBatch(db);
      for (const k of classes.slice(i, i + 400)) {
        if (!k.KELAS_ID) continue;
        batch.set(doc(db, 'classes', k.KELAS_ID), {
          KELAS_ID: k.KELAS_ID,
          NAMA_KELAS: String(k.NAMA_KELAS || k.KELAS_ID).slice(0, 60),
          TINGKAT: Number(k.TINGKAT || 1),
          WALI_KELAS_ID: String(k.WALI_KELAS_ID || '').slice(0, 128),
          WALI_KELAS_NAMA: String(k.WALI_KELAS_NAMA || '').slice(0, 120),
          STATUS: k.STATUS === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF',
        });
      }
      await batch.commit();
    }

    // Restore students + parentLinks
    const studentAndLinkOps: Array<{ col: string; id: string; data: Record<string, unknown> }> = [];
    for (const s of students) {
      if (!s.SISWA_ID || !s.KELAS_ID || !s.NAMA_SISWA) continue;
      const cleanStudent: SiswaRecord = {
        SISWA_ID: s.SISWA_ID,
        NIS: String(s.NIS || '').trim().slice(0, 40),
        NISN: String(s.NISN || '').trim().slice(0, 40),
        NAMA_SISWA: String(s.NAMA_SISWA).trim().slice(0, 120),
        KELAS_ID: s.KELAS_ID,
        NAMA_AYAH: String(s.NAMA_AYAH || '').slice(0, 120),
        NAMA_IBU: String(s.NAMA_IBU || '').slice(0, 120),
        NO_HP_ORANG_TUA: String(s.NO_HP_ORANG_TUA || '').slice(0, 40),
        STATUS: s.STATUS === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF',
        CREATED_AT: String(s.CREATED_AT || now),
        UPDATED_AT: now,
      };
      studentAndLinkOps.push({
        col: 'students',
        id: cleanStudent.SISWA_ID,
        data: cleanStudent as unknown as Record<string, unknown>,
      });
      if (cleanStudent.NIS) {
        const claimKey = await computeParentClaimKey(cleanStudent.NIS, cleanStudent.NAMA_SISWA);
        studentAndLinkOps.push({
          col: 'parentLinks',
          id: claimKey,
          data: {
            claimKey,
            siswaId: cleanStudent.SISWA_ID,
            kelasId: cleanStudent.KELAS_ID,
            namaSiswa: cleanStudent.NAMA_SISWA,
            nis: cleanStudent.NIS,
            status: cleanStudent.STATUS,
            updatedAt: now,
          },
        });
      }
    }
    for (let i = 0; i < studentAndLinkOps.length; i += 400) {
      const batch = writeBatch(db);
      for (const op of studentAndLinkOps.slice(i, i + 400)) {
        batch.set(doc(db, op.col, op.id), op.data);
      }
      await batch.commit();
    }

    // Restore missing transactions (existing active transactions are preserved to respect append-only audit rules)
    const fb = auth.currentUser!;
    const existingTrxSnap = await getDocs(query(collection(db, 'transactions'), limit(5000)));
    const existingTrxIds = new Set(existingTrxSnap.docs.map((d) => d.id));
    const missingTransactions = transactions.filter((t) => t.TRANSAKSI_ID && !existingTrxIds.has(t.TRANSAKSI_ID));

    for (let i = 0; i < missingTransactions.length; i += 400) {
      const batch = writeBatch(db);
      for (const t of missingTransactions.slice(i, i + 400)) {
        if (!t.TRANSAKSI_ID || !t.SISWA_ID || !t.KELAS_ID) continue;
        const wajib = Math.max(0, Math.round(Number(t.TABUNGAN_WAJIB || 0)));
        const reguler = Math.max(0, Math.round(Number(t.TABUNGAN_REGULER || 0)));
        const potongan = Math.max(0, Math.round(Number(t.POTONGAN || 0)));
        const penarikan = Math.max(0, Math.round(Number(t.JUMLAH_PENARIKAN || 0)));
        const totalKredit = wajib + reguler;
        const totalDebit = potongan + penarikan;
        const saldoDampak = totalKredit - totalDebit;
        const cleanTrx: TransaksiRecord = {
          TRANSAKSI_ID: t.TRANSAKSI_ID,
          TIMESTAMP: String(t.TIMESTAMP || now).slice(0, 64),
          TANGGAL_TRANSAKSI: /^\d{4}-\d{2}-\d{2}$/.test(String(t.TANGGAL_TRANSAKSI || ''))
            ? t.TANGGAL_TRANSAKSI
            : getTodayJakarta(),
          SISWA_ID: t.SISWA_ID,
          NAMA_SISWA: String(t.NAMA_SISWA || '').slice(0, 120),
          KELAS_ID: t.KELAS_ID,
          NAMA_KELAS: String(t.NAMA_KELAS || '').slice(0, 60),
          JENIS_TRANSAKSI: t.JENIS_TRANSAKSI === 'PENARIKAN' ? 'PENARIKAN' : 'SETORAN',
          TABUNGAN_WAJIB: wajib,
          TABUNGAN_REGULER: reguler,
          POTONGAN: potongan,
          JUMLAH_PENARIKAN: penarikan,
          TOTAL_KREDIT: totalKredit,
          TOTAL_DEBIT: totalDebit,
          SALDO_DAMPAK: saldoDampak,
          KETERANGAN: String(t.KETERANGAN || '').slice(0, 300),
          PENGIMPUT_ID: fb.uid,
          PENGIMPUT_NAMA: String(t.PENGIMPUT_NAMA || '').slice(0, 120),
          SESI: t.SESI === 'SIANG' ? 'SIANG' : 'PAGI',
          STATUS: 'AKTIF',
          REFERENSI_ID: String(t.REFERENSI_ID || '').slice(0, 128),
          CREATED_AT: String(t.CREATED_AT || now).slice(0, 64),
          UPDATED_AT: now,
        };
        batch.set(doc(db, 'transactions', cleanTrx.TRANSAKSI_ID), cleanTrx);
      }
      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'transactions');
      }
    }

    await writeAuditLog(
      'RESTORE_BACKUP',
      'BACKUP',
      'JSON_RESTORE',
      `Pemulihan JSON (${students.length} siswa, ${missingTransactions.length} transaksi dipulihkan)`
    );
    return {
      ok: true,
      studentsRestored: students.length,
      transactionsRestored: missingTransactions.length,
    };
  },

  getAuditLogs: async (params?: { modul?: string; search?: string }): Promise<{ logs: AuditLogRecord[] }> => {
    requireSignedInProfile();
    try {
      const snap = await getDocs(query(collection(db, 'auditLogs'), limit(500)));
      let logs = snap.docs
        .map((d) => d.data() as AuditLogRecord)
        .sort((a, b) => b.TIMESTAMP.localeCompare(a.TIMESTAMP));

      if (params?.modul) {
        logs = logs.filter((l) => l.MODUL === params.modul);
      }
      if (params?.search && params.search.trim()) {
        const q = params.search.trim().toLowerCase();
        logs = logs.filter(
          (l) =>
            l.USERNAME.toLowerCase().includes(q) ||
            l.AKTIVITAS.toLowerCase().includes(q) ||
            l.KETERANGAN.toLowerCase().includes(q) ||
            l.REFERENSI.toLowerCase().includes(q)
        );
      }
      return { logs };
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'auditLogs');
    }
  },
};
