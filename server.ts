import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  appendAuditLog,
  computeStudentBalance,
  createBackupSnapshot,
  generateId,
  getAccessibleClassIds,
  getAccessibleStudentIds,
  getOrCreateSessionSecret,
  hashPassword,
  isValidRole,
  isValidStatus,
  loadDatabase,
  normalizeClassName,
  nowJakartaISO,
  resolveBackupFilePath,
  sanitizeUser,
  saveDatabase,
  todayJakarta,
  verifyPassword,
  withDbLock,
  type DatabaseSchema,
  type SessionRecord,
  type StoredUser,
} from './server/db.ts';
import type {
  DashboardData,
  PengajuanPenarikanRecord,
  Role,
  SessionType,
  SiswaRecord,
  TransaksiRecord,
} from './src/types/index.ts';

dotenv.config();

const PORT = process.env.NGINX_PORT
  ? Number(process.env.DEFAULT_APP_PORT) || 3000
  : Number(process.env.PORT) || 3000;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 jam
const sessions = new Map<string, SessionRecord>();
const revokedTokenIds = new Map<string, number>();
const recentIdempotencyKeys = new Map<string, { createdAt: number; transaksiId: string }>();
const parentLoginAttempts = new Map<string, { count: number; resetAt: number }>();

interface SignedTokenPayload {
  sid: string;
  uid: string;
  pid?: string;
  exp: number;
}

interface AuthedRequest extends Request {
  authUser?: StoredUser;
  authToken?: string;
  authSessionId?: string;
}

function normalizePersonName(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function buildVirtualParentUser(siswa: SiswaRecord): StoredUser {
  const now = nowJakartaISO();
  return {
    USER_ID: `WALI-${siswa.SISWA_ID}`,
    USERNAME: `nis-${siswa.NIS.trim()}`,
    PASSWORD_HASH: '',
    SALT: '',
    NAMA_LENGKAP: `Wali Murid · ${siswa.NAMA_SISWA}`,
    ROLE: 'ORANG_TUA',
    STATUS: 'AKTIF',
    EMAIL: '',
    TERAKHIR_LOGIN: now,
    CREATED_AT: siswa.CREATED_AT,
    UPDATED_AT: now,
    MUST_CHANGE_PASSWORD: false,
    linkedStudentIds: [siswa.SISWA_ID],
  };
}

function signSessionPayload(payload: SignedTokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getOrCreateSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedToken(token: string): SignedTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, suppliedSig] = parts;
  if (!encoded || !suppliedSig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getOrCreateSessionSecret())
    .update(encoded)
    .digest('base64url');
  const suppliedBuf = Buffer.from(suppliedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (suppliedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(suppliedBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as Partial<SignedTokenPayload>;
    if (
      !parsed ||
      typeof parsed.sid !== 'string' ||
      typeof parsed.uid !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (parsed.exp <= Date.now()) return null;
    if (revokedTokenIds.has(parsed.sid)) return null;
    return {
      sid: parsed.sid,
      uid: parsed.uid,
      pid: typeof parsed.pid === 'string' && parsed.pid ? parsed.pid : undefined,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

function createSession(userId: string, parentStudentId?: string): { token: string; expiresAt: number } {
  const sid = crypto.randomBytes(16).toString('hex');
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;
  const payload: SignedTokenPayload = {
    sid,
    uid: userId,
    ...(parentStudentId ? { pid: parentStudentId } : {}),
    exp: expiresAt,
  };
  const token = signSessionPayload(payload);
  sessions.set(token, { token, userId, createdAt: now, expiresAt, parentStudentId });
  return { token, expiresAt };
}

function revokeSession(token?: string, sessionId?: string): void {
  if (token) {
    sessions.delete(token);
  }
  if (sessionId) {
    revokedTokenIds.set(sessionId, Date.now() + SESSION_TTL_MS);
  }
}

function pruneExpiredSessions(): void {
  const now = Date.now();
  for (const [token, rec] of sessions.entries()) {
    if (rec.expiresAt <= now) {
      sessions.delete(token);
    }
  }
  for (const [sid, exp] of revokedTokenIds.entries()) {
    if (exp <= now) {
      revokedTokenIds.delete(sid);
    }
  }
  for (const [key, rec] of recentIdempotencyKeys.entries()) {
    if (now - rec.createdAt > 10 * 60 * 1000) {
      recentIdempotencyKeys.delete(key);
    }
  }
  for (const [ip, rec] of parentLoginAttempts.entries()) {
    if (rec.resetAt <= now) {
      parentLoginAttempts.delete(ip);
    }
  }
}

function getEnvAdminPassword(): string {
  return (process.env.SITAB_ADMIN_PASSWORD || '').trim();
}

function requireAuth(allowPasswordChangePending = false) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    pruneExpiredSessions();
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan login terlebih dahulu.' });
      return;
    }

    let userId: string | null = null;
    let parentStudentId: string | undefined;
    let sessionId: string | undefined;

    const signed = verifySignedToken(token);
    if (signed) {
      userId = signed.uid;
      parentStudentId = signed.pid;
      sessionId = signed.sid;
    } else {
      const memSession = sessions.get(token);
      if (memSession && memSession.expiresAt > Date.now()) {
        userId = memSession.userId;
        parentStudentId = memSession.parentStudentId;
      }
    }

    if (!userId) {
      sessions.delete(token);
      res.status(401).json({ error: 'Sesi Anda telah kedaluwarsa. Silakan login kembali.' });
      return;
    }

    const db = loadDatabase();
    if (parentStudentId) {
      const siswa = db.SISWA.find((s) => s.SISWA_ID === parentStudentId && s.STATUS === 'AKTIF');
      if (!siswa) {
        revokeSession(token, sessionId);
        res.status(401).json({ error: 'Data siswa tidak aktif atau tidak ditemukan.' });
        return;
      }
      req.authUser = buildVirtualParentUser(siswa);
      req.authToken = token;
      req.authSessionId = sessionId;
      next();
      return;
    }
    const user = db.USERS.find((u) => u.USER_ID === userId);
    if (!user || user.STATUS !== 'AKTIF') {
      revokeSession(token, sessionId);
      res.status(401).json({ error: 'Akun Anda tidak aktif atau tidak ditemukan.' });
      return;
    }
    if (!allowPasswordChangePending && user.MUST_CHANGE_PASSWORD) {
      res.status(403).json({
        error: 'Anda wajib mengganti password awal sebelum mengakses data SITAB.',
        code: 'MUST_CHANGE_PASSWORD',
      });
      return;
    }
    req.authUser = user;
    req.authToken = token;
    req.authSessionId = sessionId;
    next();
  };
}

function requireRole(...allowedRoles: Role[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser || !allowedRoles.includes(req.authUser.ROLE)) {
      res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk tindakan ini.' });
      return;
    }
    next();
  };
}

function enrichTransaction(db: DatabaseSchema, tx: TransaksiRecord): TransaksiRecord {
  const siswa = db.SISWA.find((s) => s.SISWA_ID === tx.SISWA_ID);
  const kelas = db.KELAS.find((k) => k.KELAS_ID === tx.KELAS_ID);
  const user = db.USERS.find((u) => u.USER_ID === tx.PENGIMPUT_ID);
  return {
    ...tx,
    NAMA_SISWA: siswa?.NAMA_SISWA || tx.NAMA_SISWA || 'Siswa Tidak Dikenal',
    NAMA_KELAS: kelas?.NAMA_KELAS || tx.NAMA_KELAS || tx.KELAS_ID,
    PENGIMPUT_NAMA: user?.NAMA_LENGKAP || tx.PENGIMPUT_NAMA || tx.PENGIMPUT_ID,
  };
}

function enrichWithdrawal(db: DatabaseSchema, w: PengajuanPenarikanRecord): PengajuanPenarikanRecord {
  const siswa = db.SISWA.find((s) => s.SISWA_ID === w.SISWA_ID);
  const kelas = siswa ? db.KELAS.find((k) => k.KELAS_ID === siswa.KELAS_ID) : undefined;
  const admin = w.DIPROSES_OLEH ? db.USERS.find((u) => u.USER_ID === w.DIPROSES_OLEH) : undefined;
  const requesterUser = db.USERS.find((u) => u.USER_ID === w.ORANG_TUA_ID);
  const requesterParent = db.ORANG_TUA.find((o) => o.ORANG_TUA_ID === w.ORANG_TUA_ID);
  const saldo = computeStudentBalance(db, w.SISWA_ID);

  const fallbackRequester = w.ORANG_TUA_ID.startsWith('WALI-')
    ? `Wali Murid (${siswa?.NAMA_SISWA || 'Siswa'})`
    : 'Pemohon';

  return {
    ...w,
    NAMA_SISWA: siswa?.NAMA_SISWA || 'Siswa Tidak Dikenal',
    KELAS_ID: siswa?.KELAS_ID || '',
    NAMA_KELAS: kelas?.NAMA_KELAS || '-',
    PEMOHON_NAMA: requesterParent?.NAMA_ORANG_TUA || requesterUser?.NAMA_LENGKAP || w.PEMOHON_NAMA || fallbackRequester,
    DIPROSES_OLEH_NAMA: admin?.NAMA_LENGKAP || '-',
    saldoSiswaSaatIni: saldo.saldoAkhir,
  };
}

function buildDashboard(db: DatabaseSchema, user: StoredUser): DashboardData {
  const accessibleStudents = getAccessibleStudentIds(db, user);
  const accessibleClasses = getAccessibleClassIds(db, user);
  const today = todayJakarta();

  const scopedStudents = db.SISWA.filter((s) => {
    if (s.STATUS !== 'AKTIF') return false;
    return accessibleStudents === null ? true : accessibleStudents.has(s.SISWA_ID);
  });

  const scopedStudentSet = new Set(scopedStudents.map((s) => s.SISWA_ID));
  const allScopedStudentSet =
    accessibleStudents === null ? null : new Set(Array.from(accessibleStudents));

  const scopedTransactions = db.TRANSAKSI.filter((tx) => {
    if (tx.STATUS !== 'AKTIF') return false;
    return allScopedStudentSet === null ? true : allScopedStudentSet.has(tx.SISWA_ID);
  });

  let totalWajib = 0;
  let totalReguler = 0;
  let totalPotongan = 0;
  let totalPenarikan = 0;
  let transaksiHariIni = 0;
  let setoranHariIni = 0;

  const monthlyMap = new Map<
    string,
    { bulan: string; wajib: number; reguler: number; potongan: number; penarikan: number; neto: number }
  >();
  const monthOrder = [
    { key: '10', label: 'Okt' },
    { key: '11', label: 'Nov' },
    { key: '12', label: 'Des' },
    { key: '01', label: 'Jan' },
    { key: '02', label: 'Feb' },
    { key: '03', label: 'Mar' },
    { key: '04', label: 'Apr' },
    { key: '05', label: 'Mei' },
    { key: '06', label: 'Jun' },
  ];
  for (const m of monthOrder) {
    monthlyMap.set(m.key, { bulan: m.label, wajib: 0, reguler: 0, potongan: 0, penarikan: 0, neto: 0 });
  }

  const sessionMap: Record<SessionType, { jumlahTransaksi: number; totalNominal: number }> = {
    PAGI: { jumlahTransaksi: 0, totalNominal: 0 },
    SIANG: { jumlahTransaksi: 0, totalNominal: 0 },
  };

  for (const tx of scopedTransactions) {
    const wajib = tx.JENIS_TRANSAKSI === 'SETORAN' ? Number(tx.TABUNGAN_WAJIB) || 0 : 0;
    const reguler = tx.JENIS_TRANSAKSI === 'SETORAN' ? Number(tx.TABUNGAN_REGULER) || 0 : 0;
    const potongan = tx.JENIS_TRANSAKSI === 'SETORAN' ? Number(tx.POTONGAN) || 0 : 0;
    const penarikan = tx.JENIS_TRANSAKSI === 'PENARIKAN' ? Number(tx.JUMLAH_PENARIKAN) || 0 : 0;

    totalWajib += wajib;
    totalReguler += reguler;
    totalPotongan += potongan;
    totalPenarikan += penarikan;

    if (tx.TANGGAL_TRANSAKSI === today) {
      transaksiHariIni += 1;
      if (tx.JENIS_TRANSAKSI === 'SETORAN') {
        setoranHariIni += wajib + reguler - potongan;
      }
    }

    const mm = (tx.TANGGAL_TRANSAKSI || '').slice(5, 7);
    if (monthlyMap.has(mm)) {
      const bucket = monthlyMap.get(mm)!;
      bucket.wajib += wajib;
      bucket.reguler += reguler;
      bucket.potongan += potongan;
      bucket.penarikan += penarikan;
      bucket.neto += wajib + reguler - potongan - penarikan;
    }

    const sesi: SessionType = tx.SESI === 'SIANG' ? 'SIANG' : 'PAGI';
    sessionMap[sesi].jumlahTransaksi += 1;
    sessionMap[sesi].totalNominal += tx.JENIS_TRANSAKSI === 'SETORAN' ? wajib + reguler - potongan : penarikan;
  }

  const totalSaldo = totalWajib + totalReguler - totalPotongan - totalPenarikan;

  const scopedClasses = db.KELAS.filter((k) =>
    accessibleClasses === null ? true : accessibleClasses.has(k.KELAS_ID)
  );

  const perClass = scopedClasses.map((k) => {
    const classStudents = db.SISWA.filter(
      (s) => s.KELAS_ID === k.KELAS_ID && s.STATUS === 'AKTIF' && (allScopedStudentSet === null || allScopedStudentSet.has(s.SISWA_ID))
    );
    let saldo = 0;
    let wajib = 0;
    let reguler = 0;
    for (const st of classStudents) {
      const bal = computeStudentBalance(db, st.SISWA_ID);
      saldo += bal.saldoAkhir;
      wajib += bal.totalWajib;
      reguler += bal.totalReguler;
    }
    return {
      kelasId: k.KELAS_ID,
      namaKelas: k.NAMA_KELAS.replace('KELAS ', ''),
      saldo,
      siswaCount: classStudents.length,
      wajib,
      reguler,
    };
  });

  const pendingWithdrawals = db.PENGAJUAN_PENARIKAN.filter((w) => {
    if (w.STATUS !== 'MENUNGGU') return false;
    return allScopedStudentSet === null ? true : allScopedStudentSet.has(w.SISWA_ID);
  }).map((w) => enrichWithdrawal(db, w));

  const recentTransactions = [...scopedTransactions]
    .sort((a, b) => {
      const dateCmp = b.TANGGAL_TRANSAKSI.localeCompare(a.TANGGAL_TRANSAKSI);
      if (dateCmp !== 0) return dateCmp;
      return b.TIMESTAMP.localeCompare(a.TIMESTAMP);
    })
    .slice(0, 10)
    .map((tx) => enrichTransaction(db, tx));

  const result: DashboardData = {
    role: user.ROLE,
    summary: {
      totalSaldo,
      totalWajib,
      totalReguler,
      totalPotongan,
      totalPenarikan,
      jumlahSiswa: scopedStudentSet.size,
      transaksiHariIni,
      setoranHariIni,
      penarikanMenunggu: pendingWithdrawals.length,
    },
    monthlyTrend: Array.from(monthlyMap.values()),
    perClass,
    sessionBreakdown: [
      { sesi: 'PAGI', ...sessionMap.PAGI },
      { sesi: 'SIANG', ...sessionMap.SIANG },
    ],
    recentTransactions,
    pendingWithdrawals,
  };

  if (user.ROLE === 'GURU') {
    result.assignedClasses = scopedClasses.map((k) => {
      const stats = perClass.find((c) => c.kelasId === k.KELAS_ID);
      return {
        ...k,
        jumlahSiswa: stats?.siswaCount || 0,
        totalSaldo: stats?.saldo || 0,
      };
    });
  }

  if (user.ROLE === 'ORANG_TUA') {
    result.children = scopedStudents.map((s) => {
      const kelas = db.KELAS.find((k) => k.KELAS_ID === s.KELAS_ID);
      return {
        ...s,
        NAMA_KELAS: kelas?.NAMA_KELAS || s.KELAS_ID,
        saldo: computeStudentBalance(db, s.SISWA_ID),
      };
    });
  }

  return result;
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));
  app.use((req, _res, next) => {
    if (req.url === '/sitab-api' || req.url.startsWith('/sitab-api/')) {
      req.url = '/api' + req.url.slice('/sitab-api'.length);
    }
    next();
  });
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Sitab-Api', '1');
    next();
  });

  // =========================================================================
  // AUTH & FIRST-RUN BOOTSTRAP ROUTES
  // =========================================================================

  app.get('/api/auth/bootstrap-status', (_req, res) => {
    const db = loadDatabase();
    const hasAdmin = db.USERS.some((u) => u.ROLE === 'ADMIN');
    const envOverrideActive = getEnvAdminPassword().length > 0;
    res.json({
      needsSetup: !hasAdmin && !envOverrideActive,
      schoolName: db.PENGATURAN.NAMA_SEKOLAH || 'MI Muslimat NU',
      schoolAddress: db.PENGATURAN.ALAMAT_SEKOLAH || '',
      academicYear: db.PENGATURAN.TAHUN_PELAJARAN || '2026/2027',
      schoolLogo: db.PENGATURAN.LOGO_SEKOLAH || '',
    });
  });

  app.post('/api/auth/bootstrap', async (req, res) => {
    try {
      const result = await withDbLock((db) => {
        const hasAdmin = db.USERS.some((u) => u.ROLE === 'ADMIN');
        if (hasAdmin || getEnvAdminPassword().length > 0) {
          return { status: 403, body: { error: 'Inisialisasi admin sudah selesai dan dikunci.' } };
        }
        const username = String(req.body?.username || 'admin').trim().toLowerCase();
        const namaLengkap = String(req.body?.namaLengkap || 'Administrator SITAB').trim();
        const email = String(req.body?.email || '').trim();
        const password = String(req.body?.password || '');

        if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
          return { status: 400, body: { error: 'Username harus 3-32 karakter (huruf, angka, titik, atau strip).' } };
        }
        if (password.length < 8) {
          return { status: 400, body: { error: 'Password admin minimal 8 karakter.' } };
        }

        const { hash, salt } = hashPassword(password);
        const now = nowJakartaISO();
        const adminUser: StoredUser = {
          USER_ID: generateId('USR'),
          USERNAME: username,
          PASSWORD_HASH: hash,
          SALT: salt,
          NAMA_LENGKAP: namaLengkap || 'Administrator SITAB',
          ROLE: 'ADMIN',
          STATUS: 'AKTIF',
          EMAIL: email,
          TERAKHIR_LOGIN: now,
          CREATED_AT: now,
          UPDATED_AT: now,
          MUST_CHANGE_PASSWORD: false,
        };

        db.USERS.push(adminUser);
        appendAuditLog(
          db,
          { userId: adminUser.USER_ID, username: adminUser.USERNAME },
          'INISIALISASI_ADMIN',
          'AUTH',
          adminUser.USER_ID,
          'Akun Administrator pertama SITAB berhasil diaktifkan.'
        );
        saveDatabase(db);

        const session = createSession(adminUser.USER_ID);
        return {
          status: 201,
          body: {
            token: session.token,
            expiresAt: session.expiresAt,
            user: sanitizeUser(adminUser, db),
          },
        };
      });

      res.status(result.status).json(result.body);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal inisialisasi admin.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const username = String(req.body?.username || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      if (!username || !password) {
        res.status(400).json({ error: 'Username dan password wajib diisi.' });
        return;
      }

      const result = await withDbLock((db) => {
        const envAdminPass = getEnvAdminPassword();
        let user = db.USERS.find((u) => u.USERNAME.toLowerCase() === username);

        // If SITAB_ADMIN_PASSWORD env var is configured, it overrides 'admin' credentials safely
        if (envAdminPass && username === 'admin') {
          const suppliedBuf = Buffer.from(password, 'utf8');
          const expectedBuf = Buffer.from(envAdminPass, 'utf8');
          const passwordMatchesEnv =
            suppliedBuf.length === expectedBuf.length &&
            crypto.timingSafeEqual(suppliedBuf, expectedBuf);
          if (!passwordMatchesEnv) {
            return { status: 401, body: { error: 'Username atau password tidak sesuai.' } };
          }
          if (!user) {
            const { hash, salt } = hashPassword(envAdminPass);
            const now = nowJakartaISO();
            user = {
              USER_ID: generateId('USR'),
              USERNAME: 'admin',
              PASSWORD_HASH: hash,
              SALT: salt,
              NAMA_LENGKAP: 'Administrator SITAB',
              ROLE: 'ADMIN',
              STATUS: 'AKTIF',
              EMAIL: '',
              TERAKHIR_LOGIN: now,
              CREATED_AT: now,
              UPDATED_AT: now,
              MUST_CHANGE_PASSWORD: false,
            };
            db.USERS.push(user);
          }
        } else {
          if (!user) {
            return { status: 401, body: { error: 'Username atau password tidak sesuai.' } };
          }
          if (user.STATUS !== 'AKTIF') {
            return { status: 403, body: { error: 'Akun Anda sedang dinonaktifkan. Hubungi Admin sekolah.' } };
          }
          const valid = verifyPassword(password, user.PASSWORD_HASH, user.SALT);
          if (!valid) {
            appendAuditLog(
              db,
              { userId: user.USER_ID, username: user.USERNAME },
              'LOGIN_GAGAL',
              'AUTH',
              user.USER_ID,
              'Percobaan login dengan password yang tidak sesuai.'
            );
            saveDatabase(db);
            return { status: 401, body: { error: 'Username atau password tidak sesuai.' } };
          }
        }

        if (user.STATUS !== 'AKTIF') {
          return { status: 403, body: { error: 'Akun Anda sedang dinonaktifkan. Hubungi Admin sekolah.' } };
        }

        user.TERAKHIR_LOGIN = nowJakartaISO();
        user.UPDATED_AT = nowJakartaISO();
        appendAuditLog(
          db,
          { userId: user.USER_ID, username: user.USERNAME },
          'LOGIN_BERHASIL',
          'AUTH',
          user.USER_ID,
          `Login berhasil sebagai ${user.ROLE}.`
        );
        saveDatabase(db);

        const session = createSession(user.USER_ID);
        return {
          status: 200,
          body: {
            token: session.token,
            expiresAt: session.expiresAt,
            user: sanitizeUser(user, db),
          },
        };
      });

      res.status(result.status).json(result.body);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memproses login.' });
    }
  });

  app.post('/api/auth/parent-login', async (req, res) => {
    try {
      pruneExpiredSessions();
      const clientKey = req.ip || 'unknown';
      const nowMs = Date.now();
      const attempt = parentLoginAttempts.get(clientKey);
      if (attempt && attempt.count >= 10 && attempt.resetAt > nowMs) {
        res.status(429).json({
          error: 'Terlalu banyak percobaan gagal. Silakan tunggu beberapa menit lalu coba lagi.',
        });
        return;
      }

      const nis = String(req.body?.nis || '').trim();
      const namaSiswa = String(req.body?.namaSiswa || '').trim();
      if (!nis || !namaSiswa) {
        res.status(400).json({ error: 'NIS dan Nama Lengkap Siswa wajib diisi.' });
        return;
      }

      const result = await withDbLock((db) => {
        const normalizedNis = nis.toLowerCase();
        const normalizedNama = normalizePersonName(namaSiswa);

        const matchedStudent = db.SISWA.find(
          (s) =>
            s.STATUS === 'AKTIF' &&
            s.NIS.trim() !== '' &&
            s.NIS.trim().toLowerCase() === normalizedNis &&
            normalizePersonName(s.NAMA_SISWA) === normalizedNama
        );

        if (!matchedStudent) {
          const prevCount = attempt && attempt.resetAt > nowMs ? attempt.count : 0;
          parentLoginAttempts.set(clientKey, {
            count: prevCount + 1,
            resetAt: nowMs + 5 * 60 * 1000,
          });
          appendAuditLog(
            db,
            { userId: 'ANON', username: `nis:${nis.slice(0, 24)}` },
            'LOGIN_WALI_GAGAL',
            'AUTH',
            'PARENT_NIS',
            'Percobaan masuk wali murid dengan NIS dan nama siswa tidak cocok.'
          );
          saveDatabase(db);
          return {
            status: 401,
            body: {
              error: 'NIS atau nama lengkap siswa tidak sesuai. Pastikan NIS sudah terdaftar aktif di data siswa.',
            },
          };
        }

        parentLoginAttempts.delete(clientKey);
        const virtualUser = buildVirtualParentUser(matchedStudent);
        const session = createSession(virtualUser.USER_ID, matchedStudent.SISWA_ID);

        appendAuditLog(
          db,
          { userId: virtualUser.USER_ID, username: virtualUser.USERNAME },
          'LOGIN_WALI_BERHASIL',
          'AUTH',
          matchedStudent.SISWA_ID,
          `Wali murid masuk menggunakan NIS ${matchedStudent.NIS} (${matchedStudent.NAMA_SISWA}).`
        );
        saveDatabase(db);

        return {
          status: 200,
          body: {
            token: session.token,
            expiresAt: session.expiresAt,
            user: sanitizeUser(virtualUser, db),
          },
        };
      });

      res.status(result.status).json(result.body);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memproses akses wali murid.' });
    }
  });

  app.get('/api/auth/me', requireAuth(true), (req: AuthedRequest, res) => {
    const db = loadDatabase();
    res.json({
      user: sanitizeUser(req.authUser!, db),
      settings: db.PENGATURAN,
    });
  });

  app.post('/api/auth/change-password', requireAuth(true), async (req: AuthedRequest, res) => {
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'Password baru minimal 8 karakter.' });
      return;
    }

    const result = await withDbLock((db) => {
      const user = db.USERS.find((u) => u.USER_ID === req.authUser!.USER_ID);
      if (!user) return { status: 404, body: { error: 'Pengguna tidak ditemukan.' } };

      if (!verifyPassword(currentPassword, user.PASSWORD_HASH, user.SALT)) {
        return { status: 400, body: { error: 'Password lama tidak sesuai.' } };
      }

      const { hash, salt } = hashPassword(newPassword);
      user.PASSWORD_HASH = hash;
      user.SALT = salt;
      user.MUST_CHANGE_PASSWORD = false;
      user.UPDATED_AT = nowJakartaISO();

      appendAuditLog(
        db,
        { userId: user.USER_ID, username: user.USERNAME },
        'GANTI_PASSWORD',
        'AUTH',
        user.USER_ID,
        'Pengguna memperbarui password akun.'
      );
      saveDatabase(db);

      return { status: 200, body: { user: sanitizeUser(user, db) } };
    });

    res.status(result.status).json(result.body);
  });

  app.post('/api/auth/logout', requireAuth(true), async (req: AuthedRequest, res) => {
    revokeSession(req.authToken, req.authSessionId);
    await withDbLock((db) => {
      appendAuditLog(
        db,
        { userId: req.authUser!.USER_ID, username: req.authUser!.USERNAME },
        'LOGOUT',
        'AUTH',
        req.authUser!.USER_ID,
        'Pengguna keluar dari sistem.'
      );
      saveDatabase(db);
    });
    res.json({ ok: true });
  });

  // =========================================================================
  // DASHBOARD ROUTE (ROLE-AWARE)
  // =========================================================================

  app.get('/api/dashboard', requireAuth(), (req: AuthedRequest, res) => {
    const db = loadDatabase();
    res.json(buildDashboard(db, req.authUser!));
  });

  // =========================================================================
  // CLASSES (KELAS) ROUTES
  // =========================================================================

  app.get('/api/classes', requireAuth(), (req: AuthedRequest, res) => {
    const db = loadDatabase();
    const allowed = getAccessibleClassIds(db, req.authUser!);
    const classes = db.KELAS.filter((k) => (allowed === null ? true : allowed.has(k.KELAS_ID))).map((k) => {
      const wali = k.WALI_KELAS_ID ? db.USERS.find((u) => u.USER_ID === k.WALI_KELAS_ID) : undefined;
      const studentsInClass = db.SISWA.filter((s) => s.KELAS_ID === k.KELAS_ID && s.STATUS === 'AKTIF');
      let totalSaldo = 0;
      for (const s of studentsInClass) {
        totalSaldo += computeStudentBalance(db, s.SISWA_ID).saldoAkhir;
      }
      return {
        ...k,
        WALI_KELAS_NAMA: wali?.NAMA_LENGKAP || '-',
        jumlahSiswa: studentsInClass.length,
        totalSaldo,
      };
    });
    res.json({ classes });
  });

  app.put('/api/classes/:kelasId', requireAuth(), requireRole('ADMIN'), async (req: AuthedRequest, res) => {
    const kelasId = String(req.params.kelasId || '');
    const result = await withDbLock((db) => {
      const kelas = db.KELAS.find((k) => k.KELAS_ID === kelasId);
      if (!kelas) return { status: 404, body: { error: 'Kelas tidak ditemukan.' } };

      const waliKelasId = String(req.body?.WALI_KELAS_ID ?? kelas.WALI_KELAS_ID).trim();
      if (waliKelasId) {
        const teacher = db.USERS.find((u) => u.USER_ID === waliKelasId && u.ROLE === 'GURU');
        if (!teacher) {
          return { status: 400, body: { error: 'Wali kelas harus merupakan pengguna dengan peran GURU.' } };
        }
      }

      kelas.WALI_KELAS_ID = waliKelasId;
      if (isValidStatus(req.body?.STATUS)) {
        kelas.STATUS = req.body.STATUS;
      }

      appendAuditLog(
        db,
        { userId: req.authUser!.USER_ID, username: req.authUser!.USERNAME },
        'UBAH_KELAS',
        'KELAS',
        kelas.KELAS_ID,
        `Memperbarui wali kelas/status untuk ${kelas.NAMA_KELAS}.`
      );
      saveDatabase(db);
      return { status: 200, body: { kelas } };
    });
    res.status(result.status).json(result.body);
  });

  // =========================================================================
  // STUDENTS (SISWA) ROUTES
  // =========================================================================

  app.get('/api/students', requireAuth(), (req: AuthedRequest, res) => {
    const db = loadDatabase();
    const allowed = getAccessibleStudentIds(db, req.authUser!);
    const kelasFilter = String(req.query.kelasId || '').trim();
    const search = String(req.query.search || '').trim().toLowerCase();
    const includeInactive = req.query.includeInactive === 'true';

    const students = db.SISWA.filter((s) => {
      if (allowed !== null && !allowed.has(s.SISWA_ID)) return false;
      if (!includeInactive && s.STATUS !== 'AKTIF') return false;
      if (kelasFilter && s.KELAS_ID !== kelasFilter) return false;
      if (search) {
        const hay = `${s.NAMA_SISWA} ${s.NIS} ${s.NISN} ${s.NAMA_AYAH} ${s.NAMA_IBU}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    }).map((s) => {
      const kelas = db.KELAS.find((k) => k.KELAS_ID === s.KELAS_ID);
      return {
        ...s,
        NAMA_KELAS: kelas?.NAMA_KELAS || s.KELAS_ID,
        saldo: computeStudentBalance(db, s.SISWA_ID),
      };
    });

    students.sort((a, b) => a.NAMA_SISWA.localeCompare(b.NAMA_SISWA, 'id'));
    res.json({ students });
  });

  app.get('/api/students/:siswaId/ledger', requireAuth(), (req: AuthedRequest, res) => {
    const db = loadDatabase();
    const siswaId = String(req.params.siswaId || '');
    const allowed = getAccessibleStudentIds(db, req.authUser!);
    if (allowed !== null && !allowed.has(siswaId)) {
      res.status(403).json({ error: 'Anda tidak memiliki izin melihat data siswa ini.' });
      return;
    }
    const siswa = db.SISWA.find((s) => s.SISWA_ID === siswaId);
    if (!siswa) {
      res.status(404).json({ error: 'Siswa tidak ditemukan.' });
      return;
    }
    const kelas = db.KELAS.find((k) => k.KELAS_ID === siswa.KELAS_ID);
    const transactions = db.TRANSAKSI.filter((tx) => tx.SISWA_ID === siswaId)
      .sort((a, b) => b.TANGGAL_TRANSAKSI.localeCompare(a.TANGGAL_TRANSAKSI) || b.TIMESTAMP.localeCompare(a.TIMESTAMP))
      .map((tx) => enrichTransaction(db, tx));
    const withdrawals = db.PENGAJUAN_PENARIKAN.filter((w) => w.SISWA_ID === siswaId)
      .sort((a, b) => b.TANGGAL_PENGAJUAN.localeCompare(a.TANGGAL_PENGAJUAN))
      .map((w) => enrichWithdrawal(db, w));

    res.json({
      student: {
        ...siswa,
        NAMA_KELAS: kelas?.NAMA_KELAS || siswa.KELAS_ID,
        saldo: computeStudentBalance(db, siswaId),
      },
      transactions,
      withdrawals,
    });
  });

  app.post('/api/students', requireAuth(), requireRole('ADMIN'), async (req: AuthedRequest, res) => {
    const result = await withDbLock((db) => {
      const nama = String(req.body?.NAMA_SISWA || '').trim();
      const kelasId = String(req.body?.KELAS_ID || '').trim();
      if (!nama) return { status: 400, body: { error: 'Nama siswa wajib diisi.' } };
      const kelas = db.KELAS.find((k) => k.KELAS_ID === kelasId);
      if (!kelas) return { status: 400, body: { error: 'Kelas tidak valid.' } };

      const now = nowJakartaISO();
      const siswa: SiswaRecord = {
        SISWA_ID: generateId('SIS'),
        NIS: String(req.body?.NIS || '').trim(),
        NISN: String(req.body?.NISN || '').trim(),
        NAMA_SISWA: nama,
        KELAS_ID: kelas.KELAS_ID,
        NAMA_AYAH: String(req.body?.NAMA_AYAH || '').trim(),
        NAMA_IBU: String(req.body?.NAMA_IBU || '').trim(),
        NO_HP_ORANG_TUA: String(req.body?.NO_HP_ORANG_TUA || '').trim(),
        STATUS: 'AKTIF',
        CREATED_AT: now,
        UPDATED_AT: now,
      };

      db.SISWA.push(siswa);
      appendAuditLog(
        db,
        { userId: req.authUser!.USER_ID, username: req.authUser!.USERNAME },
        'TAMBAH_SISWA',
        'SISWA',
        siswa.SISWA_ID,
        `Menambahkan siswa ${siswa.NAMA_SISWA} (${kelas.NAMA_KELAS}).`
      );
      saveDatabase(db);
      return { status: 201, body: { student: { ...siswa, NAMA_KELAS: kelas.NAMA_KELAS, saldo: computeStudentBalance(db, siswa.SISWA_ID) } } };
    });
    res.status(result.status).json(result.body);
  });

  app.post('/api/students/import', requireAuth(), requireRole('ADMIN'), async (req: AuthedRequest, res) => {
    const rows = Array.isArray(req.body?.students) ? req.body.students : [];
    if (rows.length === 0) {
      res.status(400).json({ error: 'Tidak ada data siswa untuk diimpor.' });
      return;
    }

    const result = await withDbLock((db) => {
      let inserted = 0;
      let skipped = 0;
      const now = nowJakartaISO();

      for (const row of rows) {
        const nama = String(row?.NAMA_SISWA || '').trim();
        const kelasRaw = normalizeClassName(String(row?.KELAS || row?.KELAS_ID || ''));
        const kelas = db.KELAS.find((k) => k.KELAS_ID === kelasRaw || k.NAMA_KELAS === kelasRaw);
        if (!nama || !kelas) {
          skipped += 1;
          continue;
        }
        const exists = db.SISWA.some(
          (s) => s.NAMA_SISWA.toLowerCase() === nama.toLowerCase() && s.KELAS_ID === kelas.KELAS_ID
        );
        if (exists) {
          skipped += 1;
          continue;
        }
        db.SISWA.push({
          SISWA_ID: generateId('SIS'),
          NIS: String(row?.NIS || '').trim(),
          NISN: String(row?.NISN || '').trim(),
          NAMA_SISWA: nama,
          KELAS_ID: kelas.KELAS_ID,
          NAMA_AYAH: String(row?.NAMA_AYAH || '').trim(),
          NAMA_IBU: String(row?.NAMA_IBU || '').trim(),
          NO_HP_ORANG_TUA: String(row?.NO_HP_ORANG_TUA || '').trim(),
          STATUS: 'AKTIF',
          CREATED_AT: now,
          UPDATED_AT: now,
        });
        inserted += 1;
      }

      appendAuditLog(
        db,
        { userId: req.authUser!.USER_ID, username: req.authUser!.USERNAME },
        'IMPOR_SISWA',
        'SISWA',
        'BATCH',
        `Impor data siswa selesai: ${inserted} ditambahkan, ${skipped} dilewati.`
      );
      saveDatabase(db);
      return { status: 200, body: { inserted, skipped } };
    });

    res.status(result.status).json(result.body);
  });

  app.put('/api/students/:siswaId', requireAuth(), requireRole('ADMIN'), async (req: AuthedRequest, res) => {
    const siswaId = String(req.params.siswaId || '');
    const result = await withDbLock((db) => {
      const siswa = db.SISWA.find((s) => s.SISWA_ID === siswaId);
      if (!siswa) return { status: 404, body: { error: 'Siswa tidak ditemukan.' } };

      const prevKelas = siswa.KELAS_ID;
      if (req.body?.NAMA_SISWA !== undefined) {
        const nama = String(req.body.NAMA_SISWA).trim();
        if (!nama) return { status: 400, body: { error: 'Nama siswa tidak boleh kosong.' } };
        siswa.NAMA_SISWA = nama;
      }
      if (req.body?.KELAS_ID !== undefined) {
        const kelas = db.KELAS.find((k) => k.KELAS_ID === String(req.body.KELAS_ID));
        if (!kelas) return { status: 400, body: { error: 'Kelas tujuan tidak valid.' } };
        siswa.KELAS_ID = kelas.KELAS_ID;
      }
      if (req.body?.NIS !== undefined) siswa.NIS = String(req.body.NIS).trim();
      if (req.body?.NISN !== undefined) siswa.NISN = String(req.body.NISN).trim();
      if (req.body?.NAMA_AYAH !== undefined) siswa.NAMA_AYAH = String(req.body.NAMA_AYAH).trim();
      if (req.body?.NAMA_IBU !== undefined) siswa.NAMA_IBU = String(req.body.NAMA_IBU).trim();
      if (req.body?.NO_HP_ORANG_TUA !== undefined) siswa.NO_HP_ORANG_TUA = String(req.body.NO_HP_ORANG_TUA).trim();
      if (isValidStatus(req.body?.STATUS)) siswa.STATUS = req.body.STATUS;
      siswa.UPDATED_AT = nowJakartaISO();

      const action = prevKelas !== siswa.KELAS_ID ? 'PINDAH_KELAS' : 'UBAH_SISWA';
      appendAuditLog(
        db,
        { userId: req.authUser!.USER_ID, username: req.authUser!.USERNAME },
        action,
        'SISWA',
        siswa.SISWA_ID,
        `Memperbarui data siswa ${siswa.NAMA_SISWA} (Status: ${siswa.STATUS}, Kelas: ${siswa.KELAS_ID}).`
      );
      saveDatabase(db);
      return { status: 200, body: { student: siswa } };
    });
    res.status(result.status).json(result.body);
  });

  // =========================================================================
  // TRANSACTIONS (TRANSAKSI) ROUTES
  // =========================================================================

  app.get('/api/transactions', requireAuth(), (req: AuthedRequest, res) => {
    const db = loadDatabase();
    const allowed = getAccessibleStudentIds(db, req.authUser!);
    const kelasId = String(req.query.kelasId || '').trim();
    const siswaId = String(req.query.siswaId || '').trim();
    const sesi = String(req.query.sesi || '').trim();
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();
    const search = String(req.query.search || '').trim().toLowerCase();

    const list = db.TRANSAKSI.filter((tx) => {
      if (allowed !== null && !allowed.has(tx.SISWA_ID)) return false;
      if (kelasId && tx.KELAS_ID !== kelasId) return false;
      if (siswaId && tx.SISWA_ID !== siswaId) return false;
      if (sesi && tx.SESI !== sesi) return false;
      if (startDate && tx.TANGGAL_TRANSAKSI < startDate) return false;
      if (endDate && tx.TANGGAL_TRANSAKSI > endDate) return false;
      return true;
    })
      .map((tx) => enrichTransaction(db, tx))
      .filter((tx) => {
        if (!search) return true;
        const hay = `${tx.TRANSAKSI_ID} ${tx.NAMA_SISWA} ${tx.NAMA_KELAS} ${tx.KETERANGAN} ${tx.PENGIMPUT_NAMA}`.toLowerCase();
        return hay.includes(search);
      })
      .sort((a, b) => b.TANGGAL_TRANSAKSI.localeCompare(a.TANGGAL_TRANSAKSI) || b.TIMESTAMP.localeCompare(a.TIMESTAMP));

    res.json({ transactions: list });
  });

  app.post('/api/transactions', requireAuth(), requireRole('ADMIN', 'PETUGAS'), async (req: AuthedRequest, res) => {
    try {
      const result = await withDbLock((db) => {
        const tanggal = String(req.body?.TANGGAL_TRANSAKSI || '').trim();
        const kelasId = String(req.body?.KELAS_ID || '').trim();
        const siswaId = String(req.body?.SISWA_ID || '').trim();
        const wajib = Number(req.body?.TABUNGAN_WAJIB ?? 0);
        const reguler = Number(req.body?.TABUNGAN_REGULER ?? 0);
        const potongan = Number(req.body?.POTONGAN ?? 0);
        const keterangan = String(req.body?.KETERANGAN || '').trim();
        const sesi: SessionType = req.body?.SESI === 'SIANG' ? 'SIANG' : 'PAGI';
        const clientRequestId = String(req.body?.clientRequestId || '').trim();

        if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) {
          return { status: 400, body: { error: 'Format tanggal menabung harus YYYY-MM-DD yang valid.' } };
        }
        if (!Number.isFinite(wajib) || !Number.isFinite(reguler) || !Number.isFinite(potongan)) {
          return { status: 400, body: { error: 'Nominal harus berupa angka yang valid.' } };
        }
        if (wajib < 0 || reguler < 0 || potongan < 0) {
          return { status: 400, body: { error: 'Nominal tabungan atau potongan tidak boleh negatif.' } };
        }
        if (wajib === 0 && reguler === 0 && potongan === 0) {
          return { status: 400, body: { error: 'Masukkan minimal satu nominal transaksi.' } };
        }

        const siswa = db.SISWA.find((s) => s.SISWA_ID === siswaId && s.STATUS === 'AKTIF');
        if (!siswa) {
          return { status: 400, body: { error: 'Siswa tidak terdaftar atau berstatus nonaktif.' } };
        }
        if (siswa.KELAS_ID !== kelasId) {
          return { status: 400, body: { error: 'Kelas yang dipilih tidak sesuai dengan kelas siswa.' } };
        }

        // Duplicate prevention via clientRequestId
        if (clientRequestId && recentIdempotencyKeys.has(clientRequestId)) {
          return { status: 409, body: { error: 'Transaksi ini sudah tersimpan sebelumnya (proteksi ganda).' } };
        }

        // Duplicate prevention via 60-second identical fingerprint check
        const nowMs = Date.now();
        const duplicate = db.TRANSAKSI.find((tx) => {
          if (tx.STATUS !== 'AKTIF' || tx.JENIS_TRANSAKSI !== 'SETORAN') return false;
          const age = Math.abs(nowMs - new Date(tx.CREATED_AT).getTime());
          return (
            age <= 60_000 &&
            tx.SISWA_ID === siswaId &&
            tx.TANGGAL_TRANSAKSI === tanggal &&
            tx.TABUNGAN_WAJIB === wajib &&
            tx.TABUNGAN_REGULER === reguler &&
            tx.POTONGAN === potongan &&
            tx.SESI === sesi
          );
        });
        if (duplicate) {
          return {
            status: 409,
            body: { error: 'Transaksi identik baru saja dicatat dalam 1 menit terakhir. Cegah duplikasi.' },
          };
        }

        const totalKredit = wajib + reguler;
        const saldoDampak = totalKredit - potongan;
        const now = nowJakartaISO();
        const tx: TransaksiRecord = {
          TRANSAKSI_ID: generateId('TRX'),
          TIMESTAMP: now,
          TANGGAL_TRANSAKSI: tanggal,
          SISWA_ID: siswa.SISWA_ID,
          KELAS_ID: siswa.KELAS_ID,
          JENIS_TRANSAKSI: 'SETORAN',
          TABUNGAN_WAJIB: wajib,
          TABUNGAN_REGULER: reguler,
          POTONGAN: potongan,
          JUMLAH_PENARIKAN: 0,
          TOTAL_KREDIT: totalKredit,
          TOTAL_DEBIT: potongan,
          SALDO_DAMPAK: saldoDampak,
          KETERANGAN: keterangan,
          PENGIMPUT_ID: req.authUser!.USER_ID,
          SESI: sesi,
          STATUS: 'AKTIF',
          REFERENSI_ID: clientRequestId || '',
          CREATED_AT: now,
          UPDATED_AT: now,
        };

        db.TRANSAKSI.push(tx);
        if (clientRequestId) {
          recentIdempotencyKeys.set(clientRequestId, { createdAt: nowMs, transaksiId: tx.TRANSAKSI_ID });
        }

        appendAuditLog(
          db,
          { userId: req.authUser!.USER_ID, username: req.authUser!.USERNAME },
          'INPUT_SETORAN',
          'TRANSAKSI',
          tx.TRANSAKSI_ID,
          `Setoran ${siswa.NAMA_SISWA}: Wajib ${wajib}, Reguler ${reguler}, Potongan ${potongan}, Dampak Saldo ${saldoDampak}.`
        );
        saveDatabase(db);

        return {
          status: 201,
          body: {
            transaction: enrichTransaction(db, tx),
            updatedBalance: computeStudentBalance(db, siswa.SISWA_ID),
          },
        };
      });

      res.status(result.status).json(result.body);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan transaksi.' });
    }
  });

  app.post('/api/transactions/:transaksiId/cancel', requireAuth(), requireRole('ADMIN'), async (req: AuthedRequest, res) => {
    const transaksiId = String(req.params.transaksiId || '');
    const reason = String(req.body?.reason || 'Dibatalkan oleh Admin').trim();
    const result = await withDbLock((db) => {
      const tx = db.TRANSAKSI.find((t) => t.TRANSAKSI_ID === transaksiId);
      if (!tx) return { status: 404, body: { error: 'Transaksi tidak ditemukan.' } };
      if (tx.STATUS === 'BATAL') return { status: 400, body: { error: 'Transaksi sudah berstatus BATAL.' } };

      tx.STATUS = 'BATAL';
      tx.KETERANGAN = `${tx.KETERANGAN ? `${tx.KETERANGAN} · ` : ''}[BATAL: ${reason}]`;
      tx.UPDATED_AT = nowJakartaISO();

      appendAuditLog(
        db,
        { userId: req.authUser!.USER_ID, username: req.authUser!.USERNAME },
        'BATAL_TRANSAKSI',
        'TRANSAKSI',
        tx.TRANSAKSI_ID,
        `Membatalkan transaksi ${tx.TRANSAKSI_ID}. Alasan: ${reason}`
      );
      saveDatabase(db);
      return { status: 200, body: { transaction: enrichTransaction(db, tx) } };
    });
    res.status(result.status).json(result.body);
  });

  // =========================================================================
  // WITHDRAWALS (PENGAJUAN PENARIKAN & PERSETUJUAN ADMIN) ROUTES
  // =========================================================================

  app.get('/api/withdrawals', requireAuth(), (req: AuthedRequest, res) => {
    const db = loadDatabase();
    const allowed = getAccessibleStudentIds(db, req.authUser!);
    const statusFilter = String(req.query.status || '').trim();

    const list = db.PENGAJUAN_PENARIKAN.filter((w) => {
      if (allowed !== null && !allowed.has(w.SISWA_ID)) return false;
      if (statusFilter && w.STATUS !== statusFilter) return false;
      return true;
    })
      .map((w) => enrichWithdrawal(db, w))
      .sort((a, b) => b.TANGGAL_PENGAJUAN.localeCompare(a.TANGGAL_PENGAJUAN));

    res.json({ withdrawals: list });
  });

  app.post('/api/withdrawals', requireAuth(), requireRole('ADMIN', 'PETUGAS', 'ORANG_TUA'), async (req: AuthedRequest, res) => {
    const result = await withDbLock((db) => {
      const siswaId = String(req.body?.SISWA_ID || '').trim();
      const jumlah = Number(req.body?.JUMLAH_PENARIKAN ?? 0);
      const alasan = String(req.body?.ALASAN || '').trim();

      if (!Number.isFinite(jumlah) || jumlah <= 0) {
        return { status: 400, body: { error: 'Nominal penarikan harus lebih dari Rp0.' } };
      }
      if (!alasan) {
        return { status: 400, body: { error: 'Alasan penarikan wajib diisi.' } };
      }

      const allowed = getAccessibleStudentIds(db, req.authUser!);
      if (allowed !== null && !allowed.has(siswaId)) {
        return { status: 403, body: { error: 'Anda hanya dapat mengajukan penarikan untuk anak yang terhubung.' } };
      }

      const siswa = db.SISWA.find((s) => s.SISWA_ID === siswaId && s.STATUS === 'AKTIF');
      if (!siswa) {
        return { status: 404, body: { error: 'Siswa tidak ditemukan atau tidak aktif.' } };
      }

      const balance = computeStudentBalance(db, siswaId);
      if (jumlah > balance.saldoAkhir) {
        return {
          status: 400,
          body: {
            error: `Saldo siswa tidak mencukupi. Saldo tersedia saat ini: Rp${balance.saldoAkhir.toLocaleString('id-ID')}.`,
          },
        };
      }

      const parentRecord = db.ORANG_TUA.find((o) => o.USER_ID === req.authUser!.USER_ID);
      const pengajuan: PengajuanPenarikanRecord = {
        PENGAJUAN_ID: generateId('PNR'),
        TANGGAL_PENGAJUAN: nowJakartaISO(),
        SISWA_ID: siswa.SISWA_ID,
        ORANG_TUA_ID: parentRecord ? parentRecord.ORANG_TUA_ID : req.authUser!.USER_ID,
        JUMLAH_PENARIKAN: Math.round(jumlah),
        ALASAN: alasan,
        STATUS: 'MENUNGGU',
        CATATAN_ADMIN: '',
        DIPROSES_OLEH: '',
        TANGGAL_KEPUTUSAN: '',
        TRANSAKSI_ID: '',
      };

      db.PENGAJUAN_PENARIKAN.unshift(pengajuan);
      appendAuditLog(
        db,
        { userId: req.authUser!.USER_ID, username: req.authUser!.USERNAME },
        'AJUKAN_PENARIKAN',
        'PENARIKAN',
        pengajuan.PENGAJUAN_ID,
        `Pengajuan penarikan ${siswa.NAMA_SISWA} sebesar Rp${pengajuan.JUMLAH_PENARIKAN.toLocaleString('id-ID')} (Status: MENUNGGU).`
      );
      saveDatabase(db);
      return { status: 201, body: { withdrawal: enrichWithdrawal(db, pengajuan) } };
    });

    res.status(result.status).json(result.body);
  });

  app.post('/api/withdrawals/:pengajuanId/approve', requireAuth(), requireRole('ADMIN'), async (req: AuthedRequest, res) => {
    const pengajuanId = String(req.params.pengajuanId || '');
    const catatanAdmin = String(req.body?.CATATAN_ADMIN || '').trim();
    const sesi: SessionType = req.body?.SESI === 'SIANG' ? 'SIANG' : 'PAGI';

    const result = await withDbLock((db) => {
      const pengajuan = db.PENGAJUAN_PENARIKAN.find((w) => w.PENGAJUAN_ID === pengajuanId);
      if (!pengajuan) return { status: 404, body: { error: 'Pengajuan penarikan tidak ditemukan.' } };
      if (pengajuan.STATUS !== 'MENUNGGU') {
        return {
          status: 409,
          body: { error: `Pengajuan sudah diproses sebelumnya dengan status ${pengajuan.STATUS}.` },
        };
      }

      const siswa = db.SISWA.find((s) => s.SISWA_ID === pengajuan.SISWA_ID);
      if (!siswa) return { status: 404, body: { error: 'Data siswa tidak ditemukan.' } };

      // Re-verify latest balance atomically inside LockService equivalent
      const latestBalance = computeStudentBalance(db, siswa.SISWA_ID);
      if (pengajuan.JUMLAH_PENARIKAN > latestBalance.saldoAkhir) {
        return {
          status: 400,
          body: {
            error: `Persetujuan dibatalkan: saldo terbaru siswa (Rp${latestBalance.saldoAkhir.toLocaleString('id-ID')}) tidak mencukupi untuk penarikan Rp${pengajuan.JUMLAH_PENARIKAN.toLocaleString('id-ID')}.`,
          },
        };
      }

      const now = nowJakartaISO();
      const debitTx: TransaksiRecord = {
        TRANSAKSI_ID: generateId('TRX'),
        TIMESTAMP: now,
        TANGGAL_TRANSAKSI: todayJakarta(),
        SISWA_ID: siswa.SISWA_ID,
        KELAS_ID: siswa.KELAS_ID,
        JENIS_TRANSAKSI: 'PENARIKAN',
        TABUNGAN_WAJIB: 0,
        TABUNGAN_REGULER: 0,
        POTONGAN: 0,
        JUMLAH_PENARIKAN: pengajuan.JUMLAH_PENARIKAN,
        TOTAL_KREDIT: 0,
        TOTAL_DEBIT: pengajuan.JUMLAH_PENARIKAN,
        SALDO_DAMPAK: -pengajuan.JUMLAH_PENARIKAN,
        KETERANGAN: `Penarikan disetujui: ${pengajuan.ALASAN}${catatanAdmin ? ` (${catatanAdmin})` : ''}`,
        PENGIMPUT_ID: req.authUser!.USER_ID,
        SESI: sesi,
        STATUS: 'AKTIF',
        REFERENSI_ID: pengajuan.PENGAJUAN_ID,
        CREATED_AT: now,
        UPDATED_AT: now,
      };

      db.TRANSAKSI.push(debitTx);
      pengajuan.STATUS = 'DISETUJUI';
      pengajuan.CATATAN_ADMIN = catatanAdmin;
      pengajuan.DIPROSES_OLEH = req.authUser!.USER_ID;
      pengajuan.TANGGAL_KEPUTUSAN = now;
      pengajuan.TRANSAKSI_ID = debitTx.TRANSAKSI_ID;

      appendAuditLog(
        db,
        { userId: req.authUser!.USER_ID, username: req.authUser!.USERNAME },
        'SETUJUI_PENARIKAN',
        'PENARIKAN',
        pengajuan.PENGAJUAN_ID,
        `Menyetujui penarikan ${siswa.NAMA_SISWA} Rp${pengajuan.JUMLAH_PENARIKAN.toLocaleString('id-ID')} -> Transaksi ${debitTx.TRANSAKSI_ID}.`
      );
      saveDatabase(db);

      return {
        status: 200,
        body: {
          withdrawal: enrichWithdrawal(db, pengajuan),
          transaction: enrichTransaction(db, debitTx),
        },
      };
    });

    res.status(result.status).json(result.body);
  });

  app.post('/api/withdrawals/:pengajuanId/reject', requireAuth(), requireRole('ADMIN'), async (req: AuthedRequest, res) => {
    const pengajuanId = String(req.params.pengajuanId || '');
    const catatanAdmin = String(req.body?.CATATAN_ADMIN || '').trim();
    if (!catatanAdmin) {
      res.status(400).json({ error: 'Catatan penolakan wajib diisi agar transparan.' });
      return;
    }

    const result = await withDbLock((db) => {
      const pengajuan = db.PENGAJUAN_PENARIKAN.find((w) => w.PENGAJUAN_ID === pengajuanId);
      if (!pengajuan) return { status: 404, body: { error: 'Pengajuan penarikan tidak ditemukan.' } };
      if (pengajuan.STATUS !== 'MENUNGGU') {
        return {
          status: 409,
          body: { error: `Pengajuan sudah diproses sebelumnya dengan status ${pengajuan.STATUS}.` },
        };
      }

      pengajuan.STATUS = 'DITOLAK';
      pengajuan.CATATAN_ADMIN = catatanAdmin;
      pengajuan.DIPROSES_OLEH = req.authUser!.USER_ID;
      pengajuan.TANGGAL_KEPUTUSAN = nowJakartaISO();

      appendAuditLog(
        db,
        { userId: req.authUser!.USER_ID, username: req.authUser!.USERNAME },
        'TOLAK_PENARIKAN',
        'PENARIKAN',
        pengajuan.PENGAJUAN_ID,
        `Menolak penarikan Rp${pengajuan.JUMLAH_PENARIKAN.toLocaleString('id-ID')}. Catatan: ${catatanAdmin}`
      );
      saveDatabase(db);

      return { status: 200, body: { withdrawal: enrichWithdrawal(db, pengajuan) } };
    });

    res.status(result.status).json(result.body);
  });

  // =========================================================================
  // USERS & PARENTS (MANAJEMEN PENGGUNA) ROUTES - ADMIN ONLY
  // =========================================================================

  app.get('/api/users', requireAuth(), requireRole('ADMIN'), (_req, res) => {
    const db = loadDatabase();
    const users = db.USERS.map((u) => sanitizeUser(u, db));
    res.json({
      users,
      orangTua: db.ORANG_TUA,
      relasi: db.RELASI_ORANG_TUA,
    });
  });

  app.post('/api/users', requireAuth(), requireRole('ADMIN'), async (req: AuthedRequest, res) => {
    const result = await withDbLock((db) => {
      const username = String(req.body?.USERNAME || '').trim().toLowerCase();
      const password = String(req.body?.PASSWORD || '');
      const namaLengkap = String(req.body?.NAMA_LENGKAP || '').trim();
      const role = req.body?.ROLE;
      const email = String(req.body?.EMAIL || '').trim();
      const noHp = String(req.body?.NO_HP || '').trim();
      const assignedClassIds: string[] = Array.isArray(req.body?.assignedClassIds) ? req.body.assignedClassIds : [];
      const linkedStudents: Array<{ siswaId: string; hubungan?: string }> = Array.isArray(req.body?.linkedStudents)
        ? req.body.linkedStudents
        : [];

      if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
        return { status: 400, body: { error: 'Username harus 3-32 karakter (huruf, angka, titik, atau strip).' } };
      }
      if (password.length < 8) {
        return { status: 400, body: { error: 'Password awal minimal 8 karakter.' } };
      }
      if (!namaLengkap) {
        return { status: 400, body: { error: 'Nama lengkap wajib diisi.' } };
      }
      if (!isValidRole(role)) {
        return { status: 400, body: { error: 'Role pengguna tidak valid.' } };
      }
      if (db.USERS.some((u) => u.USERNAME.toLowerCase() === username)) {
        return { status: 409, body: { error: `Username "${username}" sudah digunakan.` } };
      }

      const { hash, salt } = hashPassword(password);
      const now = nowJakartaISO();
      const newUser: StoredUser = {
        USER_ID: generateId('USR'),
        USERNAME: username,
        PASSWORD_HASH: hash,
        SALT: salt,
        NAMA_LENGKAP: namaLengkap,
        ROLE: role,
        STATUS: 'AKTIF',
        EMAIL: email,
        TERAKHIR_LOGIN: null,
        CREATED_AT: now,
        UPDATED_AT: now,
        MUST_CHANGE_PASSWORD: role === 'ORANG_TUA' ? true : Boolean(req.body?.MUST_CHANGE_PASSWORD),
      };

      db.USERS.push(newUser);

      if (role === 'GURU' && assignedClassIds.length > 0) {
        for (const k of db.KELAS) {
          if (assignedClassIds.includes(k.KELAS_ID)) {
            k.WALI_KELAS_ID = newUser.USER_ID;
          }
        }
      }

      if (role === 'ORANG_TUA') {
        const orangTuaId = generateId('ORT');
        db.ORANG_TUA.push({
          ORANG_TUA_ID: orangTuaId,
          USER_ID: newUser.USER_ID,
          NAMA_ORANG_TUA: namaLengkap,
          NO_HP: noHp,
          EMAIL: email,
          STATUS: 'AKTIF',
          CREATED_AT: now,
        });
        for (const link of linkedStudents) {
          if (db.SISWA.some((s) => s.SISWA_ID === link.siswaId)) {
            db.RELASI_ORANG_TUA.push({
              RELASI_ID: generateId('REL'),
              ORANG_TUA_ID: orangTuaId,
              SISWA_ID: link.siswaId,
              HUBUNGAN: String(link.hubungan || 'Orang Tua').trim(),
              STATUS: 'AKTIF',
            });
          }
        }
      }

      appendAuditLog(
        db,
        { userId: req.authUser!.USER_ID, username: req.authUser!.USERNAME },
        'TAMBAH_PENGGUNA',
        'PENGGUNA',
        newUser.USER_ID,
        `Membuat akun ${newUser.USERNAME} (${newUser.ROLE}).`
      );
      saveDatabase(db);
      return { status: 201, body: { user: sanitizeUser(newUser, db) } };
    });

    res.status(result.status).json(result.body);
  });

  app.put('/api/users/:userId', requireAuth(), requireRole('ADMIN'), async (req: AuthedRequest, res) => {
    const userId = String(req.params.userId || '');
    const result = await withDbLock((db) => {
      const user = db.USERS.find((u) => u.USER_ID === userId);
      if (!user) return { status: 404, body: { error: 'Pengguna tidak ditemukan.' } };

      if (req.body?.NAMA_LENGKAP !== undefined) {
        user.NAMA_LENGKAP = String(req.body.NAMA_LENGKAP).trim() || user.NAMA_LENGKAP;
      }
      if (req.body?.EMAIL !== undefined) user.EMAIL = String(req.body.EMAIL).trim();
      if (isValidStatus(req.body?.STATUS)) {
        if (user.USER_ID === req.authUser!.USER_ID && req.body.STATUS === 'NONAKTIF') {
          return { status: 400, body: { error: 'Admin tidak dapat menonaktifkan akunnya sendiri.' } };
        }
        user.STATUS = req.body.STATUS;
      }
      if (typeof req.body?.NEW_PASSWORD === 'string' && req.body.NEW_PASSWORD.length > 0) {
        if (req.body.NEW_PASSWORD.length < 8) {
          return { status: 400, body: { error: 'Password reset minimal 8 karakter.' } };
        }
        const { hash, salt } = hashPassword(req.body.NEW_PASSWORD);
        user.PASSWORD_HASH = hash;
        user.SALT = salt;
        user.MUST_CHANGE_PASSWORD = user.ROLE === 'ORANG_TUA' ? true : Boolean(req.body?.MUST_CHANGE_PASSWORD);
      }

      if (user.ROLE === 'GURU' && Array.isArray(req.body?.assignedClassIds)) {
        const nextSet = new Set<string>(req.body.assignedClassIds);
        for (const k of db.KELAS) {
          if (k.WALI_KELAS_ID === user.USER_ID && !nextSet.has(k.KELAS_ID)) {
            k.WALI_KELAS_ID = '';
          }
          if (nextSet.has(k.KELAS_ID)) {
            k.WALI_KELAS_ID = user.USER_ID;
          }
        }
      }

      if (user.ROLE === 'ORANG_TUA' && Array.isArray(req.body?.linkedStudents)) {
        let parent = db.ORANG_TUA.find((o) => o.USER_ID === user.USER_ID);
        if (!parent) {
          parent = {
            ORANG_TUA_ID: generateId('ORT'),
            USER_ID: user.USER_ID,
            NAMA_ORANG_TUA: user.NAMA_LENGKAP,
            NO_HP: String(req.body?.NO_HP || '').trim(),
            EMAIL: user.EMAIL,
            STATUS: 'AKTIF',
            CREATED_AT: nowJakartaISO(),
          };
          db.ORANG_TUA.push(parent);
        }
        db.RELASI_ORANG_TUA = db.RELASI_ORANG_TUA.filter((r) => r.ORANG_TUA_ID !== parent!.ORANG_TUA_ID);
        for (const link of req.body.linkedStudents as Array<{ siswaId: string; hubungan?: string }>) {
          if (db.SISWA.some((s) => s.SISWA_ID === link.siswaId)) {
            db.RELASI_ORANG_TUA.push({
              RELASI_ID: generateId('REL'),
              ORANG_TUA_ID: parent.ORANG_TUA_ID,
              SISWA_ID: link.siswaId,
              HUBUNGAN: String(link.hubungan || 'Orang Tua').trim(),
              STATUS: 'AKTIF',
            });
          }
        }
      }

      user.UPDATED_AT = nowJakartaISO();
      appendAuditLog(
        db,
        { userId: req.authUser!.USER_ID, username: req.authUser!.USERNAME },
        'UBAH_PENGGUNA',
        'PENGGUNA',
        user.USER_ID,
        `Memperbarui akun ${user.USERNAME} (Status: ${user.STATUS}).`
      );
      saveDatabase(db);
      return { status: 200, body: { user: sanitizeUser(user, db) } };
    });

    res.status(result.status).json(result.body);
  });

  // =========================================================================
  // REPORTS (5 LEGACY EXCEL SHEETS) ROUTE
  // =========================================================================

  app.get('/api/reports', requireAuth(), (req: AuthedRequest, res) => {
    const db = loadDatabase();
    const allowed = getAccessibleStudentIds(db, req.authUser!);
    const kelasId = String(req.query.kelasId || '').trim();
    const siswaId = String(req.query.siswaId || '').trim();
    const month = String(req.query.month || '').trim(); // '01'..'12'
    const startDate = String(req.query.startDate || '').trim();
    const endDate = String(req.query.endDate || '').trim();

    const activeTx = db.TRANSAKSI.filter((tx) => {
      if (tx.STATUS !== 'AKTIF') return false;
      if (allowed !== null && !allowed.has(tx.SISWA_ID)) return false;
      if (kelasId && tx.KELAS_ID !== kelasId) return false;
      if (siswaId && tx.SISWA_ID !== siswaId) return false;
      if (month && tx.TANGGAL_TRANSAKSI.slice(5, 7) !== month) return false;
      if (startDate && tx.TANGGAL_TRANSAKSI < startDate) return false;
      if (endDate && tx.TANGGAL_TRANSAKSI > endDate) return false;
      return true;
    }).map((tx) => enrichTransaction(db, tx));

    // A. REKAPAN HARIAN (Grouped by Date + Class)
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
    for (const tx of activeTx) {
      const key = `${tx.TANGGAL_TRANSAKSI}__${tx.KELAS_ID}`;
      if (!dailyMap.has(key)) {
        dailyMap.set(key, {
          tanggal: tx.TANGGAL_TRANSAKSI,
          kelasId: tx.KELAS_ID,
          namaKelas: tx.NAMA_KELAS || tx.KELAS_ID,
          wajib: 0,
          reguler: 0,
          potongan: 0,
          penarikan: 0,
          totalSetoran: 0,
          jumlahTransaksi: 0,
        });
      }
      const row = dailyMap.get(key)!;
      row.jumlahTransaksi += 1;
      if (tx.JENIS_TRANSAKSI === 'SETORAN') {
        row.wajib += tx.TABUNGAN_WAJIB;
        row.reguler += tx.TABUNGAN_REGULER;
        row.potongan += tx.POTONGAN;
        row.totalSetoran += tx.TABUNGAN_WAJIB + tx.TABUNGAN_REGULER - tx.POTONGAN;
      } else {
        row.penarikan += tx.JUMLAH_PENARIKAN;
      }
    }
    const rekapanHarian = Array.from(dailyMap.values()).sort(
      (a, b) => b.tanggal.localeCompare(a.tanggal) || a.namaKelas.localeCompare(b.namaKelas)
    );

    // B. DATA URUT TGL NABUNG
    const dataUrutTanggal = [...activeTx].sort(
      (a, b) => a.TANGGAL_TRANSAKSI.localeCompare(b.TANGGAL_TRANSAKSI) || a.TIMESTAMP.localeCompare(b.TIMESTAMP)
    );

    // C. REKAPAN BULANAN (Oktober..Juni)
    const monthsDef = [
      { key: '10', label: 'Oktober' },
      { key: '11', label: 'November' },
      { key: '12', label: 'Desember' },
      { key: '01', label: 'Januari' },
      { key: '02', label: 'Februari' },
      { key: '03', label: 'Maret' },
      { key: '04', label: 'April' },
      { key: '05', label: 'Mei' },
      { key: '06', label: 'Juni' },
    ];
    const rekapanBulanan = monthsDef.map((m) => {
      const mTx = activeTx.filter((tx) => tx.TANGGAL_TRANSAKSI.slice(5, 7) === m.key);
      let wajib = 0;
      let reguler = 0;
      let potongan = 0;
      let penarikan = 0;
      let sesiPagi = 0;
      let sesiSiang = 0;
      for (const tx of mTx) {
        if (tx.JENIS_TRANSAKSI === 'SETORAN') {
          wajib += tx.TABUNGAN_WAJIB;
          reguler += tx.TABUNGAN_REGULER;
          potongan += tx.POTONGAN;
          const net = tx.TABUNGAN_WAJIB + tx.TABUNGAN_REGULER - tx.POTONGAN;
          if (tx.SESI === 'SIANG') sesiSiang += net;
          else sesiPagi += net;
        } else {
          penarikan += tx.JUMLAH_PENARIKAN;
        }
      }
      return {
        bulanKey: m.key,
        bulan: m.label,
        wajib,
        reguler,
        potongan,
        penarikan,
        sesiPagi,
        sesiSiang,
        neto: wajib + reguler - potongan - penarikan,
        jumlahTransaksi: mTx.length,
      };
    });

    // D. REKAPAN SISWA BULANAN
    const scopedStudents = db.SISWA.filter((s) => {
      if (allowed !== null && !allowed.has(s.SISWA_ID)) return false;
      if (kelasId && s.KELAS_ID !== kelasId) return false;
      if (siswaId && s.SISWA_ID !== siswaId) return false;
      return true;
    }).sort((a, b) => a.NAMA_SISWA.localeCompare(b.NAMA_SISWA, 'id'));

    const rekapanSiswaBulanan = scopedStudents.map((s) => {
      const kelas = db.KELAS.find((k) => k.KELAS_ID === s.KELAS_ID);
      const stTx = activeTx.filter((tx) => tx.SISWA_ID === s.SISWA_ID);
      const perBulan: Record<string, { wajib: number; reguler: number; potongan: number; penarikan: number; neto: number }> =
        {};
      let totalWajib = 0;
      let totalReguler = 0;
      let totalPotongan = 0;
      let totalPenarikan = 0;

      for (const tx of stTx) {
        const mm = tx.TANGGAL_TRANSAKSI.slice(5, 7);
        if (!perBulan[mm]) {
          perBulan[mm] = { wajib: 0, reguler: 0, potongan: 0, penarikan: 0, neto: 0 };
        }
        if (tx.JENIS_TRANSAKSI === 'SETORAN') {
          perBulan[mm].wajib += tx.TABUNGAN_WAJIB;
          perBulan[mm].reguler += tx.TABUNGAN_REGULER;
          perBulan[mm].potongan += tx.POTONGAN;
          perBulan[mm].neto += tx.TABUNGAN_WAJIB + tx.TABUNGAN_REGULER - tx.POTONGAN;
          totalWajib += tx.TABUNGAN_WAJIB;
          totalReguler += tx.TABUNGAN_REGULER;
          totalPotongan += tx.POTONGAN;
        } else {
          perBulan[mm].penarikan += tx.JUMLAH_PENARIKAN;
          perBulan[mm].neto -= tx.JUMLAH_PENARIKAN;
          totalPenarikan += tx.JUMLAH_PENARIKAN;
        }
      }

      const fullBalance = computeStudentBalance(db, s.SISWA_ID);
      return {
        siswaId: s.SISWA_ID,
        namaSiswa: s.NAMA_SISWA,
        kelasId: s.KELAS_ID,
        namaKelas: kelas?.NAMA_KELAS || s.KELAS_ID,
        perBulan,
        totalWajib,
        totalReguler,
        totalPotongan,
        totalPenarikan,
        totalPeriode: totalWajib + totalReguler - totalPotongan - totalPenarikan,
        saldoAkhir: fullBalance.saldoAkhir,
      };
    });

    res.json({
      rekapanHarian,
      dataUrutTanggal,
      rekapanBulanan,
      rekapanSiswaBulanan,
    });
  });

  // =========================================================================
  // EXCEL MIGRATION COMMIT ROUTE (ADMIN ONLY)
  // =========================================================================

  app.post('/api/migration/commit', requireAuth(), requireRole('ADMIN'), async (req: AuthedRequest, res) => {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const autoCreateUnmatched = Boolean(req.body?.autoCreateUnmatched);
    const sourceFileName = String(req.body?.sourceFileName || 'Excel Import').trim();

    if (rows.length === 0) {
      res.status(400).json({ error: 'Tidak ada baris transaksi valid untuk diimpor.' });
      return;
    }

    const result = await withDbLock((db) => {
      // Create safety automatic backup before migration
      createBackupSnapshot(
        db,
        req.authUser!.USERNAME,
        'OTOMATIS',
        `Backup otomatis sebelum migrasi Excel (${sourceFileName})`
      );

      let importedTransactions = 0;
      let createdStudents = 0;
      let skippedDuplicates = 0;
      let unmatchedRows = 0;
      let totalWajibImported = 0;
      let totalRegulerImported = 0;
      let totalPotonganImported = 0;
      const now = nowJakartaISO();

      for (const row of rows) {
        const namaSiswa = String(row?.namaSiswa || '').trim();
        const normalizedClass = normalizeClassName(String(row?.kelas || ''));
        const kelas = db.KELAS.find((k) => k.NAMA_KELAS === normalizedClass || k.KELAS_ID === normalizedClass);
        const tanggal = String(row?.tanggalTransaksi || '').trim();
        const timestamp = String(row?.timestamp || now).trim();
        const wajib = Math.max(0, Number(row?.tabunganWajib) || 0);
        const reguler = Math.max(0, Number(row?.tabunganReguler) || 0);
        const potongan = Math.max(0, Number(row?.potongan) || 0);
        const keterangan = String(row?.keterangan || '').trim();
        const pengimput = String(row?.pengimput || req.authUser!.NAMA_LENGKAP).trim();
        const sesi: SessionType = String(row?.sesi || '').toUpperCase().includes('SIANG') ? 'SIANG' : 'PAGI';
        const fingerprint = String(row?.fingerprint || `${timestamp}|${normalizedClass}|${namaSiswa}|${tanggal}|${wajib}|${reguler}|${potongan}`);

        if (!namaSiswa || !kelas || !/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) {
          unmatchedRows += 1;
          continue;
        }

        // Check duplicate by REFERENSI_ID fingerprint
        if (db.TRANSAKSI.some((t) => t.REFERENSI_ID === fingerprint)) {
          skippedDuplicates += 1;
          continue;
        }

        let siswa = db.SISWA.find(
          (s) => s.NAMA_SISWA.toLowerCase() === namaSiswa.toLowerCase() && s.KELAS_ID === kelas.KELAS_ID
        );
        if (!siswa) {
          siswa = db.SISWA.find((s) => s.NAMA_SISWA.toLowerCase() === namaSiswa.toLowerCase());
        }

        if (!siswa) {
          if (!autoCreateUnmatched) {
            unmatchedRows += 1;
            continue;
          }
          siswa = {
            SISWA_ID: generateId('SIS'),
            NIS: '',
            NISN: '',
            NAMA_SISWA: namaSiswa,
            KELAS_ID: kelas.KELAS_ID,
            NAMA_AYAH: '',
            NAMA_IBU: '',
            NO_HP_ORANG_TUA: '',
            STATUS: 'AKTIF',
            CREATED_AT: now,
            UPDATED_AT: now,
          };
          db.SISWA.push(siswa);
          createdStudents += 1;
        }

        const totalKredit = wajib + reguler;
        const saldoDampak = totalKredit - potongan;
        db.TRANSAKSI.push({
          TRANSAKSI_ID: generateId('TRX'),
          TIMESTAMP: timestamp,
          TANGGAL_TRANSAKSI: tanggal,
          SISWA_ID: siswa.SISWA_ID,
          KELAS_ID: kelas.KELAS_ID,
          JENIS_TRANSAKSI: 'SETORAN',
          TABUNGAN_WAJIB: wajib,
          TABUNGAN_REGULER: reguler,
          POTONGAN: potongan,
          JUMLAH_PENARIKAN: 0,
          TOTAL_KREDIT: totalKredit,
          TOTAL_DEBIT: potongan,
          SALDO_DAMPAK: saldoDampak,
          KETERANGAN: keterangan ? `${keterangan} [Migrasi: ${pengimput}]` : `[Migrasi: ${pengimput}]`,
          PENGIMPUT_ID: req.authUser!.USER_ID,
          PENGIMPUT_NAMA: pengimput,
          SESI: sesi,
          STATUS: 'AKTIF',
          REFERENSI_ID: fingerprint,
          CREATED_AT: now,
          UPDATED_AT: now,
        });

        importedTransactions += 1;
        totalWajibImported += wajib;
        totalRegulerImported += reguler;
        totalPotonganImported += potongan;
      }

      appendAuditLog(
        db,
        { userId: req.authUser!.USER_ID, username: req.authUser!.USERNAME },
        'MIGRASI_EXCEL',
        'MIGRASI',
        sourceFileName,
        `Impor ${importedTransactions} transaksi, ${createdStudents} siswa baru, ${skippedDuplicates} duplikat dilewati, ${unmatchedRows} belum cocok.`
      );
      saveDatabase(db);

      return {
        status: 200,
        body: {
          importedTransactions,
          createdStudents,
          skippedDuplicates,
          unmatchedRows,
          totalWajibImported,
          totalRegulerImported,
          totalPotonganImported,
          totalNetoImported: totalWajibImported + totalRegulerImported - totalPotonganImported,
        },
      };
    });

    res.status(result.status).json(result.body);
  });

  // =========================================================================
  // SETTINGS, BACKUP, RESTORE, AND AUDIT LOG ROUTES
  // =========================================================================

  app.get('/api/settings', requireAuth(), (_req, res) => {
    const db = loadDatabase();
    res.json({ settings: db.PENGATURAN });
  });

  app.put('/api/settings', requireAuth(), requireRole('ADMIN'), async (req: AuthedRequest, res) => {
    const allowedKeys = [
      'NAMA_SEKOLAH',
      'ALAMAT_SEKOLAH',
      'KEPALA_SEKOLAH',
      'TAHUN_PELAJARAN',
      'NOMINAL_TABUNGAN_WAJIB',
      'JAM_SESI_PAGI',
      'JAM_SESI_SIANG',
      'GAS_WEBAPP_URL',
      'LOGO_SEKOLAH',
    ];
    const safeLogoPattern = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
    if (req.body?.LOGO_SEKOLAH !== undefined) {
      const logoVal = String(req.body.LOGO_SEKOLAH).trim();
      if (logoVal !== '') {
        if (logoVal.length > 750_000) {
          res.status(400).json({ error: 'Ukuran logo terlalu besar. Gunakan gambar maksimal 500 KB.' });
          return;
        }
        if (!safeLogoPattern.test(logoVal)) {
          res.status(400).json({ error: 'Format logo harus berupa gambar PNG, JPG, atau WebP.' });
          return;
        }
      }
    }
    const result = await withDbLock((db) => {
      for (const key of allowedKeys) {
        if (req.body?.[key] !== undefined) {
          db.PENGATURAN[key] = String(req.body[key]).trim();
        }
      }
      appendAuditLog(
        db,
        { userId: req.authUser!.USER_ID, username: req.authUser!.USERNAME },
        'UBAH_PENGATURAN',
        'PENGATURAN',
        'SCHOOL_CONFIG',
        'Memperbarui pengaturan identitas, logo lembaga, dan konfigurasi SITAB.'
      );
      saveDatabase(db);
      return { status: 200, body: { settings: db.PENGATURAN } };
    });
    res.status(result.status).json(result.body);
  });

  app.get('/api/backups', requireAuth(), requireRole('ADMIN'), (_req, res) => {
    const db = loadDatabase();
    res.json({ backups: db.BACKUP_LOG });
  });

  app.post('/api/backups', requireAuth(), requireRole('ADMIN'), async (req: AuthedRequest, res) => {
    const keterangan = String(req.body?.keterangan || 'Backup manual oleh Admin').trim();
    const result = await withDbLock((db) => {
      const record = createBackupSnapshot(db, req.authUser!.USERNAME, 'MANUAL', keterangan);
      appendAuditLog(
        db,
        { userId: req.authUser!.USER_ID, username: req.authUser!.USERNAME },
        'BACKUP_MANUAL',
        'BACKUP',
        record.BACKUP_ID,
        `Membuat cadangan database (${record.TOTAL_SISWA} siswa, ${record.TOTAL_TRANSAKSI} transaksi).`
      );
      saveDatabase(db);
      return { status: 201, body: { backup: record } };
    });
    res.status(result.status).json(result.body);
  });

  app.get('/api/backups/:backupId/download', requireAuth(), requireRole('ADMIN'), (req, res) => {
    try {
      const filePath = resolveBackupFilePath(String(req.params.backupId || ''));
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'File backup tidak ditemukan di server.' });
        return;
      }
      res.download(filePath, `${req.params.backupId}.json`);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'ID backup tidak valid.' });
    }
  });

  app.post('/api/backups/:backupId/restore', requireAuth(), requireRole('ADMIN'), async (req: AuthedRequest, res) => {
    try {
      const filePath = resolveBackupFilePath(String(req.params.backupId || ''));
      if (!fs.existsSync(filePath)) {
        res.status(404).json({ error: 'File backup tidak ditemukan di server.' });
        return;
      }
      const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      const snapshot = raw?.database as DatabaseSchema | undefined;
      if (!snapshot || !Array.isArray(snapshot.USERS) || !Array.isArray(snapshot.KELAS)) {
        res.status(400).json({ error: 'Format file backup tidak valid.' });
        return;
      }

      await withDbLock((currentDb) => {
        const preservedBackups = currentDb.BACKUP_LOG;
        snapshot.BACKUP_LOG = preservedBackups;
        appendAuditLog(
          snapshot,
          { userId: req.authUser!.USER_ID, username: req.authUser!.USERNAME },
          'PULIHKAN_BACKUP',
          'BACKUP',
          String(req.params.backupId),
          `Memulihkan database dari backup ${req.params.backupId}.`
        );
        saveDatabase(snapshot);
      });

      res.json({ ok: true, message: 'Database berhasil dipulihkan dari backup.' });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memulihkan backup.' });
    }
  });

  app.get('/api/audit-logs', requireAuth(), requireRole('ADMIN'), (req, res) => {
    const db = loadDatabase();
    const modul = String(req.query.modul || '').trim();
    const search = String(req.query.search || '').trim().toLowerCase();
    const logs = db.AUDIT_LOG.filter((l) => {
      if (modul && l.MODUL !== modul) return false;
      if (search) {
        const hay = `${l.USERNAME} ${l.AKTIVITAS} ${l.MODUL} ${l.REFERENSI} ${l.KETERANGAN}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    }).slice(0, 300);

    res.json({ logs });
  });

  // Ensure unmatched /api/* routes never fall through to Vite HTML
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api')) {
      const msg = err instanceof Error ? err.message : 'Terjadi kesalahan pada server API.';
      res.status(500).json({ error: msg });
      return;
    }
    next(err);
  });

  return app;
}

async function startServer() {
  const app = createApiApp();

  // =========================================================================
  // VITE DEV MIDDLEWARE / PRODUCTION STATIC SERVING
  // =========================================================================

  const serverDir = path.dirname(fileURLToPath(import.meta.url));
  const distDir = path.resolve(serverDir, 'dist');
  const useProductionStatic =
    process.env.NODE_ENV === 'production' ||
    (process.env.NODE_ENV !== 'development' && fs.existsSync(path.resolve(distDir, 'index.html')));

  if (!useProductionStatic) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SITAB server listening on http://0.0.0.0:${PORT}`);
  });
}

const isServerlessRuntime = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const isDirectExecution =
  !isServerlessRuntime &&
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  startServer().catch((err) => {
    console.error('Failed to start SITAB server:', err);
    process.exit(1);
  });
}
