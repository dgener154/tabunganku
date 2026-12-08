import { useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Printer, RefreshCw, UserPlus, Wallet } from 'lucide-react';
import { ReceiptModal } from '../components/ReceiptModal';
import { useAuth } from '../hooks/useAuth';
import { api } from '../services/api';
import type { ActivePage, DashboardData, TransaksiRecord } from '../types';
import { formatDateJakarta, formatNumber, formatRupiah, roleLabel } from '../utils/format';

interface DashboardPageProps {
  onNavigate: (page: ActivePage) => void;
}

const PIE_COLORS = ['#0B1F3A', '#1D4ED8', '#C89B2B'];

export function DashboardPage({ onNavigate }: DashboardPageProps) {
  const { user, settings } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedChildId, setSelectedChildId] = useState<string>('ALL');
  const [receiptTx, setReceiptTx] = useState<TransaksiRecord | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDashboard();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat statistik dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="h-28 bg-white border border-slate-200 rounded-xl p-5 animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-80 bg-white border border-slate-200 rounded-xl p-5 animate-pulse" />
          <div className="h-80 bg-white border border-slate-200 rounded-xl p-5 animate-pulse" />
        </div>
      </div>
    );
  }

  if (error || !data || !user) {
    return (
      <div className="bg-white border border-red-200 rounded-xl p-6 text-sm text-red-700 space-y-3">
        <p>{error || 'Data dashboard tidak tersedia.'}</p>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          className="px-4 py-2 text-sm font-semibold text-white bg-[#1D4ED8] rounded-lg"
        >
          Muat Ulang
        </button>
      </div>
    );
  }

  const isParent = user.ROLE === 'ORANG_TUA';
  const selectedChild =
    isParent && selectedChildId !== 'ALL'
      ? data.children?.find((c) => c.SISWA_ID === selectedChildId)
      : null;

  const displaySummary = selectedChild?.saldo
    ? {
        totalSaldo: selectedChild.saldo.saldoAkhir,
        totalWajib: selectedChild.saldo.totalWajib,
        totalReguler: selectedChild.saldo.totalReguler,
        totalPotongan: selectedChild.saldo.totalPotongan,
        totalPenarikan: selectedChild.saldo.totalPenarikan,
        jumlahSiswa: 1,
        transaksiHariIni: data.summary.transaksiHariIni,
        setoranHariIni: data.summary.setoranHariIni,
        penarikanMenunggu: (data.pendingWithdrawals || []).filter((w) => w.SISWA_ID === selectedChild.SISWA_ID).length,
      }
    : data.summary;

  const displayedTransactions = selectedChild
    ? data.recentTransactions.filter((t) => t.SISWA_ID === selectedChild.SISWA_ID)
    : data.recentTransactions;

  const comparisonPie = [
    { name: 'Tabungan Wajib', value: displaySummary.totalWajib },
    { name: 'Tabungan Reguler', value: displaySummary.totalReguler },
    { name: 'Potongan', value: displaySummary.totalPotongan },
  ].filter((item) => item.value > 0);

  return (
    <div className="space-y-8">
      {/* Header Greeting & Quick Refresh */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {settings?.NAMA_SEKOLAH || 'MI Muslimat NU'} · Tahun Pelajaran {settings?.TAHUN_PELAJARAN || '2026/2027'} ·{' '}
            {roleLabel(user.ROLE)}
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#0B1F3A] mt-1">
            Ringkasan Tabungan {user.ROLE === 'GURU' ? 'Kelas Binaan' : user.ROLE === 'ORANG_TUA' ? 'Anak' : 'Sekolah'}
          </h2>
        </div>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          className="h-10 inline-flex items-center gap-2 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Segarkan Data
        </button>
      </div>

      {/* Parent Multi-Child Segmented Selector */}
      {isParent && data.children && data.children.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {data.children.length > 1 && (
              <button
                type="button"
                onClick={() => setSelectedChildId('ALL')}
                className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  selectedChildId === 'ALL'
                    ? 'bg-white text-[#0B1F3A] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Semua Anak ({data.children.length})
              </button>
            )}
            {data.children.map((child) => (
              <button
                key={child.SISWA_ID}
                type="button"
                onClick={() => setSelectedChildId(child.SISWA_ID)}
                className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  selectedChildId === child.SISWA_ID
                    ? 'bg-white text-[#0B1F3A] shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {child.NAMA_SISWA} · {child.NAMA_KELAS}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Teacher Assigned Class Summary Banner (Clean unboxed surface) */}
      {user.ROLE === 'GURU' && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-slate-500">Kelas yang Ditugaskan</div>
            <div className="font-display font-bold text-lg text-[#0B1F3A] mt-0.5">
              {data.assignedClasses && data.assignedClasses.length > 0
                ? data.assignedClasses.map((k) => k.NAMA_KELAS).join(' · ')
                : 'Belum ada kelas yang ditugaskan oleh Admin'}
            </div>
          </div>
          <div className="text-xs text-slate-500">
            Hak akses dibatasi secara otomatis hanya untuk siswa pada kelas binaan Anda.
          </div>
        </div>
      )}

      {/* Empty State Onboarding for Brand-New Database */}
      {user.ROLE === 'ADMIN' && data.summary.jumlahSiswa === 0 && (
        <div className="bg-[#0B1F3A] text-white rounded-xl p-6 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-medium text-[#DFB54A]">Database SITAB Aktif & Siap Diisi</p>
            <h3 className="font-display text-xl font-bold">Mulai dengan menambahkan data siswa atau migrasi file Excel</h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              Belum ada siswa tercatat. Anda dapat menambahkan siswa satu per satu, mengimpor daftar siswa, atau
              langsung melakukan migrasi dari file <span className="font-mono text-white">TRANSAKSI TABUNGAN MI MUSLIMAT NU.xlsx</span>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('siswa')}
              className="h-11 inline-flex items-center gap-2 px-5 text-sm font-semibold text-[#0B1F3A] bg-[#DFB54A] hover:bg-[#C89B2B] rounded-lg transition-colors whitespace-nowrap"
            >
              <UserPlus className="h-4 w-4" />
              Tambah Data Siswa
            </button>
            <button
              type="button"
              onClick={() => onNavigate('migrasi')}
              className="h-11 inline-flex items-center gap-2 px-5 text-sm font-semibold text-white bg-white/10 hover:bg-white/15 border border-white/20 rounded-lg transition-colors whitespace-nowrap"
            >
              Migrasi Excel
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Primary KPI Grid (8 cards for Admin, tailored for other roles) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard
          label={isParent ? 'Total Saldo Anak' : 'Total Saldo Bersih'}
          value={formatRupiah(displaySummary.totalSaldo)}
          meta="Wajib + Reguler - Potongan - Penarikan"
          emphasis
        />
        <StatCard
          label="Total Tabungan Wajib"
          value={formatRupiah(displaySummary.totalWajib)}
          meta="Akumulasi setoran wajib aktif"
        />
        <StatCard
          label="Total Tabungan Reguler"
          value={formatRupiah(displaySummary.totalReguler)}
          meta="Akumulasi setoran sukarela"
        />
        <StatCard
          label="Total Potongan"
          value={formatRupiah(displaySummary.totalPotongan)}
          meta="Mengurangi saldo akhir secara otomatis"
          tone="amber"
        />

        <StatCard
          label="Total Penarikan Disetujui"
          value={formatRupiah(displaySummary.totalPenarikan)}
          meta="Hanya penarikan yang disetujui Admin"
          tone="red"
        />
        <StatCard
          label={isParent ? 'Jumlah Anak Terhubung' : 'Jumlah Siswa Aktif'}
          value={`${formatNumber(displaySummary.jumlahSiswa)} Siswa`}
          meta="Tercatat aktif di sistem"
        />
        <StatCard
          label="Transaksi Hari Ini"
          value={`${formatNumber(displaySummary.transaksiHariIni)} Transaksi`}
          meta={`Setoran neto: ${formatRupiah(displaySummary.setoranHariIni)}`}
        />
        <StatCard
          label="Penarikan Menunggu"
          value={`${formatNumber(displaySummary.penarikanMenunggu)} Pengajuan`}
          meta={
            user.ROLE === 'ADMIN'
              ? 'Klik untuk meninjau persetujuan'
              : 'Menunggu verifikasi Admin'
          }
          tone={displaySummary.penarikanMenunggu > 0 ? 'amber' : 'default'}
          onClick={user.ROLE !== 'GURU' ? () => onNavigate('penarikan') : undefined}
        />
      </div>

      {/* Interactive Charts Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Monthly Savings Trend */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display font-bold text-base text-[#0B1F3A]">
                Perkembangan Tabungan Bulanan
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Periode Oktober – Juni (Tabungan Wajib, Reguler, dan Neto)
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span>Wajib (Navy)</span>
              <span aria-hidden="true">·</span>
              <span>Reguler (Biru Royal)</span>
              <span aria-hidden="true">·</span>
              <span>Neto (Emas)</span>
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.monthlyTrend} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="bulan" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis
                  tick={{ fontSize: 11, fill: '#475569' }}
                  tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}rb` : String(v))}
                />
                <Tooltip
                  formatter={(value: unknown) => formatRupiah(Number(value) || 0)}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #E2E8F0',
                    fontSize: '12px',
                  }}
                />
                <Area type="monotone" dataKey="wajib" name="Tabungan Wajib" stroke="#0B1F3A" fill="#0B1F3A" fillOpacity={0.14} strokeWidth={2} />
                <Area type="monotone" dataKey="reguler" name="Tabungan Reguler" stroke="#1D4ED8" fill="#1D4ED8" fillOpacity={0.16} strokeWidth={2} />
                <Area type="monotone" dataKey="neto" name="Saldo Neto" stroke="#C89B2B" fill="#C89B2B" fillOpacity={0.12} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Wajib vs Reguler Composition */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-4">
          <div>
            <h3 className="font-display font-bold text-base text-[#0B1F3A]">
              Komposisi Wajib & Reguler
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Proporsi tabungan wajib, reguler, dan potongan
            </p>
          </div>

          {comparisonPie.length > 0 ? (
            <>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={comparisonPie}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={80}
                      paddingAngle={2}
                    >
                      {comparisonPie.map((_, index) => (
                        <Cell key={index} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value: unknown) => formatRupiah(Number(value) || 0)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2 border-t border-slate-100 pt-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600">Tabungan Wajib</span>
                  <span className="font-mono tabular-nums font-semibold text-[#0B1F3A]">
                    {formatRupiah(displaySummary.totalWajib)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Tabungan Reguler</span>
                  <span className="font-mono tabular-nums font-semibold text-[#1D4ED8]">
                    {formatRupiah(displaySummary.totalReguler)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Potongan</span>
                  <span className="font-mono tabular-nums font-semibold text-[#C89B2B]">
                    {formatRupiah(displaySummary.totalPotongan)}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-10 text-slate-500 text-sm">
              <Wallet className="h-8 w-8 text-slate-300 mb-2" />
              <p>Belum ada data setoran untuk divisualisasikan.</p>
            </div>
          )}
        </div>
      </div>

      {/* Interactive Charts Row 2 (Class Distribution + Morning vs Afternoon Session) */}
      {!isParent && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div>
              <h3 className="font-display font-bold text-base text-[#0B1F3A]">
                Saldo Tabungan per Kelas
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Perbandingan saldo akhir siswa dari Kelas 1A sampai Kelas 6B
              </p>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.perClass} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="namaKelas" tick={{ fontSize: 12, fill: '#475569' }} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#475569' }}
                    tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}rb` : String(v))}
                  />
                  <Tooltip formatter={(value: unknown) => formatRupiah(Number(value) || 0)} />
                  <Bar dataKey="saldo" name="Saldo Kelas" fill="#1D4ED8" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-4">
            <div>
              <h3 className="font-display font-bold text-base text-[#0B1F3A]">
                Transaksi Sesi Pagi & Siang
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Distribusi volume setoran berdasarkan jadwal sesi
              </p>
            </div>
            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.sessionBreakdown} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="sesi" tick={{ fontSize: 12, fill: '#475569' }} />
                  <YAxis
                    tick={{ fontSize: 11, fill: '#475569' }}
                    tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 1000)}rb` : String(v))}
                  />
                  <Tooltip formatter={(value: unknown) => formatRupiah(Number(value) || 0)} />
                  <Bar dataKey="totalNominal" name="Total Nominal" radius={[6, 6, 0, 0]}>
                    {data.sessionBreakdown.map((entry, idx) => (
                      <Cell key={entry.sesi} fill={idx === 0 ? '#0B1F3A' : '#C89B2B'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="grid grid-cols-2 gap-4 pt-3 border-t border-slate-100 text-xs">
              {data.sessionBreakdown.map((item) => (
                <div key={item.sesi}>
                  <div className="text-slate-500">Sesi {item.sesi}</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 mt-0.5">
                    {formatRupiah(item.totalNominal)}
                  </div>
                  <div className="text-slate-500 font-mono tabular-nums">
                    {formatNumber(item.jumlahTransaksi)} transaksi
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Recent Transactions Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-bold text-base text-[#0B1F3A]">Transaksi Terbaru</h3>
            <p className="text-xs text-slate-500">
              10 pencatatan tabungan dan penarikan terakhir yang berstatus aktif
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('transaksi')}
            className="text-xs font-semibold text-[#1D4ED8] hover:text-[#1E40AF] inline-flex items-center gap-1 whitespace-nowrap"
          >
            Lihat Semua Transaksi
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {displayedTransactions.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-600">Belum ada transaksi tercatat pada ruang lingkup Anda.</p>
            {(user.ROLE === 'ADMIN' || user.ROLE === 'PETUGAS') && (
              <button
                type="button"
                onClick={() => onNavigate('transaksi')}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg"
              >
                Catat Transaksi Pertama
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">Siswa · Kelas</th>
                  <th className="py-3 px-4">Jenis · Sesi</th>
                  <th className="py-3 px-4 text-right">Wajib</th>
                  <th className="py-3 px-4 text-right">Reguler</th>
                  <th className="py-3 px-4 text-right">Potongan</th>
                  <th className="py-3 px-4 text-right">Dampak Saldo</th>
                  <th className="py-3 px-4 text-right">Bukti</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedTransactions.map((tx) => (
                  <tr key={tx.TRANSAKSI_ID} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap text-slate-700 font-mono text-xs tabular-nums">
                      {formatDateJakarta(tx.TANGGAL_TRANSAKSI)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{tx.NAMA_SISWA}</div>
                      <div className="text-xs text-slate-500">
                        {tx.NAMA_KELAS} · {tx.TRANSAKSI_ID}
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs text-slate-600">
                      <span className={tx.JENIS_TRANSAKSI === 'PENARIKAN' ? 'font-semibold text-red-700' : 'font-semibold text-emerald-700'}>
                        {tx.JENIS_TRANSAKSI}
                      </span>
                      <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
                      <span>{tx.SESI}</span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {formatRupiah(tx.TABUNGAN_WAJIB)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {formatRupiah(tx.TABUNGAN_REGULER)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700">
                      {tx.POTONGAN > 0 ? `-${formatRupiah(tx.POTONGAN)}` : formatRupiah(0)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-semibold ${
                        tx.SALDO_DAMPAK >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {tx.SALDO_DAMPAK >= 0 ? '+' : ''}
                      {formatRupiah(tx.SALDO_DAMPAK)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setReceiptTx(tx)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-[#1D4ED8] hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap"
                      >
                        <Printer className="h-3.5 w-3.5" />
                        Bukti
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ReceiptModal transaction={receiptTx} settings={settings} onClose={() => setReceiptTx(null)} />
    </div>
  );
}

interface StatCardProps {
  label: string;
  value: string;
  meta: string;
  emphasis?: boolean;
  tone?: 'default' | 'amber' | 'red';
  onClick?: () => void;
}

function StatCard({ label, value, meta, emphasis, tone = 'default', onClick }: StatCardProps) {
  const valueColor = emphasis
    ? 'text-white'
    : tone === 'amber'
      ? 'text-amber-700'
      : tone === 'red'
        ? 'text-red-700'
        : 'text-[#0B1F3A]';

  const containerClasses = emphasis
    ? 'bg-[#0B1F3A] border-[#0B1F3A] text-white'
    : 'bg-white border-slate-200 text-slate-900';

  const content = (
    <>
      <div className={`text-xs font-medium ${emphasis ? 'text-slate-300' : 'text-slate-500'}`}>{label}</div>
      <div className={`font-mono tabular-nums text-xl sm:text-2xl font-bold mt-2 tracking-tight ${valueColor}`}>
        {value}
      </div>
      <div className={`text-xs mt-2 ${emphasis ? 'text-[#DFB54A]' : 'text-slate-500'}`}>{meta}</div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`text-left border rounded-xl p-5 transition-colors hover:border-[#1D4ED8] ${containerClasses}`}
      >
        {content}
      </button>
    );
  }

  return <div className={`border rounded-xl p-5 ${containerClasses}`}>{content}</div>;
}
