import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type {
  AccountStatus,
  AuditLogRecord,
  BackupRecord,
  KelasRecord,
  OrangTuaRecord,
  PengajuanPenarikanRecord,
  PengaturanMap,
  RelasiOrangTuaRecord,
  Role,
  SafeUser,
  SiswaRecord,
  StudentBalanceSummary,
  TransaksiRecord,
} from '../src/types/index.ts';

export interface StoredUser extends SafeUser {
  PASSWORD_HASH: string;
  SALT: string;
}

export interface SessionRecord {
  token: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
  parentStudentId?: string;
}

export interface DatabaseSchema {
  USERS: StoredUser[];
  SISWA: SiswaRecord[];
  KELAS: KelasRecord[];
  ORANG_TUA: OrangTuaRecord[];
  RELASI_ORANG_TUA: RelasiOrangTuaRecord[];
  TRANSAKSI: TransaksiRecord[];
  PENGAJUAN_PENARIKAN: PengajuanPenarikanRecord[];
  PENGATURAN: PengaturanMap;
  AUDIT_LOG: AuditLogRecord[];
  BACKUP_LOG: BackupRecord[];
}

function resolveDataDir(): string {
  if (process.env.SITAB_DATA_DIR) {
    return path.resolve(process.env.SITAB_DATA_DIR);
  }
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    return path.join(os.tmpdir(), 'sitab-data');
  }
  const localDir = path.resolve(process.cwd(), 'data');
  try {
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true });
    }
    fs.accessSync(localDir, fs.constants.W_OK);
    return localDir;
  } catch {
    return path.join(os.tmpdir(), 'sitab-data');
  }
}

export const DATA_DIR = resolveDataDir();
export const DB_FILE = path.resolve(DATA_DIR, 'sitab-database.json');
export const BACKUP_DIR = path.resolve(DATA_DIR, 'backups');
const SESSION_SECRET_FILE = path.resolve(DATA_DIR, '.session-secret');

let cachedSessionSecret: string | null = null;

export function getOrCreateSessionSecret(): string {
  const envSecret = (process.env.SITAB_SESSION_SECRET || '').trim();
  if (envSecret.length >= 16) {
    return envSecret;
  }
  if (cachedSessionSecret) {
    return cachedSessionSecret;
  }
  try {
    ensureStorageDirs();
    if (fs.existsSync(SESSION_SECRET_FILE)) {
      const stored = fs.readFileSync(SESSION_SECRET_FILE, 'utf-8').trim();
      if (stored.length >= 32) {
        cachedSessionSecret = stored;
        return stored;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SESSION_SECRET_FILE, generated, { encoding: 'utf-8', mode: 0o600 });
    cachedSessionSecret = generated;
    return generated;
  } catch {
    cachedSessionSecret = crypto.randomBytes(32).toString('hex');
    return cachedSessionSecret;
  }
}

export function nowJakartaISO(): string {
  return new Date().toISOString();
}

export function todayJakarta(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function generateId(prefix: string): string {
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  const ts = Date.now().toString(36).toUpperCase();
  return `${prefix}-${ts}-${rand}`;
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  if (!expectedHash || !salt) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function sanitizeUser(user: StoredUser, db?: DatabaseSchema): SafeUser {
  const safe: SafeUser = {
    USER_ID: user.USER_ID,
    USERNAME: user.USERNAME,
    NAMA_LENGKAP: user.NAMA_LENGKAP,
    ROLE: user.ROLE,
    STATUS: user.STATUS,
    EMAIL: user.EMAIL,
    TERAKHIR_LOGIN: user.TERAKHIR_LOGIN,
    CREATED_AT: user.CREATED_AT,
    UPDATED_AT: user.UPDATED_AT,
    MUST_CHANGE_PASSWORD: user.MUST_CHANGE_PASSWORD,
  };
  if (db) {
    if (user.ROLE === 'GURU') {
      safe.assignedClassIds = db.KELAS.filter((k) => k.WALI_KELAS_ID === user.USER_ID).map((k) => k.KELAS_ID);
    }
    if (user.ROLE === 'ORANG_TUA') {
      if (user.USER_ID.startsWith('WALI-') && Array.isArray(user.linkedStudentIds)) {
        safe.linkedStudentIds = [...user.linkedStudentIds];
      } else {
        const parent = db.ORANG_TUA.find((o) => o.USER_ID === user.USER_ID);
        if (parent) {
          safe.linkedStudentIds = db.RELASI_ORANG_TUA.filter(
            (r) => r.ORANG_TUA_ID === parent.ORANG_TUA_ID && r.STATUS === 'AKTIF'
          ).map((r) => r.SISWA_ID);
        } else {
          safe.linkedStudentIds = [];
        }
      }
    }
  }
  return safe;
}

const INITIAL_CLASSES: KelasRecord[] = [
  { KELAS_ID: 'KLS-1A', NAMA_KELAS: 'KELAS 1A', TINGKAT: 1, WALI_KELAS_ID: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-1B', NAMA_KELAS: 'KELAS 1B', TINGKAT: 1, WALI_KELAS_ID: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-2A', NAMA_KELAS: 'KELAS 2A', TINGKAT: 2, WALI_KELAS_ID: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-2B', NAMA_KELAS: 'KELAS 2B', TINGKAT: 2, WALI_KELAS_ID: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-3', NAMA_KELAS: 'KELAS 3', TINGKAT: 3, WALI_KELAS_ID: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-4', NAMA_KELAS: 'KELAS 4', TINGKAT: 4, WALI_KELAS_ID: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-5A', NAMA_KELAS: 'KELAS 5A', TINGKAT: 5, WALI_KELAS_ID: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-5B', NAMA_KELAS: 'KELAS 5B', TINGKAT: 5, WALI_KELAS_ID: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-6A', NAMA_KELAS: 'KELAS 6A', TINGKAT: 6, WALI_KELAS_ID: '', STATUS: 'AKTIF' },
  { KELAS_ID: 'KLS-6B', NAMA_KELAS: 'KELAS 6B', TINGKAT: 6, WALI_KELAS_ID: '', STATUS: 'AKTIF' },
];

const INITIAL_SETTINGS: PengaturanMap = {
  NAMA_SEKOLAH: 'MI Muslimat NU',
  ALAMAT_SEKOLAH: 'Jl. Pendidikan Islam No. 12, Indonesia',
  KEPALA_SEKOLAH: 'Hj. Siti Aminah, S.Pd.I',
  TAHUN_PELAJARAN: '2026/2027',
  NOMINAL_TABUNGAN_WAJIB: '2000',
  JAM_SESI_PAGI: '07:00 - 10:30 WIB',
  JAM_SESI_SIANG: '10:31 - 14:30 WIB',
  GAS_WEBAPP_URL: '',
  LOGO_SEKOLAH: '',
};

function createEmptyDatabase(): DatabaseSchema {
  return {
    USERS: [],
    SISWA: [],
    KELAS: INITIAL_CLASSES.map((k) => ({ ...k })),
    ORANG_TUA: [],
    RELASI_ORANG_TUA: [],
    TRANSAKSI: [],
    PENGAJUAN_PENARIKAN: [],
    PENGATURAN: { ...INITIAL_SETTINGS },
    AUDIT_LOG: [],
    BACKUP_LOG: [],
  };
}

function ensureStorageDirs(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }
}

export function loadDatabase(): DatabaseSchema {
  ensureStorageDirs();
  if (!fs.existsSync(DB_FILE)) {
    const fresh = createEmptyDatabase();
    saveDatabase(fresh);
    return fresh;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    return {
      USERS: Array.isArray(parsed.USERS) ? parsed.USERS : [],
      SISWA: Array.isArray(parsed.SISWA) ? parsed.SISWA : [],
      KELAS: Array.isArray(parsed.KELAS) && parsed.KELAS.length > 0 ? parsed.KELAS : INITIAL_CLASSES.map((k) => ({ ...k })),
      ORANG_TUA: Array.isArray(parsed.ORANG_TUA) ? parsed.ORANG_TUA : [],
      RELASI_ORANG_TUA: Array.isArray(parsed.RELASI_ORANG_TUA) ? parsed.RELASI_ORANG_TUA : [],
      TRANSAKSI: Array.isArray(parsed.TRANSAKSI) ? parsed.TRANSAKSI : [],
      PENGAJUAN_PENARIKAN: Array.isArray(parsed.PENGAJUAN_PENARIKAN) ? parsed.PENGAJUAN_PENARIKAN : [],
      PENGATURAN: { ...INITIAL_SETTINGS, ...(parsed.PENGATURAN || {}) },
      AUDIT_LOG: Array.isArray(parsed.AUDIT_LOG) ? parsed.AUDIT_LOG : [],
      BACKUP_LOG: Array.isArray(parsed.BACKUP_LOG) ? parsed.BACKUP_LOG : [],
    };
  } catch {
    const fresh = createEmptyDatabase();
    saveDatabase(fresh);
    return fresh;
  }
}

export function saveDatabase(db: DatabaseSchema): void {
  ensureStorageDirs();
  const tempFile = path.resolve(DATA_DIR, `sitab-database.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tempFile, JSON.stringify(db, null, 2), 'utf-8');
  fs.renameSync(tempFile, DB_FILE);
}

// Async Mutex Lock mirroring Google Apps Script LockService.getScriptLock()
let lockChain: Promise<unknown> = Promise.resolve();

export async function withDbLock<T>(fn: (db: DatabaseSchema) => Promise<T> | T): Promise<T> {
  const run = lockChain.then(async () => {
    const db = loadDatabase();
    return await fn(db);
  });
  lockChain = run.catch(() => undefined);
  return run;
}

export function appendAuditLog(
  db: DatabaseSchema,
  actor: { userId: string; username: string },
  aktivitas: string,
  modul: string,
  referensi: string,
  keterangan: string
): void {
  db.AUDIT_LOG.unshift({
    LOG_ID: generateId('LOG'),
    TIMESTAMP: nowJakartaISO(),
    USER_ID: actor.userId,
    USERNAME: actor.username,
    AKTIVITAS: aktivitas,
    MODUL: modul,
    REFERENSI: referensi,
    KETERANGAN: keterangan,
  });
  if (db.AUDIT_LOG.length > 5000) {
    db.AUDIT_LOG.length = 5000;
  }
}

/**
 * Exact Balance Formula (Section 8):
 * SALDO AKHIR = TOTAL TABUNGAN WAJIB + TOTAL TABUNGAN REGULER - TOTAL POTONGAN - TOTAL PENARIKAN DISETUJUI
 * Cancelled (BATAL) transactions and PENDING/REJECTED withdrawal requests are NEVER counted.
 */
export function computeStudentBalance(db: DatabaseSchema, siswaId: string): StudentBalanceSummary {
  let totalWajib = 0;
  let totalReguler = 0;
  let totalPotongan = 0;
  let totalPenarikan = 0;
  let jumlahTransaksi = 0;

  for (const tx of db.TRANSAKSI) {
    if (tx.SISWA_ID !== siswaId || tx.STATUS !== 'AKTIF') continue;
    jumlahTransaksi += 1;
    if (tx.JENIS_TRANSAKSI === 'SETORAN') {
      totalWajib += Number(tx.TABUNGAN_WAJIB) || 0;
      totalReguler += Number(tx.TABUNGAN_REGULER) || 0;
      totalPotongan += Number(tx.POTONGAN) || 0;
    } else if (tx.JENIS_TRANSAKSI === 'PENARIKAN') {
      totalPenarikan += Number(tx.JUMLAH_PENARIKAN) || 0;
    }
  }

  const saldoAkhir = totalWajib + totalReguler - totalPotongan - totalPenarikan;
  return {
    totalWajib,
    totalReguler,
    totalPotongan,
    totalPenarikan,
    saldoAkhir,
    jumlahTransaksi,
  };
}

export function getAccessibleStudentIds(db: DatabaseSchema, user: StoredUser): Set<string> | null {
  if (user.ROLE === 'ADMIN' || user.ROLE === 'PETUGAS') {
    return null; // Full read scope
  }
  if (user.ROLE === 'GURU') {
    const classIds = new Set(db.KELAS.filter((k) => k.WALI_KELAS_ID === user.USER_ID).map((k) => k.KELAS_ID));
    return new Set(db.SISWA.filter((s) => classIds.has(s.KELAS_ID)).map((s) => s.SISWA_ID));
  }
  if (user.ROLE === 'ORANG_TUA') {
    if (user.USER_ID.startsWith('WALI-') && Array.isArray(user.linkedStudentIds)) {
      return new Set(user.linkedStudentIds);
    }
    const parent = db.ORANG_TUA.find((o) => o.USER_ID === user.USER_ID);
    if (!parent) return new Set();
    return new Set(
      db.RELASI_ORANG_TUA.filter((r) => r.ORANG_TUA_ID === parent.ORANG_TUA_ID && r.STATUS === 'AKTIF').map(
        (r) => r.SISWA_ID
      )
    );
  }
  return new Set();
}

export function getAccessibleClassIds(db: DatabaseSchema, user: StoredUser): Set<string> | null {
  if (user.ROLE === 'ADMIN' || user.ROLE === 'PETUGAS') {
    return null;
  }
  if (user.ROLE === 'GURU') {
    return new Set(db.KELAS.filter((k) => k.WALI_KELAS_ID === user.USER_ID).map((k) => k.KELAS_ID));
  }
  if (user.ROLE === 'ORANG_TUA') {
    const studentIds = getAccessibleStudentIds(db, user) || new Set<string>();
    return new Set(db.SISWA.filter((s) => studentIds.has(s.SISWA_ID)).map((s) => s.KELAS_ID));
  }
  return new Set();
}

export function normalizeClassName(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
  if (cleaned === 'KEAS 5B' || cleaned === '5B' || cleaned === 'KELAS 5B') return 'KELAS 5B';
  if (cleaned === '1A' || cleaned === 'KELAS 1A') return 'KELAS 1A';
  if (cleaned === '1B' || cleaned === 'KELAS 1B') return 'KELAS 1B';
  if (cleaned === '2A' || cleaned === 'KELAS 2A') return 'KELAS 2A';
  if (cleaned === '2B' || cleaned === 'KELAS 2B') return 'KELAS 2B';
  if (cleaned === '3' || cleaned === 'KELAS 3') return 'KELAS 3';
  if (cleaned === '4' || cleaned === 'KELAS 4') return 'KELAS 4';
  if (cleaned === '5A' || cleaned === 'KELAS 5A') return 'KELAS 5A';
  if (cleaned === '6A' || cleaned === 'KELAS 6A') return 'KELAS 6A';
  if (cleaned === '6B' || cleaned === 'KELAS 6B') return 'KELAS 6B';
  return cleaned;
}

export function createBackupSnapshot(
  db: DatabaseSchema,
  actorUsername: string,
  type: 'MANUAL' | 'OTOMATIS',
  keterangan: string
): BackupRecord {
  ensureStorageDirs();
  const backupId = generateId('BKP');
  const filePath = path.resolve(BACKUP_DIR, `${backupId}.json`);
  if (!filePath.startsWith(BACKUP_DIR + path.sep)) {
    throw new Error('Lokasi file backup tidak valid.');
  }
  const payload = JSON.stringify(
    {
      version: 'SITAB-1.0',
      exportedAt: nowJakartaISO(),
      database: db,
    },
    null,
    2
  );
  fs.writeFileSync(filePath, payload, 'utf-8');
  const record: BackupRecord = {
    BACKUP_ID: backupId,
    CREATED_AT: nowJakartaISO(),
    CREATED_BY: actorUsername,
    TYPE: type,
    TOTAL_SISWA: db.SISWA.length,
    TOTAL_TRANSAKSI: db.TRANSAKSI.length,
    FILE_SIZE_BYTES: Buffer.byteLength(payload, 'utf-8'),
    KETERANGAN: keterangan,
  };
  db.BACKUP_LOG.unshift(record);
  return record;
}

export function resolveBackupFilePath(backupId: string): string {
  const safeId = String(backupId || '').replace(/[^A-Z0-9-]/gi, '');
  if (!safeId || safeId !== backupId) {
    throw new Error('ID backup tidak valid.');
  }
  const target = path.resolve(BACKUP_DIR, `${safeId}.json`);
  if (!target.startsWith(BACKUP_DIR + path.sep)) {
    throw new Error('Akses file backup ditolak.');
  }
  return target;
}

export function isValidRole(value: unknown): value is Role {
  return value === 'ADMIN' || value === 'PETUGAS' || value === 'GURU' || value === 'ORANG_TUA';
}

export function isValidStatus(value: unknown): value is AccountStatus {
  return value === 'AKTIF' || value === 'NONAKTIF';
}
