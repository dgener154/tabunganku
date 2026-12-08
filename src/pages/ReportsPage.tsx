import { useCallback, useEffect, useState } from 'react';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Download, FileText, Printer } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { api, type ReportsResponse } from '../services/api';
import type { KelasRecord, SiswaRecord } from '../types';
import { exportObjectsToExcel } from '../utils/excel';
import { formatDateJakarta, formatRupiah } from '../utils/format';

type ReportTab = 'harian' | 'urut' | 'bulanan' | 'siswa_bulanan' | 'individu';

const REPORT_MONTHS = [
  { key: '10', label: 'Oktober' },
  { key: '11', label: 'November' },
  { key: '12', label: 'Desember' },
  { key: '01', label: 'Januari' },
  { key: '02', label: 'Februari' },
  { key: '03', label: 'Maret' },
  { key: '04', label: 'April' },
  { key: '05', label: 'Mei' },
  { key: '06', label: 'Juni' },
];

export function ReportsPage() {
  const { settings } = useAuth();
  const [tab, setTab] = useState<ReportTab>('harian');
  const [classes, setClasses] = useState<KelasRecord[]>([]);
  const [students, setStudents] = useState<SiswaRecord[]>([]);
  const [report, setReport] = useState<ReportsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  // Filters
  const [kelasId, setKelasId] = useState('');
  const [siswaId, setSiswaId] = useState('');
  const [month, setMonth] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Individual Ledger
  const [individualData, setIndividualData] = useState<{
    student: SiswaRecord;
    transactions: ReportsResponse['dataUrutTanggal'];
  } | null>(null);

  const loadMeta = useCallback(async () => {
    const [clsRes, stdRes] = await Promise.all([api.getClasses(), api.getStudents({ includeInactive: true })]);
    setClasses(clsRes.classes);
    setStudents(stdRes.students);
  }, []);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getReports({
        kelasId: kelasId || undefined,
        siswaId: siswaId || undefined,
        month: month || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      });
      setReport(res);
    } finally {
      setLoading(false);
    }
  }, [kelasId, siswaId, month, startDate, endDate]);

  useEffect(() => {
    void loadMeta();
  }, [loadMeta]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  useEffect(() => {
    if (tab === 'individu' && siswaId) {
      void api.getStudentLedger(siswaId).then((res) => {
        setIndividualData({ student: res.student, transactions: res.transactions });
      });
    } else if (!siswaId) {
      setIndividualData(null);
    }
  }, [tab, siswaId]);

  const schoolName = settings?.NAMA_SEKOLAH || 'MI Muslimat NU';

  const handleExportExcel = async () => {
    if (!report) return;
    const fileName = `SITAB-Laporan-${tab}-${new Date().toISOString().slice(0, 10)}.xlsx`;

    if (tab === 'harian') {
      const rows = report.rekapanHarian.map((r) => ({
        TANGGAL: r.tanggal,
        KELAS: r.namaKelas,
        TABUNGAN_WAJIB: r.wajib,
        TABUNGAN_REGULER: r.reguler,
        POTONGAN: r.potongan,
        PENARIKAN: r.penarikan,
        TOTAL_SETORAN_NETO: r.totalSetoran,
        JUMLAH_TRANSAKSI: r.jumlahTransaksi,
      }));
      await exportObjectsToExcel(rows, fileName, 'REKAPAN_HARIAN');
    } else if (tab === 'urut') {
      const rows = report.dataUrutTanggal.map((tx) => ({
        TANGGAL: tx.TANGGAL_TRANSAKSI,
        ID_TRANSAKSI: tx.TRANSAKSI_ID,
        SISWA: tx.NAMA_SISWA || '-',
        KELAS: tx.NAMA_KELAS || tx.KELAS_ID,
        JENIS: tx.JENIS_TRANSAKSI,
        SESI: tx.SESI,
        WAJIB: tx.TABUNGAN_WAJIB,
        REGULER: tx.TABUNGAN_REGULER,
        POTONGAN: tx.POTONGAN,
        PENARIKAN: tx.JUMLAH_PENARIKAN,
        DAMPAK_SALDO: tx.SALDO_DAMPAK,
        PENGIMPUT: tx.PENGIMPUT_NAMA || '-',
        KETERANGAN: tx.KETERANGAN || '',
      }));
      await exportObjectsToExcel(rows, fileName, 'URUT_TGL_NABUNG');
    } else if (tab === 'bulanan') {
      const rows = report.rekapanBulanan.map((r) => ({
        BULAN: r.bulan,
        TABUNGAN_WAJIB: r.wajib,
        TABUNGAN_REGULER: r.reguler,
        POTONGAN: r.potongan,
        PENARIKAN: r.penarikan,
        SESI_PAGI: r.sesiPagi,
        SESI_SIANG: r.sesiSiang,
        NETO: r.neto,
        JUMLAH_TRANSAKSI: r.jumlahTransaksi,
      }));
      await exportObjectsToExcel(rows, fileName, 'REKAPAN_BULANAN');
    } else if (tab === 'siswa_bulanan') {
      const rows = report.rekapanSiswaBulanan.map((r) => {
        const entry: Record<string, string | number> = {
          NAMA_SISWA: r.namaSiswa,
          KELAS: r.namaKelas,
        };
        for (const m of REPORT_MONTHS) {
          entry[m.label.toUpperCase()] = r.perBulan[m.key]?.neto || 0;
        }
        entry.TOTAL_WAJIB = r.totalWajib;
        entry.TOTAL_REGULER = r.totalReguler;
        entry.TOTAL_POTONGAN = r.totalPotongan;
        entry.TOTAL_PENARIKAN = r.totalPenarikan;
        entry.SALDO_AKHIR = r.saldoAkhir;
        return entry;
      });
      await exportObjectsToExcel(rows, fileName, 'REKAP_SISWA_BULANAN');
    } else if (tab === 'individu' && individualData) {
      const rows = individualData.transactions.map((tx) => ({
        TANGGAL: tx.TANGGAL_TRANSAKSI,
        ID: tx.TRANSAKSI_ID,
        JENIS: tx.JENIS_TRANSAKSI,
        SESI: tx.SESI,
        WAJIB: tx.TABUNGAN_WAJIB,
        REGULER: tx.TABUNGAN_REGULER,
        POTONGAN: tx.POTONGAN,
        PENARIKAN: tx.JUMLAH_PENARIKAN,
        DAMPAK_SALDO: tx.SALDO_DAMPAK,
        STATUS: tx.STATUS,
      }));
      await exportObjectsToExcel(rows, fileName, 'LAPORAN_INDIVIDU');
    }
  };

  const handleDownloadPdf = () => {
    if (!report) return;
    const doc = new jsPDF({ orientation: tab === 'siswa_bulanan' ? 'landscape' : 'portrait' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(`${schoolName} – SITAB`, 14, 15);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    const titleMap: Record<ReportTab, string> = {
      harian: 'Laporan A: Rekapan Harian Tabungan Siswa',
      urut: 'Laporan B: Data Urut Tanggal Menabung',
      bulanan: 'Laporan C: Rekapan Bulanan (Oktober – Juni)',
      siswa_bulanan: 'Laporan D: Rekapan Siswa Bulanan',
      individu: `Laporan E: Individu Siswa (${individualData?.student.NAMA_SISWA || '-'})`,
    };
    doc.text(titleMap[tab], 14, 21);

    if (tab === 'harian') {
      autoTable(doc, {
        startY: 26,
        head: [['Tanggal', 'Kelas', 'Wajib', 'Reguler', 'Potongan', 'Penarikan', 'Total Setoran', 'Trx']],
        body: report.rekapanHarian.map((r) => [
          formatDateJakarta(r.tanggal),
          r.namaKelas,
          formatRupiah(r.wajib),
          formatRupiah(r.reguler),
          formatRupiah(r.potongan),
          formatRupiah(r.penarikan),
          formatRupiah(r.totalSetoran),
          String(r.jumlahTransaksi),
        ]),
        styles: { fontSize: 8 },
      });
    } else if (tab === 'urut') {
      autoTable(doc, {
        startY: 26,
        head: [['Tanggal', 'Siswa', 'Kelas', 'Jenis', 'Sesi', 'Wajib', 'Reguler', 'Potongan', 'Dampak']],
        body: report.dataUrutTanggal.map((tx) => [
          formatDateJakarta(tx.TANGGAL_TRANSAKSI),
          tx.NAMA_SISWA || '-',
          tx.NAMA_KELAS || '-',
          tx.JENIS_TRANSAKSI,
          tx.SESI,
          formatRupiah(tx.TABUNGAN_WAJIB),
          formatRupiah(tx.TABUNGAN_REGULER),
          formatRupiah(tx.POTONGAN),
          formatRupiah(tx.SALDO_DAMPAK),
        ]),
        styles: { fontSize: 7.5 },
      });
    } else if (tab === 'bulanan') {
      autoTable(doc, {
        startY: 26,
        head: [['Bulan', 'Wajib', 'Reguler', 'Potongan', 'Penarikan', 'Sesi Pagi', 'Sesi Siang', 'Neto']],
        body: report.rekapanBulanan.map((r) => [
          r.bulan,
          formatRupiah(r.wajib),
          formatRupiah(r.reguler),
          formatRupiah(r.potongan),
          formatRupiah(r.penarikan),
          formatRupiah(r.sesiPagi),
          formatRupiah(r.sesiSiang),
          formatRupiah(r.neto),
        ]),
        styles: { fontSize: 8 },
      });
    } else if (tab === 'siswa_bulanan') {
      autoTable(doc, {
        startY: 26,
        head: [['Nama Siswa', 'Kelas', ...REPORT_MONTHS.map((m) => m.label.slice(0, 3)), 'Saldo Akhir']],
        body: report.rekapanSiswaBulanan.map((r) => [
          r.namaSiswa,
          r.namaKelas.replace('KELAS ', ''),
          ...REPORT_MONTHS.map((m) => formatRupiah(r.perBulan[m.key]?.neto || 0)),
          formatRupiah(r.saldoAkhir),
        ]),
        styles: { fontSize: 7 },
      });
    } else if (tab === 'individu' && individualData) {
      autoTable(doc, {
        startY: 26,
        head: [['Tanggal', 'Jenis', 'Sesi', 'Wajib', 'Reguler', 'Potongan', 'Penarikan', 'Dampak']],
        body: individualData.transactions.map((tx) => [
          formatDateJakarta(tx.TANGGAL_TRANSAKSI),
          tx.JENIS_TRANSAKSI,
          tx.SESI,
          formatRupiah(tx.TABUNGAN_WAJIB),
          formatRupiah(tx.TABUNGAN_REGULER),
          formatRupiah(tx.POTONGAN),
          formatRupiah(tx.JUMLAH_PENARIKAN),
          formatRupiah(tx.SALDO_DAMPAK),
        ]),
        styles: { fontSize: 8 },
      });
    }

    doc.save(`SITAB-Laporan-${tab}-${new Date().toISOString().slice(0, 10)}.pdf`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 no-print">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0B1F3A]">Laporan Keuangan Tabungan</h2>
          <p className="text-sm text-slate-600 mt-1">
            Lima format laporan lengkap yang mempertahankan seluruh fungsi sheet Excel sekolah.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportExcel}
            className="h-10 inline-flex items-center gap-2 px-3.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            Export Excel
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="h-10 inline-flex items-center gap-2 px-3.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
          >
            <FileText className="h-4 w-4" />
            Download PDF
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="h-10 inline-flex items-center gap-2 px-4 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#132C52] rounded-lg whitespace-nowrap"
          >
            <Printer className="h-4 w-4" />
            Cetak
          </button>
        </div>
      </div>

      {/* 5 Legacy Report Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit no-print">
        {(
          [
            { id: 'harian', label: 'A. Rekapan Harian' },
            { id: 'urut', label: 'B. Urut Tgl Nabung' },
            { id: 'bulanan', label: 'C. Rekapan Bulanan' },
            { id: 'siswa_bulanan', label: 'D. Siswa Bulanan' },
            { id: 'individu', label: 'E. Individu Siswa' },
          ] as Array<{ id: ReportTab; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              tab === item.id ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Filters Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 no-print">
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Filter Kelas</label>
          <select
            value={kelasId}
            onChange={(e) => {
              setKelasId(e.target.value);
              setSiswaId('');
            }}
            className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
          >
            <option value="">Semua Kelas</option>
            {classes.map((k) => (
              <option key={k.KELAS_ID} value={k.KELAS_ID}>
                {k.NAMA_KELAS}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Filter Siswa</label>
          <select
            value={siswaId}
            onChange={(e) => setSiswaId(e.target.value)}
            className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
          >
            <option value="">{tab === 'individu' ? '-- Pilih Siswa --' : 'Semua Siswa'}</option>
            {students
              .filter((s) => !kelasId || s.KELAS_ID === kelasId)
              .map((s) => (
                <option key={s.SISWA_ID} value={s.SISWA_ID}>
                  {s.NAMA_SISWA} ({s.NAMA_KELAS})
                </option>
              ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Filter Bulan</label>
          <select
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
          >
            <option value="">Semua Bulan</option>
            {REPORT_MONTHS.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Dari Tanggal</label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Sampai Tanggal</label>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg"
          />
        </div>
      </div>

      {/* Report Content Area */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading || !report ? (
          <div className="p-10 text-center text-sm text-slate-500">Menghitung laporan keuangan...</div>
        ) : tab === 'harian' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">Kelas</th>
                  <th className="py-3 px-4 text-right">Tabungan Wajib</th>
                  <th className="py-3 px-4 text-right">Tabungan Reguler</th>
                  <th className="py-3 px-4 text-right">Potongan</th>
                  <th className="py-3 px-4 text-right">Penarikan</th>
                  <th className="py-3 px-4 text-right">Total Setoran Neto</th>
                  <th className="py-3 px-4 text-right">Transaksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.rekapanHarian.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      Belum ada data rekapan harian untuk filter ini.
                    </td>
                  </tr>
                ) : (
                  report.rekapanHarian.map((row) => (
                    <tr key={`${row.tanggal}-${row.kelasId}`} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-xs whitespace-nowrap">
                        {formatDateJakarta(row.tanggal)}
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-900">{row.namaKelas}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{formatRupiah(row.wajib)}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{formatRupiah(row.reguler)}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700">
                        {formatRupiah(row.potongan)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-red-700">
                        {formatRupiah(row.penarikan)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#0B1F3A]">
                        {formatRupiah(row.totalSetoran)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {row.jumlahTransaksi}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : tab === 'urut' ? (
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
                  <th className="py-3 px-4 text-right">Penarikan</th>
                  <th className="py-3 px-4 text-right">Dampak Saldo</th>
                  <th className="py-3 px-4">Pengimput</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.dataUrutTanggal.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-500">
                      Belum ada transaksi untuk filter ini.
                    </td>
                  </tr>
                ) : (
                  report.dataUrutTanggal.map((tx) => (
                    <tr key={tx.TRANSAKSI_ID} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-mono text-xs whitespace-nowrap">
                        {formatDateJakarta(tx.TANGGAL_TRANSAKSI)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{tx.NAMA_SISWA}</div>
                        <div className="text-xs text-slate-500">{tx.NAMA_KELAS}</div>
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        {tx.JENIS_TRANSAKSI} · {tx.SESI}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{formatRupiah(tx.TABUNGAN_WAJIB)}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{formatRupiah(tx.TABUNGAN_REGULER)}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700">
                        {formatRupiah(tx.POTONGAN)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-red-700">
                        {formatRupiah(tx.JUMLAH_PENARIKAN)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatRupiah(tx.SALDO_DAMPAK)}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{tx.PENGIMPUT_NAMA}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : tab === 'bulanan' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Bulan</th>
                  <th className="py-3 px-4 text-right">Tabungan Wajib</th>
                  <th className="py-3 px-4 text-right">Tabungan Reguler</th>
                  <th className="py-3 px-4 text-right">Potongan</th>
                  <th className="py-3 px-4 text-right">Penarikan</th>
                  <th className="py-3 px-4 text-right">Sesi Pagi</th>
                  <th className="py-3 px-4 text-right">Sesi Siang</th>
                  <th className="py-3 px-4 text-right">Saldo Neto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.rekapanBulanan.map((row) => (
                  <tr key={row.bulanKey} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-semibold text-[#0B1F3A]">{row.bulan}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatRupiah(row.wajib)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{formatRupiah(row.reguler)}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700">
                      {formatRupiah(row.potongan)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-red-700">
                      {formatRupiah(row.penarikan)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {formatRupiah(row.sesiPagi)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                      {formatRupiah(row.sesiSiang)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#0B1F3A]">
                      {formatRupiah(row.neto)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : tab === 'siswa_bulanan' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <th className="py-3 px-3 sticky left-0 bg-slate-50">Nama Siswa</th>
                  <th className="py-3 px-3">Kelas</th>
                  {REPORT_MONTHS.map((m) => (
                    <th key={m.key} className="py-3 px-2.5 text-right whitespace-nowrap">
                      {m.label.slice(0, 3)}
                    </th>
                  ))}
                  <th className="py-3 px-3 text-right">Saldo Akhir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.rekapanSiswaBulanan.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="py-10 text-center text-slate-500">
                      Tidak ada data siswa untuk filter ini.
                    </td>
                  </tr>
                ) : (
                  report.rekapanSiswaBulanan.map((row) => (
                    <tr key={row.siswaId} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3 font-medium text-slate-900 whitespace-nowrap sticky left-0 bg-white">
                        {row.namaSiswa}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap text-slate-600">
                        {row.namaKelas.replace('KELAS ', '')}
                      </td>
                      {REPORT_MONTHS.map((m) => (
                        <td key={m.key} className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700">
                          {row.perBulan[m.key]?.neto ? formatRupiah(row.perBulan[m.key].neto) : '-'}
                        </td>
                      ))}
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-[#0B1F3A] whitespace-nowrap">
                        {formatRupiah(row.saldoAkhir)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        ) : !individualData ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Pilih nama siswa pada filter di atas untuk menampilkan Laporan Individu Siswa.
          </div>
        ) : (
          <div className="p-6 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h3 className="font-display text-lg font-bold text-[#0B1F3A]">
                  {individualData.student.NAMA_SISWA}
                </h3>
                <p className="text-xs text-slate-500">
                  {individualData.student.NAMA_KELAS} · NIS: {individualData.student.NIS || '-'} · Orang Tua:{' '}
                  {[individualData.student.NAMA_AYAH, individualData.student.NAMA_IBU].filter(Boolean).join(' / ') ||
                    '-'}
                </p>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-500">Saldo Akhir</div>
                <div className="font-mono tabular-nums text-2xl font-bold text-[#0B1F3A]">
                  {formatRupiah(individualData.student.saldo?.saldoAkhir || 0)}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="p-4 border border-slate-200 rounded-lg">
                <div className="text-xs text-slate-500">Total Tabungan Wajib</div>
                <div className="font-mono font-bold text-slate-900 mt-1">
                  {formatRupiah(individualData.student.saldo?.totalWajib || 0)}
                </div>
              </div>
              <div className="p-4 border border-slate-200 rounded-lg">
                <div className="text-xs text-slate-500">Total Tabungan Reguler</div>
                <div className="font-mono font-bold text-slate-900 mt-1">
                  {formatRupiah(individualData.student.saldo?.totalReguler || 0)}
                </div>
              </div>
              <div className="p-4 border border-slate-200 rounded-lg">
                <div className="text-xs text-slate-500">Total Potongan</div>
                <div className="font-mono font-bold text-amber-700 mt-1">
                  {formatRupiah(individualData.student.saldo?.totalPotongan || 0)}
                </div>
              </div>
              <div className="p-4 border border-slate-200 rounded-lg">
                <div className="text-xs text-slate-500">Total Penarikan</div>
                <div className="font-mono font-bold text-red-700 mt-1">
                  {formatRupiah(individualData.student.saldo?.totalPenarikan || 0)}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-sm text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Tanggal</th>
                    <th className="py-2.5 px-4">Jenis · Sesi</th>
                    <th className="py-2.5 px-4 text-right">Wajib</th>
                    <th className="py-2.5 px-4 text-right">Reguler</th>
                    <th className="py-2.5 px-4 text-right">Potongan</th>
                    <th className="py-2.5 px-4 text-right">Penarikan</th>
                    <th className="py-2.5 px-4 text-right">Dampak</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {individualData.transactions.map((tx) => (
                    <tr key={tx.TRANSAKSI_ID}>
                      <td className="py-2.5 px-4 font-mono text-xs">{formatDateJakarta(tx.TANGGAL_TRANSAKSI)}</td>
                      <td className="py-2.5 px-4 text-xs">
                        {tx.JENIS_TRANSAKSI} · {tx.SESI}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatRupiah(tx.TABUNGAN_WAJIB)}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatRupiah(tx.TABUNGAN_REGULER)}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-700">
                        {formatRupiah(tx.POTONGAN)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-red-700">
                        {formatRupiah(tx.JUMLAH_PENARIKAN)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatRupiah(tx.SALDO_DAMPAK)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
