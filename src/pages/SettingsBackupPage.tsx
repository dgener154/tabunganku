import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  DatabaseBackup,
  Download,
  ExternalLink,
  FileSpreadsheet,
  ImagePlus,
  RefreshCw,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { SitabLogo } from '../components/SitabLogo';
import { useAuth } from '../hooks/useAuth';
import { api } from '../services/api';
import { formatFriendlyFirebaseError } from '../services/firestoreErrors';
import { SITAB_GAS_SCRIPT_TEMPLATE, type GasSyncResult } from '../services/gasSync';
import type { BackupRecord, PengaturanMap } from '../types';
import { formatDateTimeJakarta } from '../utils/format';

const ALLOWED_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

function resizeLogoFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ALLOWED_LOGO_TYPES.includes(file.type)) {
      reject(new Error('Format file harus PNG, JPG, atau WebP.'));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      reject(new Error('Ukuran file gambar maksimal 5 MB sebelum dioptimalkan.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file logo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('File gambar tidak dapat diproses.'));
      img.onload = () => {
        const maxDim = 220;
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.max(1, Math.round(width * ratio));
          height = Math.max(1, Math.round(height * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Browser tidak mendukung pemrosesan gambar.'));
          return;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        let output = canvas.toDataURL('image/png');
        if (output.length > 220_000) {
          output = canvas.toDataURL('image/jpeg', 0.82);
        }
        if (output.length > 280_000) {
          output = canvas.toDataURL('image/jpeg', 0.65);
        }
        resolve(output);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function SettingsBackupPage() {
  const { refreshSettings } = useAuth();
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const [form, setForm] = useState<PengaturanMap>({
    NAMA_SEKOLAH: '',
    ALAMAT_SEKOLAH: '',
    KEPALA_SEKOLAH: '',
    TAHUN_PELAJARAN: '',
    NOMINAL_TABUNGAN_WAJIB: '2000',
    JAM_SESI_PAGI: '',
    JAM_SESI_SIANG: '',
    GAS_WEBAPP_URL: '',
    GAS_SYNC_TOKEN: '',
    LAST_GAS_SYNC_AT: '',
    LOGO_SEKOLAH: '',
  });
  const [backups, setBackups] = useState<BackupRecord[]>([]);
  const [backupNote, setBackupNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [syncingGas, setSyncingGas] = useState(false);
  const [lastGasResult, setLastGasResult] = useState<GasSyncResult | null>(null);
  const [gasModalOpen, setGasModalOpen] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  const [pendingRestoreFile, setPendingRestoreFile] = useState<{ name: string; content: string } | null>(null);
  const [restoring, setRestoring] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [setRes, bkpRes] = await Promise.all([api.getSettings(), api.getBackups()]);
      setForm({
        ...setRes.settings,
        GAS_WEBAPP_URL: setRes.settings.GAS_WEBAPP_URL || '',
        GAS_SYNC_TOKEN: setRes.settings.GAS_SYNC_TOKEN || '',
        LAST_GAS_SYNC_AT: setRes.settings.LAST_GAS_SYNC_AT || '',
        LOGO_SEKOLAH: setRes.settings.LOGO_SEKOLAH || '',
      });
      setBackups(bkpRes.backups);
    } catch (err) {
      setError(formatFriendlyFirebaseError(err, 'Gagal memuat pengaturan dan riwayat backup.'));
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleLogoFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setSuccess(null);
    setUploadingLogo(true);
    try {
      const optimizedDataUrl = await resizeLogoFileToDataUrl(file);
      const nextForm = { ...form, LOGO_SEKOLAH: optimizedDataUrl };
      setForm(nextForm);
      await api.updateSettings({ LOGO_SEKOLAH: optimizedDataUrl });
      await refreshSettings();
      setSuccess(
        'Logo lembaga berhasil diunggah dan langsung diterapkan pada halaman login, sidebar, dan bukti transaksi.'
      );
    } catch (err) {
      setError(formatFriendlyFirebaseError(err, 'Gagal mengunggah logo lembaga.'));
    } finally {
      setUploadingLogo(false);
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  };

  const handleRemoveLogo = async () => {
    setError(null);
    setSuccess(null);
    setUploadingLogo(true);
    try {
      setForm((prev) => ({ ...prev, LOGO_SEKOLAH: '' }));
      await api.updateSettings({ LOGO_SEKOLAH: '' });
      await refreshSettings();
      setSuccess('Logo lembaga dihapus. Sistem kembali menggunakan logo standar SITAB.');
    } catch (err) {
      setError(formatFriendlyFirebaseError(err, 'Gagal menghapus logo lembaga.'));
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSaving(true);
    try {
      await api.updateSettings(form);
      await refreshSettings();
      setSuccess('Pengaturan identitas sekolah dan konfigurasi SITAB berhasil disimpan ke cloud.');
    } catch (err) {
      setError(formatFriendlyFirebaseError(err, 'Gagal menyimpan pengaturan.'));
    } finally {
      setSaving(false);
    }
  };

  const handleSyncToGoogleSheets = async () => {
    setError(null);
    setSuccess(null);
    setLastGasResult(null);
    const url = (form.GAS_WEBAPP_URL || '').trim();
    if (!url) {
      setError('Masukkan URL Web App Google Apps Script (/exec) terlebih dahulu sebelum sinkronisasi.');
      return;
    }
    setSyncingGas(true);
    try {
      const result = await api.syncToGoogleSheets({
        gasWebAppUrl: url,
        syncToken: (form.GAS_SYNC_TOKEN || '').trim(),
        saveDriveBackup: true,
      });
      setLastGasResult(result);
      setSuccess(
        `Sinkronisasi ke Google Spreadsheet & arsip Google Drive berhasil (${result.counts?.siswa ?? 0} siswa, ${result.counts?.transaksi ?? 0} transaksi).`
      );
      await loadAll();
      await refreshSettings();
    } catch (err) {
      setError(formatFriendlyFirebaseError(err, 'Gagal menyinkronkan data ke Google Spreadsheet.'));
    } finally {
      setSyncingGas(false);
    }
  };

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(SITAB_GAS_SCRIPT_TEMPLATE);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2500);
    } catch {
      setError('Gagal menyalin kode otomatis. Silakan blok teks kode lalu tekan Ctrl+C.');
    }
  };

  const handleCreateBackup = async () => {
    setError(null);
    setSuccess(null);
    setCreatingBackup(true);
    try {
      const res = await api.createBackup(backupNote.trim() || 'Backup manual oleh Admin');
      setBackupNote('');
      setSuccess(`Backup ${res.backup.BACKUP_ID} berhasil dicatat dan file JSON telah diunduh ke perangkat Anda.`);
      await loadAll();
    } catch (err) {
      setError(formatFriendlyFirebaseError(err, 'Gagal membuat backup.'));
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleRestoreFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setPendingRestoreFile({
        name: file.name,
        content: String(reader.result || ''),
      });
    };
    reader.readAsText(file, 'utf-8');
    if (restoreInputRef.current) restoreInputRef.current.value = '';
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestoreFile) return;
    setError(null);
    setSuccess(null);
    setRestoring(true);
    try {
      const res = await api.restoreBackupFromJson(pendingRestoreFile.content);
      setPendingRestoreFile(null);
      setSuccess(
        `Pemulihan selesai: ${res.studentsRestored} data siswa dan ${res.transactionsRestored} transaksi baru berhasil dipulihkan ke database cloud.`
      );
      await loadAll();
      await refreshSettings();
    } catch (err) {
      setError(formatFriendlyFirebaseError(err, 'Gagal memulihkan file backup JSON.'));
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-2xl font-bold text-[#0B1F3A]">Pengaturan Sekolah, Spreadsheet &amp; Backup</h2>
        <p className="text-sm text-slate-600 mt-1">
          Kelola identitas sekolah, logo lembaga, nominal tabungan wajib, sinkronisasi Google Spreadsheet + Drive,
          serta arsip backup JSON.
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
          <div className="space-y-1.5">
            <div>{success}</div>
            {lastGasResult && (lastGasResult.spreadsheetUrl || lastGasResult.driveFileUrl) && (
              <div className="flex flex-wrap items-center gap-3 pt-1">
                {lastGasResult.spreadsheetUrl && (
                  <a
                    href={lastGasResult.spreadsheetUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-900 underline"
                  >
                    Buka Google Spreadsheet
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {lastGasResult.driveFileUrl && (
                  <a
                    href={lastGasResult.driveFileUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-900 underline"
                  >
                    Buka Arsip Backup Drive
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* School Settings Form */}
      <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="border-b border-slate-200 pb-3">
          <h3 className="font-display font-bold text-base text-[#0B1F3A]">
            Identitas Sekolah, Logo Lembaga &amp; Konfigurasi
          </h3>
        </div>

        {/* Institutional Logo Upload Section */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5 pb-6 border-b border-slate-200">
          <div className="flex items-center gap-4">
            <SitabLogo size="lg" variant="dark" showText={false} logoUrl={form.LOGO_SEKOLAH} />
            <div className="space-y-1">
              <div className="text-sm font-semibold text-[#0B1F3A]">Logo Lembaga / Sekolah</div>
              <p className="text-xs text-slate-500 max-w-md leading-relaxed">
                Unggah logo resmi madrasah/sekolah (PNG, JPG, atau WebP). Logo otomatis dioptimalkan dan tampil di
                halaman login, sidebar, serta bukti transaksi cetak/PDF.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={logoInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={handleLogoFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploadingLogo}
              onClick={() => logoInputRef.current?.click()}
              className="h-10 inline-flex items-center gap-2 px-4 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#132C52] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <ImagePlus className="h-4 w-4" />
              {uploadingLogo ? 'Mengunggah...' : form.LOGO_SEKOLAH ? 'Ganti Logo' : 'Upload Logo Lembaga'}
            </button>
            {form.LOGO_SEKOLAH && (
              <button
                type="button"
                disabled={uploadingLogo}
                onClick={() => void handleRemoveLogo()}
                className="h-10 inline-flex items-center gap-1.5 px-3.5 text-sm font-medium text-red-700 bg-white border border-red-200 hover:bg-red-50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <Trash2 className="h-4 w-4" />
                Hapus Logo
              </button>
            )}
          </div>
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
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Nominal Tabungan Wajib Default (Rp)
            </label>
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
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="h-11 inline-flex items-center gap-2 px-5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg whitespace-nowrap"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </div>
      </form>

      {/* Google Spreadsheet + Google Drive Archive Sync Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5 text-emerald-700" />
              <h3 className="font-display font-bold text-base text-[#0B1F3A]">
                Sinkronisasi &amp; Arsip Google Spreadsheet (Google Drive)
              </h3>
            </div>
            <p className="text-xs text-slate-600 max-w-2xl leading-relaxed">
              Kirim seluruh data dari database cloud SITAB ke 9 sheet Google Spreadsheet sekolah sekaligus simpan
              arsip JSON otomatis ke folder Google Drive <span className="font-mono">SITAB_BACKUP_MI_MUSLIMAT_NU</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setGasModalOpen(true)}
            className="h-9 inline-flex items-center gap-1.5 px-3.5 text-xs font-semibold text-[#0B1F3A] bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg whitespace-nowrap shrink-0"
          >
            <Code2 className="h-4 w-4" />
            Lihat / Salin Kode Apps Script
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              URL Web App Google Apps Script (/exec)
            </label>
            <input
              type="url"
              value={form.GAS_WEBAPP_URL || ''}
              onChange={(e) => setForm({ ...form, GAS_WEBAPP_URL: e.target.value })}
              placeholder="https://script.google.com/macros/s/.../exec"
              className="w-full h-11 px-3.5 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1.5">
              Token Sinkronisasi (Opsional)
            </label>
            <input
              type="password"
              value={form.GAS_SYNC_TOKEN || ''}
              onChange={(e) => setForm({ ...form, GAS_SYNC_TOKEN: e.target.value })}
              placeholder="Kosongkan jika tidak diset"
              className="w-full h-11 px-3.5 text-sm font-mono border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
          <div className="text-xs text-slate-500">
            Terakhir disinkronkan:{' '}
            <span className="font-mono font-medium text-slate-700">
              {form.LAST_GAS_SYNC_AT ? formatDateTimeJakarta(form.LAST_GAS_SYNC_AT) : 'Belum pernah'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={syncingGas}
              onClick={() => void handleSyncToGoogleSheets()}
              className="h-10 inline-flex items-center gap-2 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
            >
              <RefreshCw className={`h-4 w-4 ${syncingGas ? 'animate-spin' : ''}`} />
              {syncingGas ? 'Menyinkronkan...' : 'Sinkronkan ke Google Spreadsheet Sekarang'}
            </button>
          </div>
        </div>
      </div>

      {/* Backup & Restore Section */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-6 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="font-display font-bold text-base text-[#0B1F3A]">Backup &amp; Pemulihan Arsip JSON</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Unduh cadangan penuh format JSON untuk disimpan offline/Google Drive, atau pulihkan data dari file JSON
              backup.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={backupNote}
              onChange={(e) => setBackupNote(e.target.value)}
              placeholder="Catatan backup (opsional)"
              className="h-10 px-3 text-sm border border-slate-300 rounded-lg w-52"
            />
            <button
              type="button"
              disabled={creatingBackup}
              onClick={() => void handleCreateBackup()}
              className="h-10 inline-flex items-center gap-2 px-4 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#132C52] disabled:opacity-50 rounded-lg whitespace-nowrap"
            >
              <DatabaseBackup className="h-4 w-4" />
              {creatingBackup ? 'Membuat...' : 'Backup & Unduh JSON'}
            </button>
            <input
              ref={restoreInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleRestoreFileSelected}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => restoreInputRef.current?.click()}
              className="h-10 inline-flex items-center gap-2 px-3.5 text-sm font-medium text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-lg whitespace-nowrap"
            >
              <Upload className="h-4 w-4" />
              Pulihkan dari JSON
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
                    Belum ada riwayat backup. Klik tombol Backup &amp; Unduh JSON untuk membuat arsip pertama.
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
                      <span className="font-semibold text-slate-900">{b.TYPE}</span> · {b.CREATED_BY}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">{b.KETERANGAN}</td>
                    <td className="py-3 px-4 text-right font-mono text-xs text-slate-700 whitespace-nowrap">
                      {b.TOTAL_SISWA} siswa · {b.TOTAL_TRANSAKSI} trx (
                      {Math.max(1, Math.round(b.FILE_SIZE_BYTES / 1024))} KB)
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void api.downloadBackup(b.BACKUP_ID)}
                        className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Unduh Snapshot
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Google Apps Script Guide & Code Modal */}
      {gasModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
              <div>
                <h3 className="font-display font-bold text-base text-[#0B1F3A]">
                  Panduan &amp; Kode Google Apps Script (SITAB Sync)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pasang kode ini di Google Spreadsheet sekolah untuk mengaktifkan sinkronisasi 9 sheet + arsip Google Drive.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGasModalOpen(false)}
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              <ol className="text-xs text-slate-700 space-y-1.5 list-decimal list-inside bg-slate-50 border border-slate-200 rounded-lg p-4">
                <li>
                  Buat <strong>Google Spreadsheet</strong> baru di Google Drive sekolah, lalu klik menu{' '}
                  <strong>Extensions → Apps Script</strong>.
                </li>
                <li>
                  Hapus seluruh kode bawaan, tempel kode di bawah ini, lalu tekan <strong>Save</strong>.
                </li>
                <li>
                  Pilih fungsi <code className="font-mono font-semibold">setupDatabase</code> lalu klik{' '}
                  <strong>Run</strong> sekali (izinkan akses Spreadsheet &amp; Google Drive).
                </li>
                <li>
                  Klik <strong>Deploy → New deployment → Web app</strong> (Execute as: <em>Me</em>, Who has access:{' '}
                  <em>Anyone</em>), salin URL <code className="font-mono">/exec</code>, lalu tempel di halaman ini.
                </li>
              </ol>

              <div className="relative">
                <pre className="text-[11px] leading-relaxed font-mono bg-[#0B1F3A] text-slate-100 p-4 rounded-lg overflow-x-auto max-h-80">
                  {SITAB_GAS_SCRIPT_TEMPLATE}
                </pre>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 px-6 py-4 bg-slate-50 border-t border-slate-200 shrink-0">
              <button
                type="button"
                onClick={() => setGasModalOpen(false)}
                className="h-10 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg whitespace-nowrap"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => void handleCopyScript()}
                className="h-10 inline-flex items-center gap-2 px-4 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg whitespace-nowrap"
              >
                {copiedScript ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copiedScript ? 'Kode Berhasil Disalin' : 'Salin Kode Script'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Restore JSON Confirmation Modal */}
      {pendingRestoreFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xl">
            <h3 className="font-display font-bold text-lg text-[#0B1F3A]">Konfirmasi Pemulihan Arsip JSON</h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              Data kelas, siswa, dan transaksi yang belum ada dari file{' '}
              <span className="font-mono font-semibold text-slate-900">{pendingRestoreFile.name}</span> akan
              dipulihkan ke database cloud SITAB. Lanjutkan?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={restoring}
                onClick={() => setPendingRestoreFile(null)}
                className="h-10 px-4 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg whitespace-nowrap"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={() => void handleConfirmRestore()}
                className="h-10 px-4 text-sm font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
              >
                {restoring ? 'Memulihkan...' : 'Ya, Pulihkan Data'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
