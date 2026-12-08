import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, FileSpreadsheet, Upload } from 'lucide-react';
import { api } from '../services/api';
import type { SessionType, SiswaRecord } from '../types';
import { getExcelSheetNames, readExcelSheetMatrix } from '../utils/excel';
import { formatNumber, formatRupiah } from '../utils/format';

interface ParsedMigrationRow {
  rowNumber: number;
  timestamp: string;
  kelas: string;
  namaSiswa: string;
  tanggalTransaksi: string;
  tabunganWajib: number;
  tabunganReguler: number;
  potongan: number;
  keterangan: string;
  pengimput: string;
  sesi: SessionType;
  fingerprint: string;
  matchedStudentId: string | null;
  status: 'VALID' | 'UNMATCHED_STUDENT' | 'DUPLICATE' | 'INVALID';
  issue?: string;
}

const CLASS_COLUMN_MAP: Record<string, string> = {
  'KELAS 1A': 'KELAS 1A',
  'KELAS 1B': 'KELAS 1B',
  'KELAS 2A': 'KELAS 2A',
  'KELAS 2B': 'KELAS 2B',
  'KELAS 3': 'KELAS 3',
  'KELAS 4': 'KELAS 4',
  'KELAS 5A': 'KELAS 5A',
  'KEAS 5B': 'KELAS 5B', // Ejaan asli Excel dipetakan ke KELAS 5B
  'KELAS 5B': 'KELAS 5B',
  'KELAS 6A': 'KELAS 6A',
  'KELAS 6B': 'KELAS 6B',
};

function stripLeadingOrderNumber(rawName: string): string {
  // Jangan anggap nomor urut di depan nama (misal "1. Ahmad" atau "05 - Siti") sebagai NIS
  return rawName.replace(/^\s*\d+\s*[.):-]?\s*/, '').trim();
}

function normalizeExcelDate(val: unknown): string {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(val);
  }
  if (typeof val === 'number' && val > 20000) {
    // Excel serial date (days since 1899-12-30)
    const utcMs = Math.round((val - 25569) * 86400 * 1000);
    const parsed = new Date(utcMs);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
  }
  const str = String(val || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return '';
}

function parseExcelMoney(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? Math.max(0, Math.round(val)) : 0;
  const cleaned = String(val || '').replace(/[^\d-]/g, '');
  const num = Number.parseInt(cleaned, 10);
  return Number.isFinite(num) ? Math.max(0, num) : 0;
}

export function MigrationPage() {
  const [existingStudents, setExistingStudents] = useState<SiswaRecord[]>([]);
  const [fileName, setFileName] = useState('');
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [sourceSheetName, setSourceSheetName] = useState('');
  const [recapSheets, setRecapSheets] = useState<string[]>([]);
  const [parsedRows, setParsedRows] = useState<ParsedMigrationRow[]>([]);
  const [autoCreateUnmatched, setAutoCreateUnmatched] = useState(true);
  const [progress, setProgress] = useState(0);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summaryResult, setSummaryResult] = useState<{
    importedTransactions: number;
    createdStudents: number;
    skippedDuplicates: number;
    unmatchedRows: number;
    totalWajibImported: number;
    totalRegulerImported: number;
    totalPotonganImported: number;
    totalNetoImported: number;
  } | null>(null);

  useEffect(() => {
    void api.getStudents({ includeInactive: true }).then((res) => setExistingStudents(res.students));
  }, []);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setSummaryResult(null);
    setFileName(file.name);

    try {
      const sheets = await getExcelSheetNames(file);
      setSheetNames(sheets);

      // Identify main response sheet (never import recap sheets as transactions)
      const primary =
        sheets.find((n) => n.toUpperCase().includes('RESPON TRANSAKSI')) || sheets[0];
      setSourceSheetName(primary);
      setRecapSheets(sheets.filter((n) => n !== primary));

      const matrix = await readExcelSheetMatrix(file, primary);
      if (matrix.length < 2) {
        setError('Sheet sumber tidak memiliki baris data.');
        return;
      }

      const headers = (matrix[0] || []).map((h) => String(h || '').trim().toUpperCase());
      const seenFingerprints = new Set<string>();
      const rows: ParsedMigrationRow[] = [];

      for (let i = 1; i < matrix.length; i++) {
        const line = matrix[i] || [];
        const hasAnyValue = line.some((cell) => String(cell ?? '').trim() !== '');
        if (!hasAnyValue) continue;

        const colMap = new Map<string, unknown>();
        headers.forEach((h, idx) => colMap.set(h, line[idx]));

        // Original columns A..T
        const rawTimestamp = line[0] ?? colMap.get('TIMESTAMP') ?? '';
        const timestamp =
          rawTimestamp instanceof Date
            ? rawTimestamp.toISOString()
            : String(rawTimestamp || new Date().toISOString()).trim();

        const rawKelasCol = String(line[1] ?? colMap.get('KELAS') ?? '').trim().toUpperCase();
        let resolvedKelas = CLASS_COLUMN_MAP[rawKelasCol] || rawKelasCol;

        // Extract student name from columns C..L (indices 2..11)
        let extractedName = '';
        for (let c = 2; c <= 11; c++) {
          const cellVal = String(line[c] ?? '').trim();
          if (cellVal) {
            extractedName = stripLeadingOrderNumber(cellVal);
            const headerName = headers[c] || '';
            if (!resolvedKelas && CLASS_COLUMN_MAP[headerName]) {
              resolvedKelas = CLASS_COLUMN_MAP[headerName];
            }
            if (headerName === 'KEAS 5B') {
              resolvedKelas = 'KELAS 5B';
            }
            break;
          }
        }
        if (resolvedKelas === 'KEAS 5B') resolvedKelas = 'KELAS 5B';
        if (resolvedKelas && !resolvedKelas.startsWith('KELAS ')) {
          resolvedKelas = CLASS_COLUMN_MAP[`KELAS ${resolvedKelas}`] || resolvedKelas;
        }

        const tanggalTransaksi = normalizeExcelDate(line[12] ?? colMap.get('TANGGAL MENABUNG'));
        const tabunganWajib = parseExcelMoney(line[13] ?? colMap.get('TABUNGAN WAJIB'));
        const tabunganReguler = parseExcelMoney(line[14] ?? colMap.get('TABUNGAN REGULER'));
        const potongan = parseExcelMoney(line[15] ?? colMap.get('POTONGAN'));
        const keterangan = String(line[16] ?? colMap.get('KETERANGAN') ?? '').trim();
        const pengimput = String(line[17] ?? colMap.get('PENGIMPUT') ?? '').trim();
        const rawSesi = String(line[18] ?? colMap.get('SESI') ?? 'PAGI').trim().toUpperCase();
        const sesi: SessionType = rawSesi.includes('SIANG') ? 'SIANG' : 'PAGI';
        const kunci = String(line[19] ?? colMap.get('KUNCI') ?? '').trim();

        const fingerprint =
          kunci ||
          `${timestamp}|${resolvedKelas}|${extractedName.toLowerCase()}|${tanggalTransaksi}|${tabunganWajib}|${tabunganReguler}|${potongan}`;

        const matched = existingStudents.find(
          (s) => s.NAMA_SISWA.toLowerCase() === extractedName.toLowerCase()
        );

        let status: ParsedMigrationRow['status'] = 'VALID';
        let issue: string | undefined;

        if (!extractedName || !resolvedKelas || !tanggalTransaksi) {
          status = 'INVALID';
          issue = !extractedName
            ? 'Nama siswa kosong di kolom C–L'
            : !resolvedKelas
              ? 'Kelas tidak dikenali'
              : 'Format tanggal menabung tidak valid';
        } else if (seenFingerprints.has(fingerprint)) {
          status = 'DUPLICATE';
          issue = 'Terdeteksi duplikat dalam file sumber';
        } else if (!matched) {
          status = 'UNMATCHED_STUDENT';
          issue = 'Siswa belum terdaftar di database (masuk antrean verifikasi Admin)';
        }

        seenFingerprints.add(fingerprint);
        rows.push({
          rowNumber: i + 1,
          timestamp,
          kelas: resolvedKelas,
          namaSiswa: extractedName,
          tanggalTransaksi,
          tabunganWajib,
          tabunganReguler,
          potongan,
          keterangan,
          pengimput,
          sesi,
          fingerprint,
          matchedStudentId: matched?.SISWA_ID || null,
          status,
          issue,
        });
      }

      setParsedRows(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membaca file Excel.');
    }
  };

  const importableRows = parsedRows.filter(
    (r) => r.status === 'VALID' || (autoCreateUnmatched && r.status === 'UNMATCHED_STUDENT')
  );
  const invalidRows = parsedRows.filter((r) => r.status === 'INVALID');
  const duplicateRows = parsedRows.filter((r) => r.status === 'DUPLICATE');
  const unmatchedRows = parsedRows.filter((r) => r.status === 'UNMATCHED_STUDENT');

  const sourceTotals = importableRows.reduce(
    (acc, r) => {
      acc.wajib += r.tabunganWajib;
      acc.reguler += r.tabunganReguler;
      acc.potongan += r.potongan;
      acc.neto += r.tabunganWajib + r.tabunganReguler - r.potongan;
      return acc;
    },
    { wajib: 0, reguler: 0, potongan: 0, neto: 0 }
  );

  const handleConfirmImport = async () => {
    if (importableRows.length === 0) return;
    setError(null);
    setImporting(true);
    setProgress(25);

    try {
      const res = await api.commitMigration({
        rows: importableRows.map((r) => ({
          timestamp: r.timestamp,
          kelas: r.kelas,
          namaSiswa: r.namaSiswa,
          tanggalTransaksi: r.tanggalTransaksi,
          tabunganWajib: r.tabunganWajib,
          tabunganReguler: r.tabunganReguler,
          potongan: r.potongan,
          keterangan: r.keterangan,
          pengimput: r.pengimput,
          sesi: r.sesi,
          fingerprint: r.fingerprint,
        })),
        autoCreateUnmatched,
        sourceFileName: fileName,
      });
      setProgress(100);
      setSummaryResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyelesaikan impor migrasi.');
      setProgress(0);
    } finally {
      setImporting(false);
    }
  };

  const totalsMatch =
    summaryResult !== null &&
    summaryResult.totalNetoImported === sourceTotals.neto &&
    summaryResult.importedTransactions + summaryResult.skippedDuplicates === importableRows.length;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A]">Migrasi File Excel MI Muslimat NU</h2>
        <p className="text-sm text-slate-600 mt-1">
          Unggah file <span className="font-mono text-slate-900">TRANSAKSI TABUNGAN MI MUSLIMAT NU.xlsx</span>. Sistem
          memetakan kolom A–T secara otomatis (termasuk <span className="font-mono">KEAS 5B</span> menjadi{' '}
          <span className="font-mono">KELAS 5B</span>), mempertahankan timestamp asli, dan mengabaikan sheet rekap lama.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 p-3.5 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {/* Upload Box */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <FileSpreadsheet className="h-6 w-6 text-[#1D4ED8] shrink-0 mt-0.5" />
            <div>
              <div className="font-display font-bold text-base text-[#0B1F3A]">
                1. Pilih File Excel Sumber (.xlsx / .xls)
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                File asli tidak akan pernah ditimpa. Backup otomatis dibuat sebelum impor dijalankan.
              </p>
            </div>
          </div>
          <label className="h-11 inline-flex items-center gap-2 px-5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer whitespace-nowrap self-start sm:self-auto">
            <Upload className="h-4 w-4" />
            <span>{fileName ? 'Ganti File Excel' : 'Unggah File Excel'}</span>
            <input type="file" accept=".xlsx,.xls" onChange={handleFileChange} className="hidden" />
          </label>
        </div>

        {sheetNames.length > 0 && (
          <div className="pt-4 border-t border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <div className="text-slate-500">File Sumber</div>
              <div className="font-mono font-semibold text-slate-900 mt-0.5">{fileName}</div>
            </div>
            <div>
              <div className="text-slate-500">Sheet Transaksi Utama (Diimpor)</div>
              <div className="font-mono font-semibold text-emerald-700 mt-0.5">{sourceSheetName}</div>
            </div>
            <div>
              <div className="text-slate-500">Sheet Rekap Lama (Hanya Pembanding)</div>
              <div className="font-mono text-slate-700 mt-0.5">
                {recapSheets.length > 0 ? recapSheets.join(', ') : 'Tidak ada'}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Preview & Validation Summary */}
      {parsedRows.length > 0 && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Total Baris Dibaca</div>
              <div className="font-mono text-xl font-bold text-[#0B1F3A] mt-1">{formatNumber(parsedRows.length)}</div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Siap Diimpor</div>
              <div className="font-mono text-xl font-bold text-emerald-700 mt-1">
                {formatNumber(importableRows.length)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Siswa Belum Terdaftar</div>
              <div className="font-mono text-xl font-bold text-amber-700 mt-1">
                {formatNumber(unmatchedRows.length)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Duplikat Terdeteksi</div>
              <div className="font-mono text-xl font-bold text-slate-700 mt-1">
                {formatNumber(duplicateRows.length)}
              </div>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <div className="text-xs text-slate-500">Baris Bermasalah</div>
              <div className="font-mono text-xl font-bold text-red-700 mt-1">{formatNumber(invalidRows.length)}</div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="text-sm font-semibold text-[#0B1F3A]">
                Total Nominal Siap Impor (Pembanding Rekonsiliasi)
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 font-mono tabular-nums">
                <span>Wajib: {formatRupiah(sourceTotals.wajib)}</span>
                <span>·</span>
                <span>Reguler: {formatRupiah(sourceTotals.reguler)}</span>
                <span>·</span>
                <span>Potongan: {formatRupiah(sourceTotals.potongan)}</span>
                <span>·</span>
                <span className="font-bold text-[#0B1F3A]">Neto: {formatRupiah(sourceTotals.neto)}</span>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 pt-1 select-none">
                <input
                  type="checkbox"
                  checked={autoCreateUnmatched}
                  onChange={(e) => setAutoCreateUnmatched(e.target.checked)}
                />
                Daftarkan otomatis siswa yang belum ada di database selama impor (jika dimatikan, hanya siswa yang
                sudah cocok yang diimpor)
              </label>
            </div>

            <button
              type="button"
              disabled={importing || importableRows.length === 0}
              onClick={() => void handleConfirmImport()}
              className="h-11 px-6 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#132C52] disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
            >
              {importing ? 'Mengimpor Data...' : `Konfirmasi & Impor ${importableRows.length} Baris`}
            </button>
          </div>

          {progress > 0 && (
            <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
              <div
                className="bg-[#1D4ED8] h-full transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}

          {summaryResult && (
            <div
              className={`p-5 border rounded-xl space-y-2 text-sm ${
                totalsMatch
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <div className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="h-5 w-5" />
                <span>
                  {totalsMatch
                    ? 'Migrasi Selesai & Terverifikasi Cocok 100%'
                    : 'Impor Selesai dengan Catatan Verifikasi (Periksa Baris Duplikat/Belum Cocok)'}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono pt-1">
                <div>Transaksi Diimpor: {summaryResult.importedTransactions}</div>
                <div>Siswa Baru Dibuat: {summaryResult.createdStudents}</div>
                <div>Duplikat Dilewati: {summaryResult.skippedDuplicates}</div>
                <div>Neto Tersimpan: {formatRupiah(summaryResult.totalNetoImported)}</div>
              </div>
            </div>
          )}

          {/* Preview Table */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h3 className="font-display font-bold text-base text-[#0B1F3A]">
                Pratinjau & Verifikasi Data ({parsedRows.length} baris, menampilkan maks. 100 baris pertama)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                    <th className="py-2.5 px-3">Baris</th>
                    <th className="py-2.5 px-3">Tanggal</th>
                    <th className="py-2.5 px-3">Kelas (Dipetakan)</th>
                    <th className="py-2.5 px-3">Nama Siswa (C–L)</th>
                    <th className="py-2.5 px-3 text-right">Wajib</th>
                    <th className="py-2.5 px-3 text-right">Reguler</th>
                    <th className="py-2.5 px-3 text-right">Potongan</th>
                    <th className="py-2.5 px-3">Sesi</th>
                    <th className="py-2.5 px-3">Status Validasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {parsedRows.slice(0, 100).map((r) => (
                    <tr key={`${r.rowNumber}-${r.fingerprint}`} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-mono text-slate-500">#{r.rowNumber}</td>
                      <td className="py-2 px-3 font-mono whitespace-nowrap">{r.tanggalTransaksi || '-'}</td>
                      <td className="py-2 px-3 font-semibold text-slate-900">{r.kelas || '-'}</td>
                      <td className="py-2 px-3 text-slate-900">{r.namaSiswa || '-'}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRupiah(r.tabunganWajib)}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{formatRupiah(r.tabunganReguler)}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-amber-700">
                        {formatRupiah(r.potongan)}
                      </td>
                      <td className="py-2 px-3">{r.sesi}</td>
                      <td className="py-2 px-3">
                        <span
                          className={
                            r.status === 'VALID'
                              ? 'text-emerald-700 font-semibold'
                              : r.status === 'UNMATCHED_STUDENT'
                                ? 'text-amber-700 font-semibold'
                                : 'text-red-700 font-semibold'
                          }
                        >
                          {r.status}
                        </span>
                        {r.issue && <span className="text-slate-500"> · {r.issue}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
