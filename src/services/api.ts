import type {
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
} from '../types';

let inMemoryToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;

export function setApiToken(token: string | null): void {
  inMemoryToken = token;
}

export function getApiToken(): string | null {
  return inMemoryToken;
}

export function onApiUnauthorized(handler: () => void): void {
  unauthorizedHandler = handler;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let activeApiPrefix: '/sitab-api' | '/api' = '/sitab-api';

function resolveApiPath(path: string, prefix: '/sitab-api' | '/api' = activeApiPrefix): string {
  if (path.startsWith('/api/')) {
    return `${prefix}${path.slice('/api'.length)}`;
  }
  return path;
}

function extractErrorMessage(data: Record<string, unknown> | null): string | null {
  if (!data) return null;
  if (typeof data.error === 'string' && data.error.trim()) return data.error;
  if (data.error && typeof data.error === 'object' && !Array.isArray(data.error)) {
    const nested = data.error as Record<string, unknown>;
    if (typeof nested.message === 'string' && nested.message.trim()) return nested.message;
  }
  if (typeof data.message === 'string' && data.message.trim()) return data.message;
  if (typeof data.detail === 'string' && data.detail.trim()) return data.detail;
  return null;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  retryCount = 0,
  triedFallbackPrefix = false
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('Accept', 'application/json');
  if (!headers.has('Content-Type') && options.body && typeof options.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const targetUrl = resolveApiPath(path);
  const response = await fetch(targetUrl, {
    credentials: 'include',
    ...options,
    headers,
  });

  const isSitabServer = response.headers.get('X-Sitab-Api') === '1';

  // If primary prefix returned a non-SITAB 404 (e.g. proxy rule or older server), automatically try alternate prefix
  if (response.status === 404 && !isSitabServer && !triedFallbackPrefix && path.startsWith('/api/')) {
    activeApiPrefix = activeApiPrefix === '/sitab-api' ? '/api' : '/sitab-api';
    return request<T>(path, options, retryCount, true);
  }

  const rawText = await response.text();
  let data: Record<string, unknown> | null = null;
  if (rawText) {
    try {
      const parsed: unknown = JSON.parse(rawText);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const method = (options.method || 'GET').toUpperCase();
    if (
      method === 'GET' &&
      retryCount < 1 &&
      (response.status === 502 || response.status === 503 || response.status === 504)
    ) {
      await new Promise((resolve) => setTimeout(resolve, 900));
      return request<T>(path, options, retryCount + 1, triedFallbackPrefix);
    }
    if (response.status === 401 && unauthorizedHandler) {
      unauthorizedHandler();
    }
    const extracted = extractErrorMessage(data);
    let errMsg = extracted || `Permintaan gagal dengan kode ${response.status}.`;
    if (response.status === 404 && !isSitabServer) {
      errMsg = extracted
        ? `Server backend SITAB tidak ditemukan (404: ${extracted}). Muat ulang halaman atau buka tautan pratinjau aplikasi.`
        : 'Server backend SITAB tidak merespons (404). Muat ulang halaman atau pastikan aplikasi dijalankan melalui server penuh.';
    }
    const errCode = data && typeof data.code === 'string' ? data.code : undefined;
    throw new ApiError(errMsg, response.status, errCode);
  }

  if (data === null) {
    if (retryCount < 1) {
      await new Promise((resolve) => setTimeout(resolve, 900));
      return request<T>(path, options, retryCount + 1, triedFallbackPrefix);
    }
    throw new ApiError(
      'Server sedang memuat ulang atau sesi pratinjau perlu disegarkan. Silakan muat ulang halaman lalu coba kembali.',
      502
    );
  }

  return data as T;
}

export interface BootstrapStatusResponse {
  needsSetup: boolean;
  schoolName: string;
  schoolAddress: string;
  academicYear: string;
  schoolLogo?: string;
}

export interface LoginResponse {
  token: string;
  expiresAt: number;
  user: SafeUser;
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

export const api = {
  getBootstrapStatus: () => request<BootstrapStatusResponse>('/api/auth/bootstrap-status'),

  bootstrapAdmin: (payload: {
    username: string;
    namaLengkap: string;
    email?: string;
    password: string;
  }) =>
    request<LoginResponse>('/api/auth/bootstrap', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (username: string, password: string) =>
    request<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),

  parentLogin: (nis: string, namaSiswa: string) =>
    request<LoginResponse>('/api/auth/parent-login', {
      method: 'POST',
      body: JSON.stringify({ nis, namaSiswa }),
    }),

  me: () => request<{ user: SafeUser; settings: PengaturanMap }>('/api/auth/me'),

  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ user: SafeUser }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  getDashboard: () => request<DashboardData>('/api/dashboard'),

  getClasses: () => request<{ classes: KelasRecord[] }>('/api/classes'),

  updateClass: (kelasId: string, payload: { WALI_KELAS_ID?: string; STATUS?: 'AKTIF' | 'NONAKTIF' }) =>
    request<{ kelas: KelasRecord }>(`/api/classes/${encodeURIComponent(kelasId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  getStudents: (params?: { kelasId?: string; search?: string; includeInactive?: boolean }) => {
    const qs = new URLSearchParams();
    if (params?.kelasId) qs.set('kelasId', params.kelasId);
    if (params?.search) qs.set('search', params.search);
    if (params?.includeInactive) qs.set('includeInactive', 'true');
    const query = qs.toString();
    return request<{ students: SiswaRecord[] }>(`/api/students${query ? `?${query}` : ''}`);
  },

  getStudentLedger: (siswaId: string) =>
    request<{
      student: SiswaRecord;
      transactions: TransaksiRecord[];
      withdrawals: PengajuanPenarikanRecord[];
    }>(`/api/students/${encodeURIComponent(siswaId)}/ledger`),

  createStudent: (payload: {
    NIS?: string;
    NISN?: string;
    NAMA_SISWA: string;
    KELAS_ID: string;
    NAMA_AYAH?: string;
    NAMA_IBU?: string;
    NO_HP_ORANG_TUA?: string;
  }) =>
    request<{ student: SiswaRecord }>('/api/students', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  importStudents: (students: Array<Record<string, unknown>>) =>
    request<{ inserted: number; skipped: number }>('/api/students/import', {
      method: 'POST',
      body: JSON.stringify({ students }),
    }),

  updateStudent: (
    siswaId: string,
    payload: Partial<
      Pick<
        SiswaRecord,
        'NIS' | 'NISN' | 'NAMA_SISWA' | 'KELAS_ID' | 'NAMA_AYAH' | 'NAMA_IBU' | 'NO_HP_ORANG_TUA' | 'STATUS'
      >
    >
  ) =>
    request<{ student: SiswaRecord }>(`/api/students/${encodeURIComponent(siswaId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  getTransactions: (params?: {
    kelasId?: string;
    siswaId?: string;
    sesi?: string;
    startDate?: string;
    endDate?: string;
    search?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.kelasId) qs.set('kelasId', params.kelasId);
    if (params?.siswaId) qs.set('siswaId', params.siswaId);
    if (params?.sesi) qs.set('sesi', params.sesi);
    if (params?.startDate) qs.set('startDate', params.startDate);
    if (params?.endDate) qs.set('endDate', params.endDate);
    if (params?.search) qs.set('search', params.search);
    const query = qs.toString();
    return request<{ transactions: TransaksiRecord[] }>(`/api/transactions${query ? `?${query}` : ''}`);
  },

  createTransaction: (payload: {
    TANGGAL_TRANSAKSI: string;
    KELAS_ID: string;
    SISWA_ID: string;
    TABUNGAN_WAJIB: number;
    TABUNGAN_REGULER: number;
    POTONGAN: number;
    KETERANGAN: string;
    SESI: SessionType;
    clientRequestId: string;
  }) =>
    request<{ transaction: TransaksiRecord; updatedBalance: StudentBalanceSummary }>('/api/transactions', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  cancelTransaction: (transaksiId: string, reason: string) =>
    request<{ transaction: TransaksiRecord }>(
      `/api/transactions/${encodeURIComponent(transaksiId)}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    ),

  getWithdrawals: (status?: string) => {
    const qs = status ? `?status=${encodeURIComponent(status)}` : '';
    return request<{ withdrawals: PengajuanPenarikanRecord[] }>(`/api/withdrawals${qs}`);
  },

  createWithdrawal: (payload: { SISWA_ID: string; JUMLAH_PENARIKAN: number; ALASAN: string }) =>
    request<{ withdrawal: PengajuanPenarikanRecord }>('/api/withdrawals', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  approveWithdrawal: (pengajuanId: string, payload: { CATATAN_ADMIN?: string; SESI?: SessionType }) =>
    request<{ withdrawal: PengajuanPenarikanRecord; transaction: TransaksiRecord }>(
      `/api/withdrawals/${encodeURIComponent(pengajuanId)}/approve`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  rejectWithdrawal: (pengajuanId: string, CATATAN_ADMIN: string) =>
    request<{ withdrawal: PengajuanPenarikanRecord }>(
      `/api/withdrawals/${encodeURIComponent(pengajuanId)}/reject`,
      {
        method: 'POST',
        body: JSON.stringify({ CATATAN_ADMIN }),
      }
    ),

  getUsers: () =>
    request<{ users: SafeUser[]; orangTua: OrangTuaRecord[]; relasi: RelasiOrangTuaRecord[] }>('/api/users'),

  createUser: (payload: {
    USERNAME: string;
    PASSWORD: string;
    NAMA_LENGKAP: string;
    ROLE: Role;
    EMAIL?: string;
    NO_HP?: string;
    MUST_CHANGE_PASSWORD?: boolean;
    assignedClassIds?: string[];
    linkedStudents?: Array<{ siswaId: string; hubungan?: string }>;
  }) =>
    request<{ user: SafeUser }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateUser: (
    userId: string,
    payload: {
      NAMA_LENGKAP?: string;
      EMAIL?: string;
      STATUS?: 'AKTIF' | 'NONAKTIF';
      NEW_PASSWORD?: string;
      MUST_CHANGE_PASSWORD?: boolean;
      assignedClassIds?: string[];
      linkedStudents?: Array<{ siswaId: string; hubungan?: string }>;
    }
  ) =>
    request<{ user: SafeUser }>(`/api/users/${encodeURIComponent(userId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  getReports: (params?: {
    kelasId?: string;
    siswaId?: string;
    month?: string;
    startDate?: string;
    endDate?: string;
  }) => {
    const qs = new URLSearchParams();
    if (params?.kelasId) qs.set('kelasId', params.kelasId);
    if (params?.siswaId) qs.set('siswaId', params.siswaId);
    if (params?.month) qs.set('month', params.month);
    if (params?.startDate) qs.set('startDate', params.startDate);
    if (params?.endDate) qs.set('endDate', params.endDate);
    const query = qs.toString();
    return request<ReportsResponse>(`/api/reports${query ? `?${query}` : ''}`);
  },

  commitMigration: (payload: {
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
  }) =>
    request<{
      importedTransactions: number;
      createdStudents: number;
      skippedDuplicates: number;
      unmatchedRows: number;
      totalWajibImported: number;
      totalRegulerImported: number;
      totalPotonganImported: number;
      totalNetoImported: number;
    }>('/api/migration/commit', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSettings: () => request<{ settings: PengaturanMap }>('/api/settings'),

  updateSettings: (payload: Partial<PengaturanMap>) =>
    request<{ settings: PengaturanMap }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  getBackups: () => request<{ backups: BackupRecord[] }>('/api/backups'),

  createBackup: (keterangan: string) =>
    request<{ backup: BackupRecord }>('/api/backups', {
      method: 'POST',
      body: JSON.stringify({ keterangan }),
    }),

  restoreBackup: (backupId: string) =>
    request<{ ok: boolean; message: string }>(`/api/backups/${encodeURIComponent(backupId)}/restore`, {
      method: 'POST',
    }),

  downloadBackup: async (backupId: string): Promise<void> => {
    const headers = new Headers();
    if (inMemoryToken) {
      headers.set('Authorization', `Bearer ${inMemoryToken}`);
    }
    const res = await fetch(resolveApiPath(`/api/backups/${encodeURIComponent(backupId)}/download`), {
      credentials: 'include',
      headers,
    });
    if (!res.ok) {
      throw new ApiError('Gagal mengunduh file backup.', res.status);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${backupId}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  getAuditLogs: (params?: { modul?: string; search?: string }) => {
    const qs = new URLSearchParams();
    if (params?.modul) qs.set('modul', params.modul);
    if (params?.search) qs.set('search', params.search);
    const query = qs.toString();
    return request<{ logs: AuditLogRecord[] }>(`/api/audit-logs${query ? `?${query}` : ''}`);
  },
};
