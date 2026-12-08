import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Printer, Search, Trash2 } from 'lucide-react';
import { ReceiptModal } from '../components/ReceiptModal';
import { useAuth } from '../hooks/useAuth';
import { api } from '../services/api';
import type { KelasRecord, SessionType, SiswaRecord, StudentBalanceSummary, TransaksiRecord } from '../types';
import { formatDateJakarta, formatRupiah, getTodayJakarta, parseRupiahInput } from '../utils/format';

export function TransactionsPage() {
  const { user, settings } = useAuth();
  const canInput = user?.ROLE === 'ADMIN' || user?.ROLE === 'PETUGAS';
  const defaultWajib = Number(settings?.NOMINAL_TABUNGAN_WAJIB || 2000) || 2000;

  const [classes, setClasses] = useState<KelasRecord[]>([]);
  const [students, setStudents] = useState<SiswaRecord[]>([]);
  const [transactions, setTransactions] = useState<TransaksiRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Deposit Form State
  const [tanggal, setTanggal] = useState(getTodayJakarta());
  const [kelasId, setKelasId] = useState('');
  const [studentQuery, setStudentQuery] = useState('');
  const [siswaId, setSiswaId] = useState('');
  const [wajib, setWajib] = useState<number>(defaultWajib);
  const [reguler, setReguler] = useState<number>(0);
  const [potongan, setPotongan] = useState<number>(0);
  const [keterangan, setKeterangan] = useState('');
  const [sesi, setSesi] = useState<SessionType>('PAGI');
  const [requestId, setRequestId] = useState<string>(() => crypto.randomUUID());

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  // Receipt Modal State
  const [receiptTx, setReceiptTx] = useState<TransaksiRecord | null>(null);
  const [receiptBalance, setReceiptBalance] = useState<StudentBalanceSummary | null>(null);

  // Filter State
  const [filterSearch, setFilterSearch] = useState('');
  const [filterKelas, setFilterKelas] = useState('');
  const [filterSesi, setFilterSesi] = useState('');

  // Cancel modal state (Admin only)
  const [cancelTarget, setCancelTarget] = useState<TransaksiRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [clsRes, stdRes, txRes] = await Promise.all([
        api.getClasses(),
        api.getStudents(),
        api.getTransactions({
          kelasId: filterKelas || undefined,
          sesi: filterSesi || undefined,
          search: filterSearch || undefined,
        }),
      ]);
      setClasses(clsRes.classes);
      setStudents(stdRes.students);
      setTransactions(txRes.transactions);
    } finally {
      setLoading(false);
    }
  }, [filterKelas, filterSesi, filterSearch]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const studentsInSelectedClass = useMemo(() => {
    return students.filter((s) => {
      if (kelasId && s.KELAS_ID !== kelasId) return false;
      if (studentQuery.trim()) {
        const q = studentQuery.trim().toLowerCase();
        return s.NAMA_SISWA.toLowerCase().includes(q) || s.NIS.toLowerCase().includes(q);
      }
      return true;
    });
  }, [students, kelasId, studentQuery]);

  const selectedStudent = useMemo(
    () => students.find((s) => s.SISWA_ID === siswaId) || null,
    [students, siswaId]
  );

  const totalKredit = Math.max(0, wajib) + Math.max(0, reguler);
  const saldoBertambah = totalKredit - Math.max(0, potongan);

  const handleClassChange = (nextClassId: string) => {
    setKelasId(nextClassId);
    setSiswaId('');
    setStudentQuery('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!kelasId || !siswaId) {
      setFormError('Pilih kelas dan nama siswa terlebih dahulu.');
      return;
    }
    if (wajib < 0 || reguler < 0 || potongan < 0) {
      setFormError('Nominal tidak boleh negatif.');
      return;
    }
    if (wajib === 0 && reguler === 0 && potongan === 0) {
      setFormError('Masukkan minimal satu nominal transaksi.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.createTransaction({
        TANGGAL_TRANSAKSI: tanggal,
        KELAS_ID: kelasId,
        SISWA_ID: siswaId,
        TABUNGAN_WAJIB: wajib,
        TABUNGAN_REGULER: reguler,
        POTONGAN: potongan,
        KETERANGAN: keterangan.trim(),
        SESI: sesi,
        clientRequestId: requestId,
      });

      setFormSuccess(
        `Transaksi ${res.transaction.TRANSAKSI_ID} untuk ${res.transaction.NAMA_SISWA} berhasil disimpan. Saldo terbaru: ${formatRupiah(res.updatedBalance.saldoAkhir)}.`
      );
      setReceiptTx(res.transaction);
      setReceiptBalance(res.updatedBalance);
      setReguler(0);
      setPotongan(0);
      setKeterangan('');
      setRequestId(crypto.randomUUID());
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan transaksi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    try {
      await api.cancelTransaction(cancelTarget.TRANSAKSI_ID, cancelReason.trim() || 'Koreksi input');
      setCancelTarget(null);
      setCancelReason('');
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal membatalkan transaksi.');
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A]">Transaksi Tabungan Siswa</h2>
        <p className="text-sm text-slate-600 mt-1">
          {canInput
            ? 'Catat setoran tabungan wajib, tabungan reguler, dan potongan dengan perhitungan saldo otomatis.'
            : 'Riwayat transaksi tabungan siswa sesuai hak akses Anda.'}
        </p>
      </div>

      {/* Input Form (Admin & Petugas Only) */}
      {canInput && (
        <form onSubmit={handleSubmit} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200">
            <div>
              <h3 className="font-display font-bold text-base text-[#0B1F3A]">Formulir Setoran Tabungan</h3>
              <p className="text-xs text-slate-500">
                Pengimput: {user?.NAMA_LENGKAP} · Proteksi duplikasi aktif
              </p>
            </div>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['PAGI', 'SIANG'] as SessionType[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSesi(s)}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                    sesi === s ? 'bg-[#0B1F3A] text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sesi {s}
                </button>
              ))}
            </div>
          </div>

          {formError && (
            <div className="flex items-start gap-2.5 p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
              <span>{formError}</span>
            </div>
          )}

          {formSuccess && (
            <div className="flex items-start gap-2.5 p-3.5 text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{formSuccess}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div>
              <label htmlFor="tx-date" className="block text-sm font-medium text-slate-700 mb-1.5">
                Tanggal Menabung
              </label>
              <input
                id="tx-date"
                type="date"
                required
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className="w-full h-11 px-3.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="tx-class" className="block text-sm font-medium text-slate-700 mb-1.5">
                Pilih Kelas
              </label>
              <select
                id="tx-class"
                required
                value={kelasId}
                onChange={(e) => handleClassChange(e.target.value)}
                className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              >
                <option value="">-- Pilih Kelas --</option>
                {classes.map((k) => (
                  <option key={k.KELAS_ID} value={k.KELAS_ID}>
                    {k.NAMA_KELAS} ({k.jumlahSiswa || 0} siswa)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="tx-search-student" className="block text-sm font-medium text-slate-700 mb-1.5">
                Cari Nama Siswa
              </label>
              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="tx-search-student"
                  type="text"
                  value={studentQuery}
                  onChange={(e) => setStudentQuery(e.target.value)}
                  disabled={!kelasId}
                  placeholder={kelasId ? 'Ketik nama atau NIS...' : 'Pilih kelas dahulu'}
                  className="w-full h-11 pl-10 pr-3.5 text-sm bg-white border border-slate-300 rounded-lg disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label htmlFor="tx-student" className="block text-sm font-medium text-slate-700 mb-1.5">
                Pilih Nama Siswa ({studentsInSelectedClass.length} ditemukan)
              </label>
              <select
                id="tx-student"
                required
                disabled={!kelasId}
                value={siswaId}
                onChange={(e) => setSiswaId(e.target.value)}
                className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg disabled:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              >
                <option value="">{kelasId ? '-- Pilih Siswa --' : '-- Pilih Kelas Terlebih Dahulu --'}</option>
                {studentsInSelectedClass.map((s) => (
                  <option key={s.SISWA_ID} value={s.SISWA_ID}>
                    {s.NAMA_SISWA} {s.NIS ? `(NIS: ${s.NIS})` : ''} — Saldo:{' '}
                    {formatRupiah(s.saldo?.saldoAkhir || 0)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="tx-notes" className="block text-sm font-medium text-slate-700 mb-1.5">
                Keterangan (Opsional)
              </label>
              <input
                id="tx-notes"
                type="text"
                value={keterangan}
                onChange={(e) => setKeterangan(e.target.value)}
                placeholder="Contoh: Setoran rutin mingguan / potong buku"
                className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            <div>
              <label htmlFor="tx-wajib" className="block text-sm font-medium text-slate-700 mb-1.5">
                Tabungan Wajib (Rp)
              </label>
              <input
                id="tx-wajib"
                type="number"
                min={0}
                step={500}
                value={wajib}
                onChange={(e) => setWajib(parseRupiahInput(e.target.value))}
                className="w-full h-11 px-3.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="tx-reguler" className="block text-sm font-medium text-slate-700 mb-1.5">
                Tabungan Reguler (Rp)
              </label>
              <input
                id="tx-reguler"
                type="number"
                min={0}
                step={500}
                value={reguler}
                onChange={(e) => setReguler(parseRupiahInput(e.target.value))}
                className="w-full h-11 px-3.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>

            <div>
              <label htmlFor="tx-potongan" className="block text-sm font-medium text-slate-700 mb-1.5">
                Potongan (Rp)
              </label>
              <input
                id="tx-potongan"
                type="number"
                min={0}
                step={500}
                value={potongan}
                onChange={(e) => setPotongan(parseRupiahInput(e.target.value))}
                className="w-full h-11 px-3.5 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              />
            </div>
          </div>

          {/* Live Formula Preview Bar */}
          <div className="pt-4 border-t border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-6 text-sm">
              <div>
                <div className="text-xs text-slate-500">Total Kredit (Wajib + Reguler)</div>
                <div className="font-mono tabular-nums font-bold text-slate-900 text-base">
                  {formatRupiah(totalKredit)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Saldo Bertambah (Kredit - Potongan)</div>
                <div
                  className={`font-mono tabular-nums font-bold text-base ${
                    saldoBertambah >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {saldoBertambah >= 0 ? '+' : ''}
                  {formatRupiah(saldoBertambah)}
                </div>
              </div>
              {selectedStudent?.saldo && (
                <div>
                  <div className="text-xs text-slate-500">Estimasi Saldo Akhir {selectedStudent.NAMA_SISWA}</div>
                  <div className="font-mono tabular-nums font-bold text-[#0B1F3A] text-base">
                    {formatRupiah(selectedStudent.saldo.saldoAkhir + saldoBertambah)}
                  </div>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting || !siswaId}
              className="h-11 px-6 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {submitting ? 'Menyimpan...' : 'Simpan Transaksi'}
            </button>
          </div>
        </form>
      )}

      {/* Transaction History Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="font-display font-bold text-base text-[#0B1F3A]">Riwayat Transaksi</h3>
            <p className="text-xs text-slate-500">
              Menampilkan {transactions.length} catatan transaksi
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={filterSearch}
                onChange={(e) => setFilterSearch(e.target.value)}
                placeholder="Cari siswa / ID..."
                className="h-10 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1D4ED8] w-48 sm:w-56"
              />
            </div>
            <select
              value={filterKelas}
              onChange={(e) => setFilterKelas(e.target.value)}
              className="h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="">Semua Kelas</option>
              {classes.map((k) => (
                <option key={k.KELAS_ID} value={k.KELAS_ID}>
                  {k.NAMA_KELAS}
                </option>
              ))}
            </select>
            <select
              value={filterSesi}
              onChange={(e) => setFilterSesi(e.target.value)}
              className="h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
            >
              <option value="">Semua Sesi</option>
              <option value="PAGI">Sesi PAGI</option>
              <option value="SIANG">Sesi SIANG</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Tanggal · ID</th>
                <th className="py-3 px-4">Siswa · Kelas</th>
                <th className="py-3 px-4">Jenis · Sesi</th>
                <th className="py-3 px-4 text-right">Wajib</th>
                <th className="py-3 px-4 text-right">Reguler</th>
                <th className="py-3 px-4 text-right">Potongan</th>
                <th className="py-3 px-4 text-right">Dampak Saldo</th>
                <th className="py-3 px-4">Pengimput · Status</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    Memuat data transaksi...
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-500">
                    Tidak ada transaksi yang sesuai filter.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => (
                  <tr
                    key={tx.TRANSAKSI_ID}
                    className={`hover:bg-slate-50/70 transition-colors ${
                      tx.STATUS === 'BATAL' ? 'opacity-55 line-through' : ''
                    }`}
                  >
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono text-xs font-medium text-slate-900 tabular-nums">
                        {formatDateJakarta(tx.TANGGAL_TRANSAKSI)}
                      </div>
                      <div className="font-mono text-[11px] text-slate-400">{tx.TRANSAKSI_ID}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{tx.NAMA_SISWA}</div>
                      <div className="text-xs text-slate-500">{tx.NAMA_KELAS}</div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-xs">
                      <span className={tx.JENIS_TRANSAKSI === 'PENARIKAN' ? 'font-semibold text-red-700' : 'font-semibold text-emerald-700'}>
                        {tx.JENIS_TRANSAKSI}
                      </span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span className="text-slate-600">{tx.SESI}</span>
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
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <div>{tx.PENGIMPUT_NAMA}</div>
                      <div className={tx.STATUS === 'BATAL' ? 'text-red-600 font-semibold' : 'text-slate-400'}>
                        {tx.STATUS}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setReceiptTx(tx);
                            setReceiptBalance(null);
                          }}
                          className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-[#1D4ED8] hover:bg-slate-100 rounded"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          Cetak
                        </button>
                        {user?.ROLE === 'ADMIN' && tx.STATUS === 'AKTIF' && (
                          <button
                            type="button"
                            onClick={() => setCancelTarget(tx)}
                            className="h-8 px-2 inline-flex items-center text-xs font-medium text-red-600 hover:bg-red-50 rounded"
                            title="Batalkan Transaksi (tidak menghapus riwayat)"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Cancel Transaction Confirmation Modal */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleCancelConfirm}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xl"
          >
            <h3 className="font-display font-bold text-lg text-[#0B1F3A]">Batalkan Transaksi</h3>
            <p className="text-sm text-slate-600">
              Transaksi <span className="font-mono font-semibold">{cancelTarget.TRANSAKSI_ID}</span> atas nama{' '}
              <span className="font-semibold">{cancelTarget.NAMA_SISWA}</span> akan ditandai{' '}
              <span className="font-semibold text-red-700">BATAL</span> dan tidak lagi dihitung dalam saldo. Riwayat
              tetap tersimpan untuk audit.
            </p>
            <div>
              <label htmlFor="cancel-reason" className="block text-sm font-medium text-slate-700 mb-1">
                Alasan Pembatalan
              </label>
              <input
                id="cancel-reason"
                type="text"
                required
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Contoh: Salah nominal / salah siswa"
                className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setCancelTarget(null);
                  setCancelReason('');
                }}
                className="h-10 px-4 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
              >
                Batal
              </button>
              <button
                type="submit"
                className="h-10 px-4 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-lg"
              >
                Konfirmasi Pembatalan
              </button>
            </div>
          </form>
        </div>
      )}

      <ReceiptModal
        transaction={receiptTx}
        balance={receiptBalance}
        settings={settings}
        onClose={() => {
          setReceiptTx(null);
          setReceiptBalance(null);
        }}
      />
    </div>
  );
}
