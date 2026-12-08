import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, ShieldCheck, XCircle } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { api } from '../services/api';
import type { KelasRecord, PengajuanPenarikanRecord, SessionType, SiswaRecord } from '../types';
import { formatDateTimeJakarta, formatRupiah, parseRupiahInput } from '../utils/format';

export function WithdrawalsPage() {
  const { user } = useAuth();
  const isAdmin = user?.ROLE === 'ADMIN';
  const canRequest = user?.ROLE === 'ADMIN' || user?.ROLE === 'PETUGAS' || user?.ROLE === 'ORANG_TUA';

  const [classes, setClasses] = useState<KelasRecord[]>([]);
  const [students, setStudents] = useState<SiswaRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<PengajuanPenarikanRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);

  // Request Form State
  const [kelasId, setKelasId] = useState('');
  const [siswaId, setSiswaId] = useState('');
  const [jumlah, setJumlah] = useState<number>(0);
  const [alasan, setAlasan] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Decision Modal State (Admin Only)
  const [decisionTarget, setDecisionTarget] = useState<{
    item: PengajuanPenarikanRecord;
    mode: 'APPROVE' | 'REJECT';
  } | null>(null);
  const [catatanAdmin, setCatatanAdmin] = useState('');
  const [approveSesi, setApproveSesi] = useState<SessionType>('PAGI');
  const [processingDecision, setProcessingDecision] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [clsRes, stdRes, wdRes] = await Promise.all([
        api.getClasses(),
        api.getStudents(),
        api.getWithdrawals(statusFilter === 'ALL' ? undefined : statusFilter),
      ]);
      setClasses(clsRes.classes);
      setStudents(stdRes.students);
      setWithdrawals(wdRes.withdrawals);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredStudents = useMemo(() => {
    if (user?.ROLE === 'ORANG_TUA') return students;
    return kelasId ? students.filter((s) => s.KELAS_ID === kelasId) : students;
  }, [students, kelasId, user?.ROLE]);

  const selectedStudent = useMemo(
    () => students.find((s) => s.SISWA_ID === siswaId) || null,
    [students, siswaId]
  );

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!siswaId || jumlah <= 0 || !alasan.trim()) {
      setError('Pilih siswa, masukkan nominal lebih dari Rp0, dan tuliskan alasan penarikan.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.createWithdrawal({
        SISWA_ID: siswaId,
        JUMLAH_PENARIKAN: jumlah,
        ALASAN: alasan.trim(),
      });
      setSuccess(
        `Pengajuan ${res.withdrawal.PENGAJUAN_ID} berhasil dikirim dengan status MENUNGGU. Saldo siswa belum berkurang sampai Admin menyetujui.`
      );
      setJumlah(0);
      setAlasan('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat pengajuan penarikan.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionTarget) return;
    setError(null);
    setSuccess(null);
    setProcessingDecision(true);

    try {
      if (decisionTarget.mode === 'APPROVE') {
        const res = await api.approveWithdrawal(decisionTarget.item.PENGAJUAN_ID, {
          CATATAN_ADMIN: catatanAdmin.trim(),
          SESI: approveSesi,
        });
        setSuccess(
          `Penarikan ${res.withdrawal.PENGAJUAN_ID} DISETUJUI. Transaksi debit ${res.transaction.TRANSAKSI_ID} otomatis dibuat dan saldo berkurang.`
        );
      } else {
        const res = await api.rejectWithdrawal(
          decisionTarget.item.PENGAJUAN_ID,
          catatanAdmin.trim() || 'Ditolak oleh Admin'
        );
        setSuccess(`Penarikan ${res.withdrawal.PENGAJUAN_ID} DITOLAK. Saldo siswa tetap utuh.`);
      }
      setDecisionTarget(null);
      setCatatanAdmin('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses keputusan penarikan.');
    } finally {
      setProcessingDecision(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A]">
          {isAdmin ? 'Penarikan Tabungan & Persetujuan Admin' : 'Pengajuan & Riwayat Penarikan'}
        </h2>
        <p className="text-sm text-slate-600 mt-1">
          Setiap penarikan tabungan wajib melalui persetujuan Admin. Pengajuan berstatus MENUNGGU atau DITOLAK tidak
          mengurangi saldo siswa.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="flex items-start gap-2.5 p-3.5 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
          <span>{success}</span>
        </div>
      )}

      {/* Create Withdrawal Request Form */}
      {canRequest && (
        <form onSubmit={handleSubmitRequest} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="border-b border-slate-200 pb-3">
            <h3 className="font-display font-bold text-base text-[#0B1F3A]">Buat Pengajuan Penarikan Baru</h3>
            <p className="text-xs text-slate-500">
              {user?.ROLE === 'PETUGAS'
                ? 'Petugas dapat mencatat pengajuan, namun hanya Admin yang berwenang menyetujui atau menolak.'
                : 'Sistem akan memverifikasi kecukupan saldo sebelum pengajuan dikirim.'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {user?.ROLE !== 'ORANG_TUA' && (
              <div>
                <label htmlFor="wd-class" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Filter Kelas
                </label>
                <select
                  id="wd-class"
                  value={kelasId}
                  onChange={(e) => {
                    setKelasId(e.target.value);
                    setSiswaId('');
                  }}
                  className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  <option value="">Semua Kelas</option>
                  {classes.map((k) => (
                    <option key={k.KELAS_ID} value={k.KELAS_ID}>
                      {k.NAMA_KELAS}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={user?.ROLE === 'ORANG_TUA' ? 'md:col-span-2' : ''}>
              <label htmlFor="wd-student" className="block text-sm font-medium text-slate-700 mb-1.5">
                Pilih Siswa
              </label>
              <select
                id="wd-student"
                required
                value={siswaId}
                onChange={(e) => setSiswaId(e.target.value)}
                className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="">-- Pilih Siswa --</option>
                {filteredStudents.map((s) => (
                  <option key={s.SISWA_ID} value={s.SISWA_ID}>
                    {s.NAMA_SISWA} ({s.NAMA_KELAS}) — Saldo: {formatRupiah(s.saldo?.saldoAkhir || 0)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="wd-amount" className="block text-sm font-medium text-slate-700 mb-1.5">
                Nominal Penarikan (Rp)
              </label>
              <input
                id="wd-amount"
                type="number"
                min={1000}
                step={500}
                required
                value={jumlah || ''}
                onChange={(e) => setJumlah(parseRupiahInput(e.target.value))}
                placeholder="Contoh: 50000"
                className="w-full h-11 px-3.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-end">
            <div className="md:col-span-2">
              <label htmlFor="wd-reason" className="block text-sm font-medium text-slate-700 mb-1.5">
                Alasan / Keperluan Penarikan
              </label>
              <input
                id="wd-reason"
                type="text"
                required
                value={alasan}
                onChange={(e) => setAlasan(e.target.value)}
                placeholder="Contoh: Kebutuhan pembelian seragam / biaya daftar ulang"
                className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg"
              />
            </div>

            <div className="flex items-center justify-between md:justify-end gap-4">
              {selectedStudent?.saldo && (
                <div className="text-xs text-slate-600">
                  Saldo tersedia:{' '}
                  <span className="font-mono font-bold text-[#0B1F3A]">
                    {formatRupiah(selectedStudent.saldo.saldoAkhir)}
                  </span>
                </div>
              )}
              <button
                type="submit"
                disabled={submitting || !siswaId}
                className="h-11 px-5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                {submitting ? 'Mengirim...' : 'Ajukan Penarikan'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Withdrawals Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="font-display font-bold text-base text-[#0B1F3A]">Daftar Pengajuan Penarikan</h3>
            <p className="text-xs text-slate-500">
              Menampilkan {withdrawals.length} pengajuan
            </p>
          </div>
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {[
              { id: 'ALL', label: 'Semua' },
              { id: 'MENUNGGU', label: 'Menunggu' },
              { id: 'DISETUJUI', label: 'Disetujui' },
              { id: 'DITOLAK', label: 'Ditolak' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === tab.id ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Tanggal · ID</th>
                <th className="py-3 px-4">Siswa · Kelas</th>
                <th className="py-3 px-4">Alasan · Pemohon</th>
                <th className="py-3 px-4 text-right">Nominal Diajukan</th>
                <th className="py-3 px-4 text-right">Saldo Saat Ini</th>
                <th className="py-3 px-4">Status · Keputusan</th>
                {isAdmin && <th className="py-3 px-4 text-right">Tindakan Admin</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={isAdmin ? 7 : 6} className="py-10 text-center text-slate-500">
                    Memuat data pengajuan...
                  </td>
                </tr>
              ) : withdrawals.length === 0 ? (
                <tr>
                  <td colSpan={isAdmin ? 7 : 6} className="py-10 text-center text-slate-500">
                    Belum ada pengajuan penarikan pada kategori ini.
                  </td>
                </tr>
              ) : (
                withdrawals.map((w) => {
                  const insufficient = (w.saldoSiswaSaatIni ?? 0) < w.JUMLAH_PENARIKAN;
                  return (
                    <tr key={w.PENGAJUAN_ID} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono text-xs text-slate-900">
                          {formatDateTimeJakarta(w.TANGGAL_PENGAJUAN)}
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">{w.PENGAJUAN_ID}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{w.NAMA_SISWA}</div>
                        <div className="text-xs text-slate-500">{w.NAMA_KELAS}</div>
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <div className="text-slate-800">{w.ALASAN}</div>
                        <div className="text-xs text-slate-500">Pemohon: {w.PEMOHON_NAMA}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900">
                        {formatRupiah(w.JUMLAH_PENARIKAN)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <span className={insufficient && w.STATUS === 'MENUNGGU' ? 'text-red-700 font-semibold' : 'text-slate-700'}>
                          {formatRupiah(w.saldoSiswaSaatIni ?? 0)}
                        </span>
                        {insufficient && w.STATUS === 'MENUNGGU' && (
                          <div className="text-[11px] text-red-600">Saldo kurang</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div
                          className={`font-semibold ${
                            w.STATUS === 'DISETUJUI'
                              ? 'text-emerald-700'
                              : w.STATUS === 'DITOLAK'
                                ? 'text-red-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {w.STATUS}
                        </div>
                        {w.CATATAN_ADMIN && <div className="text-slate-600 mt-0.5">{w.CATATAN_ADMIN}</div>}
                        {w.TRANSAKSI_ID && (
                          <div className="font-mono text-[11px] text-slate-400">{w.TRANSAKSI_ID}</div>
                        )}
                      </td>
                      {isAdmin && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {w.STATUS === 'MENUNGGU' ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={insufficient}
                                onClick={() => {
                                  setDecisionTarget({ item: w, mode: 'APPROVE' });
                                  setCatatanAdmin('');
                                }}
                                className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 rounded-lg whitespace-nowrap"
                              >
                                <ShieldCheck className="h-3.5 w-3.5" />
                                Setujui
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDecisionTarget({ item: w, mode: 'REJECT' });
                                  setCatatanAdmin('');
                                }}
                                className="h-9 px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 bg-white border border-red-300 hover:bg-red-50 rounded-lg whitespace-nowrap"
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Tolak
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">
                              Diproses oleh {w.DIPROSES_OLEH_NAMA}
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Admin Decision Confirmation Modal */}
      {decisionTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleConfirmDecision}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xl"
          >
            <h3 className="font-display font-bold text-lg text-[#0B1F3A]">
              {decisionTarget.mode === 'APPROVE' ? 'Konfirmasi Persetujuan Penarikan' : 'Tolak Pengajuan Penarikan'}
            </h3>
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-sm space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-500">Siswa</span>
                <span className="font-semibold text-slate-900">
                  {decisionTarget.item.NAMA_SISWA} ({decisionTarget.item.NAMA_KELAS})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Nominal Penarikan</span>
                <span className="font-mono font-bold text-slate-900">
                  {formatRupiah(decisionTarget.item.JUMLAH_PENARIKAN)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Saldo Tersedia</span>
                <span className="font-mono font-semibold text-emerald-700">
                  {formatRupiah(decisionTarget.item.saldoSiswaSaatIni ?? 0)}
                </span>
              </div>
            </div>

            {decisionTarget.mode === 'APPROVE' && (
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1.5">Sesi Pencatatan Debit</label>
                <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(['PAGI', 'SIANG'] as SessionType[]).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setApproveSesi(s)}
                      className={`px-4 py-1.5 text-xs font-semibold rounded-md ${
                        approveSesi === s ? 'bg-[#0B1F3A] text-white' : 'text-slate-600'
                      }`}
                    >
                      Sesi {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div>
              <label htmlFor="admin-note" className="block text-sm font-medium text-slate-700 mb-1">
                Catatan Admin {decisionTarget.mode === 'REJECT' ? '(Wajib)' : '(Opsional)'}
              </label>
              <input
                id="admin-note"
                type="text"
                required={decisionTarget.mode === 'REJECT'}
                value={catatanAdmin}
                onChange={(e) => setCatatanAdmin(e.target.value)}
                placeholder={
                  decisionTarget.mode === 'APPROVE'
                    ? 'Contoh: Dana diserahkan tunai ke orang tua'
                    : 'Tuliskan alasan penolakan'
                }
                className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDecisionTarget(null)}
                className="h-10 px-4 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={processingDecision}
                className={`h-10 px-4 text-sm font-semibold text-white rounded-lg ${
                  decisionTarget.mode === 'APPROVE'
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {processingDecision
                  ? 'Memproses...'
                  : decisionTarget.mode === 'APPROVE'
                    ? 'Setujui & Kurangi Saldo'
                    : 'Konfirmasi Tolak'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
