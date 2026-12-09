export type Role = 'ADMIN' | 'PETUGAS' | 'GURU' | 'ORANG_TUA';
export type AccountStatus = 'AKTIF' | 'NONAKTIF';
export type SessionType = 'PAGI' | 'SIANG';
export type TransactionType = 'SETORAN' | 'PENARIKAN';
export type TransactionStatus = 'AKTIF' | 'BATAL';
export type WithdrawalStatus = 'MENUNGGU' | 'DISETUJUI' | 'DITOLAK';

export interface SafeUser {
  USER_ID: string;
  USERNAME: string;
  NAMA_LENGKAP: string;
  ROLE: Role;
  STATUS: AccountStatus;
  EMAIL: string;
  TERAKHIR_LOGIN: string | null;
  CREATED_AT: string;
  UPDATED_AT: string;
  MUST_CHANGE_PASSWORD: boolean;
  assignedClassIds?: string[];
  linkedStudentIds?: string[];
}

export interface KelasRecord {
  KELAS_ID: string;
  NAMA_KELAS: string;
  TINGKAT: number;
  WALI_KELAS_ID: string;
  WALI_KELAS_NAMA?: string;
  STATUS: AccountStatus;
  jumlahSiswa?: number;
  totalSaldo?: number;
}

export interface StudentBalanceSummary {
  totalWajib: number;
  totalReguler: number;
  totalPotongan: number;
  totalPenarikan: number;
  saldoAkhir: number;
  jumlahTransaksi: number;
}

export interface SiswaRecord {
  SISWA_ID: string;
  NIS: string;
  NISN: string;
  NAMA_SISWA: string;
  KELAS_ID: string;
  NAMA_KELAS?: string;
  NAMA_AYAH: string;
  NAMA_IBU: string;
  NO_HP_ORANG_TUA: string;
  STATUS: AccountStatus;
  CREATED_AT: string;
  UPDATED_AT: string;
  saldo?: StudentBalanceSummary;
}

export interface OrangTuaRecord {
  ORANG_TUA_ID: string;
  USER_ID: string;
  NAMA_ORANG_TUA: string;
  NO_HP: string;
  EMAIL: string;
  STATUS: AccountStatus;
  CREATED_AT: string;
}

export interface RelasiOrangTuaRecord {
  RELASI_ID: string;
  ORANG_TUA_ID: string;
  SISWA_ID: string;
  HUBUNGAN: string;
  STATUS: AccountStatus;
}

export interface TransaksiRecord {
  TRANSAKSI_ID: string;
  TIMESTAMP: string;
  TANGGAL_TRANSAKSI: string;
  SISWA_ID: string;
  NAMA_SISWA?: string;
  KELAS_ID: string;
  NAMA_KELAS?: string;
  JENIS_TRANSAKSI: TransactionType;
  TABUNGAN_WAJIB: number;
  TABUNGAN_REGULER: number;
  POTONGAN: number;
  JUMLAH_PENARIKAN: number;
  TOTAL_KREDIT: number;
  TOTAL_DEBIT: number;
  SALDO_DAMPAK: number;
  KETERANGAN: string;
  PENGIMPUT_ID: string;
  PENGIMPUT_NAMA?: string;
  SESI: SessionType;
  STATUS: TransactionStatus;
  REFERENSI_ID: string;
  CREATED_AT: string;
  UPDATED_AT: string;
}

export interface PengajuanPenarikanRecord {
  PENGAJUAN_ID: string;
  TANGGAL_PENGAJUAN: string;
  SISWA_ID: string;
  NAMA_SISWA?: string;
  KELAS_ID?: string;
  NAMA_KELAS?: string;
  ORANG_TUA_ID: string;
  PEMOHON_NAMA?: string;
  JUMLAH_PENARIKAN: number;
  ALASAN: string;
  STATUS: WithdrawalStatus;
  CATATAN_ADMIN: string;
  DIPROSES_OLEH: string;
  DIPROSES_OLEH_NAMA?: string;
  TANGGAL_KEPUTUSAN: string;
  TRANSAKSI_ID: string;
  saldoSiswaSaatIni?: number;
}

export interface UserInviteRecord {
  INVITE_ID: string;
  EMAIL: string;
  USERNAME: string;
  NAMA_LENGKAP: string;
  ROLE: Role;
  STATUS: AccountStatus;
  assignedClassIds?: string[];
  linkedStudentIds?: string[];
  CREATED_AT: string;
  UPDATED_AT: string;
}

export interface PengaturanMap {
  NAMA_SEKOLAH: string;
  ALAMAT_SEKOLAH: string;
  KEPALA_SEKOLAH: string;
  TAHUN_PELAJARAN: string;
  NOMINAL_TABUNGAN_WAJIB: string;
  JAM_SESI_PAGI: string;
  JAM_SESI_SIANG: string;
  GAS_WEBAPP_URL: string;
  GAS_SYNC_TOKEN?: string;
  LAST_GAS_SYNC_AT?: string;
  LOGO_SEKOLAH: string;
  [key: string]: string | undefined;
}

export interface AuditLogRecord {
  LOG_ID: string;
  TIMESTAMP: string;
  USER_ID: string;
  USERNAME: string;
  AKTIVITAS: string;
  MODUL: string;
  REFERENSI: string;
  KETERANGAN: string;
}

export interface BackupRecord {
  BACKUP_ID: string;
  CREATED_AT: string;
  CREATED_BY: string;
  TYPE: 'MANUAL' | 'OTOMATIS';
  TOTAL_SISWA: number;
  TOTAL_TRANSAKSI: number;
  FILE_SIZE_BYTES: number;
  KETERANGAN: string;
}

export interface DashboardData {
  role: Role;
  summary: {
    totalSaldo: number;
    totalWajib: number;
    totalReguler: number;
    totalPotongan: number;
    totalPenarikan: number;
    jumlahSiswa: number;
    transaksiHariIni: number;
    setoranHariIni: number;
    penarikanMenunggu: number;
  };
  monthlyTrend: Array<{
    bulan: string;
    wajib: number;
    reguler: number;
    potongan: number;
    penarikan: number;
    neto: number;
  }>;
  perClass: Array<{
    kelasId: string;
    namaKelas: string;
    saldo: number;
    siswaCount: number;
    wajib: number;
    reguler: number;
  }>;
  sessionBreakdown: Array<{
    sesi: SessionType;
    jumlahTransaksi: number;
    totalNominal: number;
  }>;
  recentTransactions: TransaksiRecord[];
  assignedClasses?: KelasRecord[];
  children?: SiswaRecord[];
  pendingWithdrawals?: PengajuanPenarikanRecord[];
}

export type ActivePage =
  | 'dashboard'
  | 'transaksi'
  | 'penarikan'
  | 'siswa'
  | 'laporan'
  | 'migrasi'
  | 'pengguna'
  | 'pengaturan'
  | 'audit';
