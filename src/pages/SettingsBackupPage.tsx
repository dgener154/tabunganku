import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, DatabaseBackup, Download, RotateCcw, Save } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { api } from '../services/api';
import type { BackupRecord, PengaturanMap } from '../types';
import { formatDateTimeJakarta } from '../utils/format';

export function SettingsBackupPage() {
  const { refreshSettings } = useAuth();
  const [form, setForm] = useState<PengaturanMap>({
    NAMA_SEKOLAH: '',
    ALAMAT_SEKOLAH: '',
    KEPALA_SEKOLAH: '',
    TAHUN_PELAJARAN: '',
    NOMINAL_TABUNGAN_WAJIB: '2000',
    JAM_SESI_PAGI: '',
    JAM_SESI_SIANG: '',
    GAS_WEBAPP_URL: '',
  });
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [backupNote, setBackupNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [restoreConfirmId, setRestoreConfirmId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [setRes, bkpRes] = await Promise.all([api.getSettings(), api.getBackups()]);
    setForm(setRes.settings);
    setBackups(bkpRes.backups);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSaving(true);
    try {
      await api.updateSettings(form);
      await refreshSettings();
      setSuccess('Pengaturan identitas sekolah dan konfigurasi SITAB berhasil disimpan.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateBackup = async () => {
    setError(null);
    setSuccess(null);
    setCreatingBackup(true);
    try {
      const res = await api.createBackup(backupNote.trim() || 'Backup manual oleh Admin');
      setBackupNote('');
      setSuccess(`Backup ${res.backup.BACKUP_ID} berhasil dibuat dan tersimpan di server.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat backup.');
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleRestore = async (backupId: string) => {
    setError(null);
    setSuccess(null);
    try {
      await api.restoreBackup(backupId);
      setRestoreConfirmId(null);
      setSuccess(`Database berhasil dipulihkan ke titik backup ${backupId}.`);
      await loadAll();
      await refreshSettings();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memulihkan database.');
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A]">Pengaturan Sekolah & Backup Data</h2>
        <p className="text-sm text-slate-600 mt-1">
          Kelola identitas sekolah, nominal default tabungan wajib, integrasi URL Google Apps Script, serta cadangan
          database.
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

      {/* School Settings Form */}
      <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="border-b border-slate-200 pb-3">
          <h3 className="font-display font-bold text-base text-[#0B1F3A]">Identitas Sekolah & Konfigurasi</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Nama Sekolah</label>
            <input
              type="text"
              required
              value={form.NAMA_SEKOLAH || ''}
              onChange={(e) => setForm({ ...form, NAMA_SEKOLAH: e.target.value })}
              className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Nama Kepala Sekolah</label>
            <input
              type="text"
              value={form.KEPALA_SEKOLAH || ''}
              onChange={(e) => setForm({ ...form, KEPALA_SEKOLAH: e.target.value })}
              className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Alamat Sekolah</label>
            <input
              type="text"
              value={form.ALAMAT_SEKOLAH || ''}
              onChange={(e) => setForm({ ...form, ALAMAT_SEKOLAH: e.target.value })}
              className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Tahun Pelajaran</label>
            <input
              type="text"
              value={form.TAHUN_PELAJARAN || ''}
              onChange={(e) => setForm({ ...form, TAHUN_PELAJARAN: e.target.value })}
              className="w-full h-11 px-3.5 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Nominal Tabungan Wajib Default (Rp)</label>
            <input
              type="number"
              min={0}
              step={500}
              value={form.NOMINAL_TABUNGAN_WAJIB || '2000'}
              onChange={(e) => setForm({ ...form, NOMINAL_TABUNGAN_WAJIB: e.target.value })}
              className="w-full h-11 px-3.5 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Jadwal Sesi Pagi</label>
            <input
              type="text"
              value={form.JAM_SESI_PAGI || ''}
              onChange={(e) => setForm({ ...form, JAM_SESI_PAGI: e.target.value })}
              className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">Jadwal Sesi Siang</label>
            <input
              type="text"
              value={form.JAM_SESI_SIANG || ''}
              onChange={(e) => setForm({ ...form, JAM_SESI_SIANG: e.target.value })}
              className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              URL Web App Google Apps Script (Opsional untuk Tahap 2 Sinkronisasi Google Sheets)
            </label>
            <input
              type="url"
              value={form.GAS_WEBAPP_URL || ''}
              onChange={(e) => setForm({ ...form, GAS_WEBAPP_URL: e.target.value })}
              placeholder="https://script.google.com/macros/s/.../exec"
              className="w-full h-11 px-3.5 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="h-11 inline-flex items-center gap-2 px-5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </div>
      </form>

      {/* Backup & Restore Section */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-6 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h3 className="font-display font-bold text-base text-[#0B1F3A]">Backup & Pemulihan Database</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Buat cadangan snapshot penuh, unduh file JSON untuk arsip Google Drive, atau pulihkan data secara aman.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={backupNote}
              onChange={(e) => setBackupNote(e.target.value)}
              placeholder="Catatan backup (opsional)"
              className="h-10 px-3 text-sm border border-slate-300 rounded-lg w-56"
            />
            <button
              type="button"
              disabled={creatingBackup}
              onClick={() => void handleCreateBackup()}
              className="h-10 inline-flex items-center gap-2 px-4 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#132C52] rounded-lg whitespace-nowrap"
            >
              <DatabaseBackup className="h-4 w-4" />
              {creatingBackup ? 'Membuat...' : 'Backup Manual Sekarang'}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Waktu · ID Backup</th>
                <th className="py-3 px-4">Jenis · Pembuat</th>
                <th className="py-3 px-4">Keterangan</th>
                <th className="py-3 px-4 text-right">Cakupan Data</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {backups.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-500">
                    Belum ada riwayat backup. Klik tombol Backup Manual Sekarang untuk membuat arsip pertama.
                  </td>
                </tr>
              ) : (
                backups.map((b) => (
                  <tr key={b.BACKUP_ID} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono text-xs text-slate-900">{formatDateTimeJakarta(b.CREATED_AT)}</div>
                      <div className="font-mono text-[11px] text-slate-400">{b.BACKUP_ID}</div>
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span className="font-semibold text-slate-900">{b.TYPE}</span> · @{b.CREATED_BY}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">{b.KETERANGAN}</td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-slate-700 whitespace-nowrap">
                      {b.TOTAL_SISWA} siswa · {b.TOTAL_TRANSAKSI} trx ({Math.max(1, Math.round(b.FILE_SIZE_BYTES / 1024))} KB)
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void api.downloadBackup(b.BACKUP_ID)}
                          className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Unduh
                        </button>
                        <button
                          type="button"
                          onClick={() => setRestoreConfirmId(b.BACKUP_ID)}
                          className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-amber-800 hover:bg-amber-50 rounded"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Pulihkan
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Restore Confirmation Modal */}
      {restoreConfirmId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xl">
            <h3 className="font-display font-bold text-lg text-[#0B1F3A]">Konfirmasi Pemulihan Database</h3>
            <p className="text-sm text-slate-600">
              Seluruh data siswa, transaksi, dan pengajuan akan dikembalikan ke kondisi pada backup{' '}
              <span className="font-mono font-semibold text-slate-900">{restoreConfirmId}</span>. Lanjutkan?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRestoreConfirmId(null)}
                className="h-10 px-4 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void handleRestore(restoreConfirmId)}
                className="h-10 px-4 text-sm font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg"
              >
                Ya, Pulihkan Data
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
