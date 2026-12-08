import React, { useState } from 'react';
import {
  ArrowDownUp,
  BarChart3,
  ClipboardList,
  FileSpreadsheet,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Settings,
  ShieldAlert,
  UserCog,
  Wallet,
  X,
} from 'lucide-react';
import { SitabLogo } from '../components/SitabLogo';
import { useAuth } from '../hooks/useAuth';
import type { ActivePage, Role } from '../types';
import { roleLabel } from '../utils/format';

interface NavItem {
  id: ActivePage;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: Role[];
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['ADMIN', 'PETUGAS', 'GURU', 'ORANG_TUA'] },
  { id: 'transaksi', label: 'Transaksi Tabungan', icon: Wallet, roles: ['ADMIN', 'PETUGAS', 'GURU', 'ORANG_TUA'] },
  { id: 'penarikan', label: 'Penarikan Tabungan', icon: ArrowDownUp, roles: ['ADMIN', 'PETUGAS', 'ORANG_TUA'] },
  { id: 'siswa', label: 'Data Siswa & Kelas', icon: GraduationCap, roles: ['ADMIN', 'PETUGAS', 'GURU'] },
  { id: 'laporan', label: 'Laporan Keuangan', icon: BarChart3, roles: ['ADMIN', 'PETUGAS', 'GURU', 'ORANG_TUA'] },
  { id: 'migrasi', label: 'Migrasi Excel', icon: FileSpreadsheet, roles: ['ADMIN'] },
  { id: 'pengguna', label: 'Manajemen Pengguna', icon: UserCog, roles: ['ADMIN'] },
  { id: 'pengaturan', label: 'Pengaturan & Backup', icon: Settings, roles: ['ADMIN'] },
  { id: 'audit', label: 'Audit Log', icon: ClipboardList, roles: ['ADMIN'] },
];

interface DashboardLayoutProps {
  activePage: ActivePage;
  onNavigate: (page: ActivePage) => void;
  children: React.ReactNode;
}

export function DashboardLayout({ activePage, onNavigate, children }: DashboardLayoutProps) {
  const { user, settings, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!user) return null;

  const allowedItems = NAV_ITEMS.filter((item) => item.roles.includes(user.ROLE));
  const currentNav = allowedItems.find((i) => i.id === activePage) || allowedItems[0];
  const schoolName = settings?.NAMA_SEKOLAH || 'MI Muslimat NU';

  const handleSelect = (page: ActivePage) => {
    onNavigate(page);
    setMobileOpen(false);
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#0B1F3A] text-white">
      <div className="h-16 px-5 flex items-center justify-between border-b border-white/10 shrink-0">
        <SitabLogo size="sm" variant="light" subtitle={schoolName} logoUrl={settings?.LOGO_SEKOLAH} />
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
          aria-label="Tutup menu navigasi"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Navigasi utama SITAB">
        {allowedItems.map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap text-left ${
                isActive
                  ? 'bg-[#1D4ED8] text-white'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.07]'
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#DFB54A]' : 'text-slate-400'}`} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/10 space-y-3 shrink-0">
        <div className="px-1">
          <div className="text-sm font-semibold text-white truncate">{user.NAMA_LENGKAP}</div>
          <div className="text-xs text-slate-400 truncate">
            {roleLabel(user.ROLE)} · @{user.USERNAME}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void logout()}
          className="w-full h-10 inline-flex items-center justify-center gap-2 px-3 text-xs font-medium text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 rounded-lg transition-colors whitespace-nowrap"
        >
          <LogOut className="h-3.5 w-3.5" />
          Keluar dari SITAB
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-slate-900">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen no-print">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[82vw] h-full shadow-2xl z-10">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb Left — Primary Action Right */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden h-10 w-10 inline-flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 shrink-0"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-display font-bold text-[#0B1F3A] whitespace-nowrap hidden sm:inline">
                SITAB
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="font-display font-semibold text-slate-900 truncate">
                {currentNav?.label || 'Dashboard'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {(user.ROLE === 'ADMIN' || user.ROLE === 'PETUGAS') && activePage !== 'transaksi' && (
              <button
                type="button"
                onClick={() => onNavigate('transaksi')}
                className="h-10 inline-flex items-center gap-2 px-4 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                <span>Input Transaksi</span>
              </button>
            )}
            {user.ROLE === 'ORANG_TUA' && activePage !== 'penarikan' && (
              <button
                type="button"
                onClick={() => onNavigate('penarikan')}
                className="h-10 inline-flex items-center gap-2 px-4 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowDownUp className="h-4 w-4" />
                <span>Ajukan Penarikan</span>
              </button>
            )}
            {user.ROLE === 'GURU' && activePage !== 'laporan' && (
              <button
                type="button"
                onClick={() => onNavigate('laporan')}
                className="h-10 inline-flex items-center gap-2 px-4 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#132C52] rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <BarChart3 className="h-4 w-4" />
                <span>Laporan Kelas</span>
              </button>
            )}
            {user.ROLE === 'ADMIN' && activePage === 'transaksi' && (
              <button
                type="button"
                onClick={() => onNavigate('penarikan')}
                className="h-10 inline-flex items-center gap-2 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <ShieldAlert className="h-4 w-4 text-amber-600" />
                <span>Persetujuan Penarikan</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
