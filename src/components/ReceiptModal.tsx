import { Download, Printer, X } from 'lucide-react';
import { jsPDF } from 'jspdf';
import { SitabLogo } from './SitabLogo';
import type { PengaturanMap, StudentBalanceSummary, TransaksiRecord } from '../types';
import { formatDateJakarta, formatDateTimeJakarta, formatRupiah } from '../utils/format';

interface ReceiptModalProps {
  transaction: TransaksiRecord | null;
  balance?: StudentBalanceSummary | null;
  settings?: PengaturanMap | null;
  onClose: () => void;
}

export function ReceiptModal({ transaction, balance, settings, onClose }: ReceiptModalProps) {
  if (!transaction) return null;

  const schoolName = settings?.NAMA_SEKOLAH || 'MI Muslimat NU';
  const schoolAddress = settings?.ALAMAT_SEKOLAH || '';

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ unit: 'mm', format: 'a5' });
    const hasLogo =
      settings?.LOGO_SEKOLAH &&
      /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(settings.LOGO_SEKOLAH);
    let textLeft = 14;
    if (hasLogo && settings?.LOGO_SEKOLAH) {
      try {
        const format = settings.LOGO_SEKOLAH.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
        doc.addImage(settings.LOGO_SEKOLAH, format, 14, 12, 16, 16);
        textLeft = 34;
      } catch {
        textLeft = 14;
      }
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text(schoolName, textLeft, 18);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text('SITAB – Bukti Transaksi Tabungan Siswa', textLeft, 24);
    if (schoolAddress) doc.text(schoolAddress, textLeft, 29);

    doc.setDrawColor(200);
    doc.line(14, 33, 134, 33);

    const rows: Array<[string, string]> = [
      ['No. Transaksi', transaction.TRANSAKSI_ID],
      ['Tanggal Menabung', formatDateJakarta(transaction.TANGGAL_TRANSAKSI)],
      ['Waktu Pencatatan', formatDateTimeJakarta(transaction.TIMESTAMP)],
      ['Nama Siswa', transaction.NAMA_SISWA || '-'],
      ['Kelas', transaction.NAMA_KELAS || transaction.KELAS_ID],
      ['Jenis / Sesi', `${transaction.JENIS_TRANSAKSI} / Sesi ${transaction.SESI}`],
      ['Tabungan Wajib', formatRupiah(transaction.TABUNGAN_WAJIB)],
      ['Tabungan Reguler', formatRupiah(transaction.TABUNGAN_REGULER)],
      ['Total Kredit', formatRupiah(transaction.TOTAL_KREDIT)],
      ['Potongan', formatRupiah(transaction.POTONGAN)],
      ['Penarikan', formatRupiah(transaction.JUMLAH_PENARIKAN)],
      ['Perubahan Saldo', formatRupiah(transaction.SALDO_DAMPAK)],
      ['Pengimput', transaction.PENGIMPUT_NAMA || '-'],
      ['Keterangan', transaction.KETERANGAN || '-'],
    ];

    if (balance) {
      rows.push(['Saldo Akhir Siswa', formatRupiah(balance.saldoAkhir)]);
    }

    let y = 41;
    for (const [label, val] of rows) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.text(label, 14, y);
      doc.setFont('helvetica', 'bold');
      doc.text(val, 68, y);
      y += 7;
    }

    doc.line(14, y + 3, 134, y + 3);
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.text('Bukti transaksi resmi dihasilkan oleh sistem SITAB.', 14, y + 10);
    doc.save(`Bukti-${transaction.TRANSAKSI_ID}.pdf`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]">
      <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 no-print">
          <h3 className="font-display font-bold text-slate-900 text-base">Bukti Transaksi Tabungan</h3>
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            aria-label="Tutup bukti transaksi"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-200">
            <SitabLogo size="sm" variant="dark" subtitle={schoolName} logoUrl={settings?.LOGO_SEKOLAH} />
            <div className="text-right text-xs text-slate-500">
              <div className="font-mono font-semibold text-slate-900">{transaction.TRANSAKSI_ID}</div>
              <div>{formatDateTimeJakarta(transaction.TIMESTAMP)} WIB</div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-y-2.5 gap-x-4 text-sm">
            <div className="text-slate-500">Nama Siswa</div>
            <div className="font-semibold text-slate-900 text-right">{transaction.NAMA_SISWA}</div>

            <div className="text-slate-500">Kelas</div>
            <div className="font-medium text-slate-900 text-right">{transaction.NAMA_KELAS}</div>

            <div className="text-slate-500">Tanggal Menabung</div>
            <div className="font-medium text-slate-900 text-right">
              {formatDateJakarta(transaction.TANGGAL_TRANSAKSI)}
            </div>

            <div className="text-slate-500">Jenis · Sesi</div>
            <div className="font-medium text-slate-900 text-right">
              {transaction.JENIS_TRANSAKSI} · {transaction.SESI}
            </div>
          </div>

          <div className="border-t border-b border-slate-200 py-4 space-y-2 text-sm">
            {transaction.JENIS_TRANSAKSI === 'SETORAN' ? (
              <>
                <div className="flex justify-between">
                  <span className="text-slate-600">Tabungan Wajib</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {formatRupiah(transaction.TABUNGAN_WAJIB)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Tabungan Reguler</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {formatRupiah(transaction.TABUNGAN_REGULER)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Total Kredit</span>
                  <span className="font-mono tabular-nums font-medium">
                    {formatRupiah(transaction.TOTAL_KREDIT)}
                  </span>
                </div>
                <div className="flex justify-between text-amber-700">
                  <span>Potongan</span>
                  <span className="font-mono tabular-nums font-medium">
                    -{formatRupiah(transaction.POTONGAN)}
                  </span>
                </div>
              </>
            ) : (
              <div className="flex justify-between text-red-700">
                <span>Nominal Penarikan Disetujui</span>
                <span className="font-mono tabular-nums font-semibold">
                  -{formatRupiah(transaction.JUMLAH_PENARIKAN)}
                </span>
              </div>
            )}

            <div className="flex justify-between pt-2.5 border-t border-slate-100 text-base font-bold">
              <span className="text-[#0B1F3A]">Dampak Saldo</span>
              <span
                className={`font-mono tabular-nums ${
                  transaction.SALDO_DAMPAK >= 0 ? 'text-emerald-700' : 'text-red-700'
                }`}
              >
                {transaction.SALDO_DAMPAK >= 0 ? '+' : ''}
                {formatRupiah(transaction.SALDO_DAMPAK)}
              </span>
            </div>

            {balance && (
              <div className="flex justify-between text-sm pt-1">
                <span className="text-slate-600">Saldo Akhir Siswa</span>
                <span className="font-mono tabular-nums font-bold text-[#0B1F3A]">
                  {formatRupiah(balance.saldoAkhir)}
                </span>
              </div>
            )}
          </div>

          <div className="text-xs text-slate-500 flex flex-wrap justify-between gap-2">
            <span>Petugas: {transaction.PENGIMPUT_NAMA || '-'}</span>
            <span>Status: {transaction.STATUS}</span>
          </div>
          {transaction.KETERANGAN && (
            <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              Keterangan: {transaction.KETERANGAN}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-6 py-4 bg-slate-50 border-t border-slate-200 no-print">
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            Unduh PDF
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#1D4ED8] rounded-lg hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="h-4 w-4" />
            Cetak Bukti
          </button>
        </div>
      </div>
    </div>
  );
}
