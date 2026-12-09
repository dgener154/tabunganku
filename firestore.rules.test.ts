/**
 * Phase 0 — Security Rules TDD Specification Runner for SITAB Firestore Rules.
 * Verifies the "Dirty Dozen" adversarial payloads documented in security_spec.md.
 */

export interface SecurityTestCase {
  id: number;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
  reason: string;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Self-Assigned Admin Privilege Escalation',
    collection: 'users/attackerUid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      USER_ID: 'attackerUid',
      USERNAME: 'attacker',
      NAMA_LENGKAP: 'Attacker',
      ROLE: 'ADMIN',
      STATUS: 'AKTIF',
      EMAIL: 'attacker@gmail.com',
      CREATED_AT: '2026-01-01T00:00:00.000Z',
      UPDATED_AT: '2026-01-01T00:00:00.000Z',
      MUST_CHANGE_PASSWORD: false,
    },
    reason: 'Uninvited users cannot assign ADMIN role; only verified invite or NIS parentLink allowed.',
  },
  {
    id: 2,
    name: 'Email Spoofing Without email_verified',
    collection: 'settings/school',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'isBootstrapAdmin() mandates request.auth.token.email_verified == true.',
  },
  {
    id: 3,
    name: 'Shadow Field Injection on Student Create',
    collection: 'students/SIS-SHADOW',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      SISWA_ID: 'SIS-SHADOW',
      NIS: '2026099',
      NISN: '',
      NAMA_SISWA: 'Siswa Uji',
      KELAS_ID: 'KLS-1A',
      NAMA_AYAH: '',
      NAMA_IBU: '',
      NO_HP_ORANG_TUA: '',
      STATUS: 'AKTIF',
      CREATED_AT: '2026-01-01T00:00:00.000Z',
      UPDATED_AT: '2026-01-01T00:00:00.000Z',
      isSuperStudent: true,
    },
    reason: 'isValidStudent() enforces strict data.keys().hasOnly(...) allowlist.',
  },
  {
    id: 4,
    name: 'Parent Directory Scraping via list on parentLinks',
    collection: 'parentLinks',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    reason: 'parentLinks explicitly denies list (allow list: if false).',
  },
  {
    id: 5,
    name: 'Cross-Class Teacher Sneak Read',
    collection: 'students/SIS-KLS-2B',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    reason: 'GURU can only read students where existing().KELAS_ID in userDoc().assignedClassIds.',
  },
  {
    id: 6,
    name: 'Cross-Child Parent Read on Transactions',
    collection: 'transactions/TRX-OTHER-CHILD',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
    reason: 'ORANG_TUA can only read transactions where existing().SISWA_ID in userDoc().linkedStudentIds.',
  },
  {
    id: 7,
    name: 'Petugas Unauthorized Withdrawal Approval',
    collection: 'withdrawals/WD-1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { STATUS: 'DISETUJUI' },
    reason: 'withdrawals update is restricted strictly to isAdmin().',
  },
  {
    id: 8,
    name: 'Petugas Direct Withdrawal Transaction',
    collection: 'transactions/TRX-WD-BYPASS',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { JENIS_TRANSAKSI: 'PENARIKAN', JUMLAH_PENARIKAN: 50000 },
    reason: 'PETUGAS can only create SETORAN transactions with JUMLAH_PENARIKAN == 0.',
  },
  {
    id: 9,
    name: 'Terminal State Tampering on Approved Withdrawal',
    collection: 'withdrawals/WD-APPROVED',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { STATUS: 'DITOLAK' },
    reason: 'withdrawals update requires existing().STATUS == "MENUNGGU".',
  },
  {
    id: 10,
    name: 'Audit Log Deletion Attempt',
    collection: 'auditLogs/LOG-1',
    operation: 'delete',
    expected: 'PERMISSION_DENIED',
    reason: 'auditLogs explicitly forbids update and delete (allow update, delete: if false).',
  },
  {
    id: 11,
    name: 'ID Poisoning with Oversized or Invalid Characters',
    collection: 'students/invalid id with spaces and $$$',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isValidId() enforces ^[a-zA-Z0-9_\\-]+$ and size <= 128.',
  },
  {
    id: 12,
    name: 'Self-Role Upgrade on Profile Update',
    collection: 'users/parentUid',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { ROLE: 'ADMIN' },
    reason: 'Non-admin user updates are locked to affectedKeys().hasOnly(["TERAKHIR_LOGIN", "UPDATED_AT", "NAMA_LENGKAP"]) or verified parentLink claims.',
  },
];
