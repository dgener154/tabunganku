import React, { useState } from 'react';
import { AlertCircle, ArrowRight, Eye, EyeOff, GraduationCap, KeyRound, Lock, RefreshCw, ShieldCheck } from 'lucide-react';
import { SitabLogo } from '../components/SitabLogo';
import { useAuth } from '../hooks/useAuth';

export function LoginPage() {
  const { user, bootstrapStatus, serverError, retryConnection, login, parentLogin, bootstrapAdmin, changePassword, logout } = useAuth();

  // Login form state
  const [loginMode, setLoginMode] = useState<'staff' | 'parent'>('staff');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Parent (Wali Murid) NIS login state
  const [nis, setNis] = useState('');
  const [namaSiswa, setNamaSiswa] = useState('');

  // First-run Admin Setup state
  const [setupUsername, setSetupUsername] = useState('admin');
  const [setupName, setSetupName] = useState('Administrator MI Muslimat NU');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [showSetupPassword, setShowSetupPassword] = useState(false);

  // Forced password change state (Orang Tua first login)
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmNewPw, setConfirmNewPw] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const schoolName = bootstrapStatus?.schoolName || 'MI Muslimat NU';
  const academicYear = bootstrapStatus?.academicYear || '2026/2027';

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleParentLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await parentLogin(nis.trim(), namaSiswa.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'NIS atau Nama Lengkap Siswa tidak ditemukan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (setupPassword.length < 8) {
      setError('Password administrator minimal 8 karakter.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setError('Konfirmasi password tidak cocok.');
      return;
    }
    setSubmitting(true);
    try {
      await bootstrapAdmin({
        username: setupUsername.trim(),
        namaLengkap: setupName.trim(),
        email: setupEmail.trim(),
        password: setupPassword,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengaktifkan akun admin.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForceChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPw.length < 8) {
      setError('Password baru minimal 8 karakter.');
      return;
    }
    if (newPw !== confirmNewPw) {
      setError('Konfirmasi password baru tidak cocok.');
      return;
    }
    setSubmitting(true);
    try {
      await changePassword(currentPw, newPw);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memperbarui password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-[#F8FAFC]">
      {/* Left Institutional Brand Showcase */}
      <div className="hidden lg:flex lg:col-span-6 xl:col-span-7 bg-[#0B1F3A] text-white flex-col justify-between p-12 xl:p-16 relative overflow-hidden">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
        <div className="relative z-10">
          <SitabLogo
            size="lg"
            variant="light"
            subtitle="Sistem Informasi Tabungan Siswa"
            logoUrl={bootstrapStatus?.schoolLogo}
          />
        </div>

        <div className="relative z-10 max-w-xl space-y-8 my-auto py-10">
          <div className="space-y-4">
            <p className="text-sm font-medium text-[#DFB54A] tracking-wide">
              {schoolName} · Tahun Pelajaran {academicYear}
            </p>
            <h1 className="font-display text-4xl xl:text-[42px] font-bold leading-[1.15] tracking-tight text-white">
              Pengelolaan tabungan siswa yang akurat, transparan, dan terverifikasi.
            </h1>
            <p className="text-slate-300 text-base leading-relaxed">
              Digitalisasi buku tabungan dan pencatatan harian sekolah dengan perhitungan saldo otomatis,
              persetujuan penarikan berjenjang, serta akses terpisah untuk Admin, Petugas, Wali Kelas, dan Orang Tua.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-6 border-t border-white/15">
            <div>
              <div className="font-mono text-lg font-semibold text-[#DFB54A] tabular-nums">4 Peran</div>
              <div className="text-xs text-slate-300 mt-1 leading-relaxed">
                Admin, Petugas Tabungan, Wali Kelas, dan Portal Orang Tua.
              </div>
            </div>
            <div>
              <div className="font-mono text-lg font-semibold text-[#DFB54A] tabular-nums">10 Kelas</div>
              <div className="text-xs text-slate-300 mt-1 leading-relaxed">
                Kelas 1A hingga 6B dengan pemisahan sesi pagi dan siang.
              </div>
            </div>
            <div>
              <div className="font-mono text-lg font-semibold text-[#DFB54A] tabular-nums">5 Laporan</div>
              <div className="text-xs text-slate-300 mt-1 leading-relaxed">
                Rekap harian, urutan tanggal, bulanan, siswa, dan buku individu.
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-slate-400 border-t border-white/10 pt-6">
          <span>Zona Waktu: Asia/Jakarta (WIB) · Mata Uang: Rupiah (IDR)</span>
          <span>{schoolName}</span>
        </div>
      </div>

      {/* Right Authentication Column */}
      <div className="lg:col-span-6 xl:col-span-5 flex flex-col justify-center px-6 py-10 sm:px-12 lg:px-14 bg-white">
        <div className="w-full max-w-md mx-auto space-y-8">
          {/* Mobile Brand Header */}
          <div className="lg:hidden flex items-center justify-between pb-6 border-b border-slate-200">
            <SitabLogo size="md" variant="dark" subtitle={schoolName} logoUrl={bootstrapStatus?.schoolLogo} />
          </div>

          {/* MODE 1: Forced Password Change for New Parent / Reset Account */}
          {user && user.MUST_CHANGE_PASSWORD ? (
            <div className="space-y-6">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-700">
                  <KeyRound className="h-4 w-4" />
                  Keamanan Login Pertama
                </div>
                <h2 className="font-display text-2xl font-bold text-[#0B1F3A]">
                  Ganti Password Awal Anda
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Halo <span className="font-semibold text-slate-900">{user.NAMA_LENGKAP}</span>. Demi menjaga keamanan
                  data tabungan putra/putri Anda, silakan buat password baru minimal 8 karakter sebelum melanjutkan.
                </p>
              </div>

              {error && (
                <div className="flex items-start gap-2.5 p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleForceChangePassword} className="space-y-4">
                <div>
                  <label htmlFor="cur-pw" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Password Awal (dari Admin)
                  </label>
                  <input
                    id="cur-pw"
                    type="password"
                    required
                    value={currentPw}
                    onChange={(e) => setCurrentPw(e.target.value)}
                    className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-[#1D4ED8]"
                    placeholder="Masukkan password awal"
                  />
                </div>
                <div>
                  <label htmlFor="new-pw" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Password Baru (min. 8 karakter)
                  </label>
                  <input
                    id="new-pw"
                    type="password"
                    required
                    minLength={8}
                    value={newPw}
                    onChange={(e) => setNewPw(e.target.value)}
                    className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-[#1D4ED8]"
                    placeholder="Buat password baru yang kuat"
                  />
                </div>
                <div>
                  <label htmlFor="confirm-new-pw" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Konfirmasi Password Baru
                  </label>
                  <input
                    id="confirm-new-pw"
                    type="password"
                    required
                    minLength={8}
                    value={confirmNewPw}
                    onChange={(e) => setConfirmNewPw(e.target.value)}
                    className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-[#1D4ED8]"
                    placeholder="Ulangi password baru"
                  />
                </div>
                <div className="flex items-center gap-3 pt-2">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 h-11 inline-flex items-center justify-center gap-2 px-5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {submitting ? 'Menyimpan...' : 'Simpan Password & Masuk'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="h-11 px-4 text-sm font-medium text-slate-600 hover:text-slate-900 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
                  >
                    Keluar
                  </button>
                </div>
              </form>
            </div>
          ) : bootstrapStatus?.needsSetup ? (
            /* MODE 2: First-Run Admin Claim / Setup */
            <div className="space-y-6">
              <div className="space-y-2">
                <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#1D4ED8]">
                  <ShieldCheck className="h-4 w-4" />
                  Pengaturan Awal Sistem
                </div>
                <h2 className="font-display text-2xl font-bold text-[#0B1F3A]">
                  Aktivasi Akun Admin Pertama
                </h2>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Database SITAB siap digunakan. Buat kredensial Administrator utama untuk{' '}
                  <span className="font-medium text-slate-900">{schoolName}</span>. Password disimpan dalam bentuk hash
                  terenkripsi dengan salt unik.
                </p>
              </div>

              {error && (
                <div className="flex items-start gap-2.5 p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleBootstrap} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="setup-user" className="block text-sm font-medium text-slate-700 mb-1.5">
                      Username Admin
                    </label>
                    <input
                      id="setup-user"
                      type="text"
                      required
                      value={setupUsername}
                      onChange={(e) => setSetupUsername(e.target.value)}
                      className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-[#1D4ED8]"
                      placeholder="admin"
                    />
                  </div>
                  <div>
                    <label htmlFor="setup-email" className="block text-sm font-medium text-slate-700 mb-1.5">
                      Email (Opsional)
                    </label>
                    <input
                      id="setup-email"
                      type="email"
                      value={setupEmail}
                      onChange={(e) => setSetupEmail(e.target.value)}
                      className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-[#1D4ED8]"
                      placeholder="admin@mimuslimat.sch.id"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="setup-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Nama Lengkap Administrator
                  </label>
                  <input
                    id="setup-name"
                    type="text"
                    required
                    value={setupName}
                    onChange={(e) => setSetupName(e.target.value)}
                    className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-[#1D4ED8]"
                  />
                </div>

                <div>
                  <label htmlFor="setup-pw" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Password Administrator (min. 8 karakter)
                  </label>
                  <div className="relative">
                    <input
                      id="setup-pw"
                      type={showSetupPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={setupPassword}
                      onChange={(e) => setSetupPassword(e.target.value)}
                      className="w-full h-11 pl-3.5 pr-11 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-[#1D4ED8]"
                      placeholder="Minimal 8 karakter"
                    />
                    <button
                      type="button"
                      onClick={() => setShowSetupPassword((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 inline-flex items-center justify-center text-slate-500 hover:text-slate-800 rounded"
                      aria-label={showSetupPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                    >
                      {showSetupPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="setup-confirm" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Konfirmasi Password
                  </label>
                  <input
                    id="setup-confirm"
                    type={showSetupPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={setupConfirm}
                    onChange={(e) => setSetupConfirm(e.target.value)}
                    className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-[#1D4ED8]"
                    placeholder="Ulangi password administrator"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-11 inline-flex items-center justify-center gap-2 px-5 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#132C52] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                >
                  {submitting ? 'Mengaktifkan...' : 'Aktifkan Admin & Masuk ke SITAB'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            </div>
          ) : (
            /* MODE 3: Standard Login Screen */
            <div className="space-y-6">
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-500">
                  {schoolName} · Portal Resmi Tabungan Siswa
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1F3A]">
                  Masuk ke SITAB
                </h2>
                <p className="text-sm text-slate-600">
                  {loginMode === 'parent'
                    ? 'Masukkan NIS dan Nama Lengkap putra/putri Anda untuk melihat saldo dan riwayat tabungan.'
                    : 'Gunakan username dan password akun sekolah Anda untuk melanjutkan.'}
                </p>
              </div>

              {/* Segmented Login Mode Switcher */}
              <div
                role="tablist"
                aria-label="Pilih jenis akses masuk"
                className="bg-slate-100 p-1 rounded-lg grid grid-cols-2 gap-1 border border-slate-200"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={loginMode === 'staff'}
                  onClick={() => {
                    setLoginMode('staff');
                    setError(null);
                  }}
                  className={`h-10 px-3 text-xs sm:text-sm font-semibold rounded-md transition-all whitespace-nowrap ${
                    loginMode === 'staff'
                      ? 'bg-white text-[#0B1F3A] shadow-sm border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Admin / Guru
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={loginMode === 'parent'}
                  onClick={() => {
                    setLoginMode('parent');
                    setError(null);
                  }}
                  className={`h-10 px-3 text-xs sm:text-sm font-semibold rounded-md transition-all whitespace-nowrap ${
                    loginMode === 'parent'
                      ? 'bg-white text-[#0B1F3A] shadow-sm border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Wali Murid (NIS)
                </button>
              </div>

              {serverError && (
                <div
                  role="alert"
                  className="p-3.5 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg space-y-2.5"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                    <span>{serverError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void retryConnection()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-900 bg-white border border-amber-300 hover:bg-amber-100 rounded-md transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Coba Hubungkan Ulang
                  </button>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              {loginMode === 'staff' ? (
                <form onSubmit={handleLogin} className="space-y-5">
                  <div>
                    <label htmlFor="login-username" className="block text-sm font-medium text-slate-700 mb-1.5">
                      Username
                    </label>
                    <input
                      id="login-username"
                      type="text"
                      autoComplete="username"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-[#1D4ED8]"
                      placeholder="Masukkan username Anda"
                    />
                  </div>

                  <div>
                    <label htmlFor="login-password" className="block text-sm font-medium text-slate-700 mb-1.5">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full h-11 pl-3.5 pr-11 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-[#1D4ED8]"
                        placeholder="Masukkan password Anda"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 inline-flex items-center justify-center text-slate-500 hover:text-slate-800 rounded"
                        aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 inline-flex items-center justify-center gap-2 px-5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Lock className="h-4 w-4" />
                    {submitting ? 'Memverifikasi...' : 'Masuk ke Aplikasi'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleParentLogin} className="space-y-5">
                  <div>
                    <label htmlFor="parent-nis" className="block text-sm font-medium text-slate-700 mb-1.5">
                      NIS Siswa
                    </label>
                    <input
                      id="parent-nis"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      required
                      value={nis}
                      onChange={(e) => setNis(e.target.value)}
                      className="w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-[#1D4ED8]"
                      placeholder="Contoh: 2026001"
                    />
                  </div>

                  <div>
                    <label htmlFor="parent-student-name" className="block text-sm font-medium text-slate-700 mb-1.5">
                      Nama Lengkap Siswa
                    </label>
                    <input
                      id="parent-student-name"
                      type="text"
                      autoComplete="off"
                      required
                      value={namaSiswa}
                      onChange={(e) => setNamaSiswa(e.target.value)}
                      className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] focus:border-[#1D4ED8]"
                      placeholder="Sesuai data siswa di sekolah"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full h-11 inline-flex items-center justify-center gap-2 px-5 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#132C52] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <GraduationCap className="h-4 w-4" />
                    {submitting ? 'Memverifikasi...' : 'Masuk Portal Wali Murid'}
                  </button>
                </form>
              )}

              <div className="pt-5 border-t border-slate-200 text-xs text-slate-500 leading-relaxed">
                {loginMode === 'parent'
                  ? `Pastikan NIS dan Nama Lengkap siswa sesuai dengan yang terdaftar di ${schoolName}. Jika mengalami kendala masuk, hubungi Wali Kelas atau Administrator sekolah.`
                  : `Akun Pengelola (Admin, Petugas Tabungan, Wali Kelas) dan akun Orang Tua terdaftar dibuat oleh Administrator ${schoolName}. Jika lupa password, hubungi bagian administrasi sekolah.`}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
