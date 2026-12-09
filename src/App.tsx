import { useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SitabLogo } from './components/SitabLogo';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { DashboardLayout } from './layouts/DashboardLayout';
import { AuditLogPage } from './pages/AuditLogPage';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { MigrationPage } from './pages/MigrationPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsBackupPage } from './pages/SettingsBackupPage';
import { StudentsPage } from './pages/StudentsPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { UsersPage } from './pages/UsersPage';
import { WithdrawalsPage } from './pages/WithdrawalsPage';
import type { ActivePage, Role } from './types';

const PAGE_ROLES: Record<ActivePage, Role[]> = {
  dashboard: ['ADMIN', 'PETUGAS', 'GURU', 'ORANG_TUA'],
  transaksi: ['ADMIN', 'PETUGAS', 'GURU', 'ORANG_TUA'],
  penarikan: ['ADMIN', 'PETUGAS', 'ORANG_TUA'],
  siswa: ['ADMIN', 'PETUGAS', 'GURU'],
  laporan: ['ADMIN', 'PETUGAS', 'GURU', 'ORANG_TUA'],
  migrasi: ['ADMIN'],
  pengguna: ['ADMIN'],
  pengaturan: ['ADMIN'],
  audit: ['ADMIN'],
};

function SitabAppShell() {
  const { user, loading, bootstrapStatus } = useAuth();
  const [activePage, setActivePage] = useState<ActivePage>('dashboard');

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#F8FAFC] gap-4">
        <SitabLogo size="lg" variant="dark" logoUrl={bootstrapStatus?.schoolLogo} />
        <p className="text-sm text-slate-500">Memuat sistem SITAB...</p>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const resolvedPage: ActivePage = PAGE_ROLES[activePage].includes(user.ROLE)
    ? activePage
    : 'dashboard';

  return (
    <DashboardLayout activePage={resolvedPage} onNavigate={setActivePage}>
      {resolvedPage === 'dashboard' && <DashboardPage onNavigate={setActivePage} />}
      {resolvedPage === 'transaksi' && <TransactionsPage />}
      {resolvedPage === 'penarikan' && <WithdrawalsPage />}
      {resolvedPage === 'siswa' && <StudentsPage />}
      {resolvedPage === 'laporan' && <ReportsPage />}
      {resolvedPage === 'migrasi' && <MigrationPage />}
      {resolvedPage === 'pengguna' && <UsersPage />}
      {resolvedPage === 'pengaturan' && <SettingsBackupPage />}
      {resolvedPage === 'audit' && <AuditLogPage />}
    </DashboardLayout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <SitabAppShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
