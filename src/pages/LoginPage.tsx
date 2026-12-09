import React, { useEffect, useState } from 'react';
import { AlertCircle, GraduationCap, LogOut, RefreshCw, ShieldCheck } from 'lucide-react';
import { SitabLogo } from '../components/SitabLogo';
import { useAuth } from '../hooks/useAuth';

function GoogleMark() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.87-3c-1.07.72-2.45 1.15-4.08 1.15-3.14 0-5.8-2.12-6.75-4.97H1.25v3.1A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.25 14.27A7.2 7.2 0 0 1 4.88 12c0-.79.14-1.56.37-2.27v-3.1H1.25A12 12 0 0 0 0 12c0 1.94.46 3.77 1.25 5.37l4-3.1z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.25 6.63l4 3.1C6.2 6.88 8.86 4.76 12 4.76z"
      />
    </svg>
  );
}

export function LoginPage() {
  const {
    firebaseUser,
    needsParentClaim,
    bootstrapStatus,
    serverError,
    retryConnection,
    signInWithGoogle,
    claimParentByNis,
    logout,
  } = useAuth();

  const [loginMode, setLoginMode] = useState<'staff' | 'parent'>('staff');
  const [nis, setNis] = useState('');
  const [namaSiswa, setNamaSiswa] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const schoolName = bootstrapStatus?.schoolName || 'MI Muslimat NU';
  const academicYear = bootstrapStatus?.academicYear || '2026/2027';

  // If user signed in with Google and has no staff invite, automatically guide them to the Wali Murid tab
  useEffect(() => {
    if (firebaseUser && needsParentClaim) {
      setLoginMode('parent');
    }
  }, [firebaseUser, needsParentClaim]);

  const handleGoogleStaffLogin = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleParentLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await claimParentByNis(nis.trim(), namaSiswa.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'NIS atau Nama Lengkap Siswa tidak ditemukan.');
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
              Digitalisasi buku tabungan dan pencatatan harian sekolah dengan penyimpanan cloud permanen,
              persetujuan penarikan berjenjang, serta sinkronisasi arsip Google Spreadsheet.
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
        <div className="w-full max-w-md mx-auto space-y-7">
          {/* Mobile Brand Header */}
          <div className="lg:hidden flex items-center justify-between pb-6 border-b border-slate-200">
            <SitabLogo size="md" variant="dark" subtitle={schoolName} logoUrl={bootstrapStatus?.schoolLogo} />
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-500">
              {schoolName} · Portal Resmi Tabungan Siswa
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1F3A]">
              Masuk ke SITAB
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              {loginMode === 'parent'
                ? 'Masukkan NIS dan Nama Lengkap putra/putri Anda lalu verifikasi dengan akun Google untuk melihat saldo dan riwayat tabungan.'
                : 'Masuk dengan akun Google terdaftar untuk Admin, Petugas Tabungan, dan Wali Kelas.'}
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

          {/* Active Google session awaiting role/NIS linkage */}
          {firebaseUser && needsParentClaim && (
            <div className="p-3.5 text-xs bg-slate-50 border border-slate-200 rounded-lg space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900">Akun Google Terhubung</div>
                  <div className="font-mono text-slate-600 truncate">{firebaseUser.email}</div>
                </div>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="h-8 px-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-md whitespace-nowrap shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Ganti Akun
                </button>
              </div>
              <p className="text-slate-600 leading-relaxed">
                Email ini belum terdaftar sebagai pengelola sekolah. Jika Anda <strong>Wali Murid</strong>, lengkapi
                NIS &amp; Nama Lengkap siswa di bawah untuk menghubungkan akun. Jika Anda <strong>Guru/Petugas</strong>,
                minta Administrator mendaftarkan email Google ini di menu Pengguna.
              </p>
            </div>
          )}

          {serverError && (
            <div
              role="alert"
              className="p-3.5 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg space-y-2.5"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                <span>{serverError}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void retryConnection()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-900 bg-white border border-amber-300 hover:bg-amber-100 rounded-md transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Coba Lagi
                </button>
                {firebaseUser && (
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
                  >
                    Keluar Akun Google
                  </button>
                )}
              </div>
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
            <div className="space-y-5">
              <div className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-lg space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#0B1F3A]">
                  <ShieldCheck className="h-4 w-4 text-[#1D4ED8]" />
                  Autentikasi Cloud Terverifikasi
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Login menggunakan akun Google menjaga sesi tetap aktif secara stabil di perangkat sekolah maupun
                  ponsel tanpa perlu memasukkan password berulang.
                </p>
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleGoogleStaffLogin()}
                className="w-full h-11 inline-flex items-center justify-center gap-2.5 px-5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shadow-xs"
              >
                <span className="inline-flex items-center justify-center h-6 w-6 rounded bg-white">
                  <GoogleMark />
                </span>
                {submitting ? 'Menghubungkan ke Google...' : 'Masuk dengan Akun Google'}
              </button>
            </div>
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
                {firebaseUser ? (
                  <GraduationCap className="h-4 w-4" />
                ) : (
                  <span className="inline-flex items-center justify-center h-5 w-5 rounded bg-white">
                    <GoogleMark />
                  </span>
                )}
                {submitting
                  ? 'Memverifikasi data siswa...'
                  : firebaseUser
                    ? 'Hubungkan & Masuk Portal Wali Murid'
                    : 'Verifikasi NIS & Masuk dengan Google'}
              </button>
            </form>
          )}

          <div className="pt-5 border-t border-slate-200 text-xs text-slate-500 leading-relaxed">
            {loginMode === 'parent'
              ? `Pastikan NIS dan Nama Lengkap siswa sesuai dengan yang terdaftar di ${schoolName}. Verifikasi hanya perlu dilakukan sekali per akun Google.`
              : `Email Google untuk Petugas Tabungan dan Wali Kelas didaftarkan oleh Administrator ${schoolName} melalui menu Manajemen Pengguna.`}
          </div>
        </div>
      </div>
    </div>
  );
}
