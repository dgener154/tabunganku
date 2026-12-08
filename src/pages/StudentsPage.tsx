import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Download,
  Edit3,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { api } from '../services/api';
import type { KelasRecord, PengajuanPenarikanRecord, SafeUser, SiswaRecord, TransaksiRecord } from '../types';
import { exportObjectsToExcel, readExcelSheetMatrix } from '../utils/excel';
import { formatDateJakarta, formatRupiah } from '../utils/format';

export function StudentsPage() {
  const { user } = useAuth();
  const isAdmin = user?.ROLE === 'ADMIN';

  const [activeTab, setActiveTab] = useState<'siswa' | 'kelas'>('siswa');
  const [classes, setClasses] = useState<KelasRecord[]>([]);
  const [students, setStudents] = useState<SiswaRecord[]>([]);
  const [teachers, setTeachers] = useState<SafeUser[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [kelasFilter, setKelasFilter] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Add / Edit Student Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<SiswaRecord | null>(null);
  const [formState, setFormState] = useState({
    NIS: '',
    NISN: '',
    NAMA_SISWA: '',
    KELAS_ID: '',
    NAMA_AYAH: '',
    NAMA_IBU: '',
    NO_HP_ORANG_TUA: '',
  });

  // Student Ledger Drawer
  const [ledgerData, setLedgerData] = useState<{
    student: SiswaRecord;
    transactions: TransaksiRecord[];
    withdrawals: PengajuanPenarikanRecord[];
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [clsRes, stdRes] = await Promise.all([
        api.getClasses(),
        api.getStudents({
          kelasId: kelasFilter || undefined,
          search: search || undefined,
          includeInactive,
        }),
      ]);
      setClasses(clsRes.classes);
      setStudents(stdRes.students);

      if (isAdmin) {
        const usrRes = await api.getUsers();
        setTeachers(usrRes.users.filter((u) => u.ROLE === 'GURU' && u.STATUS === 'AKTIF'));
      }
    } finally {
      setLoading(false);
    }
  }, [kelasFilter, search, includeInactive, isAdmin]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreateModal = () => {
    setEditingStudent(null);
    setFormState({
      NIS: '',
      NISN: '',
      NAMA_SISWA: '',
      KELAS_ID: classes[0]?.KELAS_ID || '',
      NAMA_AYAH: '',
      NAMA_IBU: '',
      NO_HP_ORANG_TUA: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (s: SiswaRecord) => {
    setEditingStudent(s);
    setFormState({
      NIS: s.NIS,
      NISN: s.NISN,
      NAMA_SISWA: s.NAMA_SISWA,
      KELAS_ID: s.KELAS_ID,
      NAMA_AYAH: s.NAMA_AYAH,
      NAMA_IBU: s.NAMA_IBU,
      NO_HP_ORANG_TUA: s.NO_HP_ORANG_TUA,
    });
    setModalOpen(true);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      if (editingStudent) {
        await api.updateStudent(editingStudent.SISWA_ID, formState);
        setSuccess(`Data siswa ${formState.NAMA_SISWA} berhasil diperbarui.`);
      } else {
        await api.createStudent(formState);
        setSuccess(`Siswa ${formState.NAMA_SISWA} berhasil ditambahkan.`);
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan data siswa.');
    }
  };

  const handleToggleStatus = async (s: SiswaRecord) => {
    setError(null);
    const nextStatus = s.STATUS === 'AKTIF' ? 'NONAKTIF' : 'AKTIF';
    try {
      await api.updateStudent(s.SISWA_ID, { STATUS: nextStatus });
      setSuccess(
        `Status ${s.NAMA_SISWA} diubah menjadi ${nextStatus}. Seluruh riwayat transaksi tetap aman terjaga.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah status siswa.');
    }
  };

  const handleOpenLedger = async (siswaId: string) => {
    try {
      const res = await api.getStudentLedger(siswaId);
      setLedgerData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat riwayat siswa.');
    }
  };

  const handleExportExcel = async () => {
    const rows = students.map((s, idx) => ({
      NO: idx + 1,
      SISWA_ID: s.SISWA_ID,
      NIS: s.NIS,
      NISN: s.NISN,
      NAMA_SISWA: s.NAMA_SISWA,
      KELAS: s.NAMA_KELAS || s.KELAS_ID,
      NAMA_AYAH: s.NAMA_AYAH,
      NAMA_IBU: s.NAMA_IBU,
      NO_HP_ORANG_TUA: s.NO_HP_ORANG_TUA,
      TABUNGAN_WAJIB: s.saldo?.totalWajib || 0,
      TABUNGAN_REGULER: s.saldo?.totalReguler || 0,
      POTONGAN: s.saldo?.totalPotongan || 0,
      PENARIKAN: s.saldo?.totalPenarikan || 0,
      SALDO_AKHIR: s.saldo?.saldoAkhir || 0,
      STATUS: s.STATUS,
    }));
    await exportObjectsToExcel(
      rows,
      `SITAB-Data-Siswa-${new Date().toISOString().slice(0, 10)}.xlsx`,
      'DATA_SISWA'
    );
  };

  const handleImportExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setSuccess(null);
    try {
      const matrix = await readExcelSheetMatrix(file);
      if (matrix.length < 2) {
        setError('File Excel siswa kosong atau tidak memiliki header.');
        return;
      }
      const headers = (matrix[0] || []).map((h) => String(h ?? '').trim().toUpperCase());
      const mapped = matrix.slice(1).map((line) => {
        const record: Record<string, unknown> = {};
        headers.forEach((h, idx) => {
          record[h] = line[idx];
        });
        return {
          NAMA_SISWA: record.NAMA_SISWA || record['NAMA SISWA'] || record.NAMA || '',
          KELAS: record.KELAS || record.NAMA_KELAS || '',
          NIS: record.NIS || '',
          NISN: record.NISN || '',
          NAMA_AYAH: record.NAMA_AYAH || record['NAMA AYAH'] || '',
          NAMA_IBU: record.NAMA_IBU || record['NAMA IBU'] || '',
          NO_HP_ORANG_TUA: record.NO_HP_ORANG_TUA || record['NO HP'] || '',
        };
      });
      const res = await api.importStudents(mapped);
      setSuccess(`Impor Excel selesai: ${res.inserted} siswa baru ditambahkan, ${res.skipped} dilewati.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membaca file Excel siswa (.xlsx).');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAssignTeacher = async (kelasId: string, waliKelasId: string) => {
    setError(null);
    try {
      await api.updateClass(kelasId, { WALI_KELAS_ID: waliKelasId });
      setSuccess('Penugasan wali kelas berhasil diperbarui.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menetapkan wali kelas.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0B1F3A]">Data Siswa & Kelas</h2>
          <p className="text-sm text-slate-600 mt-1">
            Kelola identitas siswa, perpindahan kelas, saldo real-time, serta penugasan wali kelas 1A–6B.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg mr-2">
              <button
                type="button"
                onClick={() => setActiveTab('siswa')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${
                  activeTab === 'siswa' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600'
                }`}
              >
                Data Siswa
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('kelas')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${
                  activeTab === 'kelas' ? 'bg-white text-[#0B1F3A] shadow-sm' : 'text-slate-600'
                }`}
              >
                Data Kelas ({classes.length})
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={handleExportExcel}
            className="h-10 inline-flex items-center gap-2 px-3.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            Export Excel
          </button>

          {isAdmin && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls"
                onChange={handleImportExcel}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-10 inline-flex items-center gap-2 px-3.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap"
              >
                <Upload className="h-4 w-4" />
                Import Excel
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                className="h-10 inline-flex items-center gap-2 px-4 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg whitespace-nowrap"
              >
                <Plus className="h-4 w-4" />
                Tambah Siswa
              </button>
            </>
          )}
        </div>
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

      {activeTab === 'siswa' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama siswa, NIS, atau orang tua..."
                  className="h-10 pl-9 pr-3 text-sm bg-white border border-slate-300 rounded-lg w-64"
                />
              </div>
              <select
                value={kelasFilter}
                onChange={(e) => setKelasFilter(e.target.value)}
                className="h-10 px-3 text-sm bg-white border border-slate-300 rounded-lg"
              >
                <option value="">Semua Kelas</option>
                {classes.map((k) => (
                  <option key={k.KELAS_ID} value={k.KELAS_ID}>
                    {k.NAMA_KELAS}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 ml-1 select-none">
                <input
                  type="checkbox"
                  checked={includeInactive}
                  onChange={(e) => setIncludeInactive(e.target.checked)}
                  className="rounded border-slate-300"
                />
                Tampilkan siswa nonaktif
              </label>
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              {students.length} siswa ditampilkan
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Nama Siswa · NIS</th>
                  <th className="py-3 px-4">Kelas</th>
                  <th className="py-3 px-4">Orang Tua · Kontak</th>
                  <th className="py-3 px-4 text-right">Wajib</th>
                  <th className="py-3 px-4 text-right">Reguler</th>
                  <th className="py-3 px-4 text-right">Potongan</th>
                  <th className="py-3 px-4 text-right">Saldo Akhir</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      Memuat data siswa...
                    </td>
                  </tr>
                ) : students.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      Belum ada siswa tercatat. Gunakan tombol Tambah Siswa atau Import Excel.
                    </td>
                  </tr>
                ) : (
                  students.map((s) => (
                    <tr
                      key={s.SISWA_ID}
                      className={`hover:bg-slate-50/70 ${s.STATUS === 'NONAKTIF' ? 'opacity-60' : ''}`}
                    >
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{s.NAMA_SISWA}</div>
                        <div className="text-xs text-slate-500 font-mono">
                          {s.NIS ? `NIS ${s.NIS}` : s.SISWA_ID} · {s.STATUS}
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-slate-700 font-medium">
                        {s.NAMA_KELAS}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        <div>{[s.NAMA_AYAH, s.NAMA_IBU].filter(Boolean).join(' / ') || '-'}</div>
                        <div className="font-mono text-slate-400">{s.NO_HP_ORANG_TUA || '-'}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {formatRupiah(s.saldo?.totalWajib || 0)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                        {formatRupiah(s.saldo?.totalReguler || 0)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700">
                        {formatRupiah(s.saldo?.totalPotongan || 0)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-[#0B1F3A]">
                        {formatRupiah(s.saldo?.saldoAkhir || 0)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleOpenLedger(s.SISWA_ID)}
                            className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] hover:bg-blue-50 rounded"
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                            Buku
                          </button>
                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(s)}
                                className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleToggleStatus(s)}
                                className="h-8 px-2.5 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 rounded"
                              >
                                {s.STATUS === 'AKTIF' ? 'Nonaktifkan' : 'Aktifkan'}
                              </button>
                            </>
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
      ) : (
        /* Class Management Tab */
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200">
            <h3 className="font-display font-bold text-base text-[#0B1F3A]">Daftar Kelas & Penugasan Wali Kelas</h3>
            <p className="text-xs text-slate-500">
              10 kelas standar MI Muslimat NU (1A sampai 6B). Tetapkan akun Guru sebagai Wali Kelas agar dapat memantau
              kelasnya.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">ID Kelas</th>
                  <th className="py-3 px-4">Nama Kelas</th>
                  <th className="py-3 px-4 text-right">Siswa Aktif</th>
                  <th className="py-3 px-4 text-right">Total Saldo Kelas</th>
                  <th className="py-3 px-4">Wali Kelas (Guru)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classes.map((k) => (
                  <tr key={k.KELAS_ID} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs text-slate-500">{k.KELAS_ID}</td>
                    <td className="py-3 px-4 font-semibold text-[#0B1F3A]">{k.NAMA_KELAS}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{k.jumlahSiswa || 0}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatRupiah(k.totalSaldo || 0)}
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={k.WALI_KELAS_ID || ''}
                        onChange={(e) => void handleAssignTeacher(k.KELAS_ID, e.target.value)}
                        className="h-9 px-3 text-sm bg-white border border-slate-300 rounded-lg min-w-[220px]"
                      >
                        <option value="">-- Belum Ditugaskan --</option>
                        {teachers.map((t) => (
                          <option key={t.USER_ID} value={t.USER_ID}>
                            {t.NAMA_LENGKAP} (@{t.USERNAME})
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Student Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSaveStudent}
            className="w-full max-w-lg bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="font-display font-bold text-base text-[#0B1F3A]">
                {editingStudent ? 'Edit Data / Pindah Kelas Siswa' : 'Tambah Siswa Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Nama Lengkap Siswa *</label>
                  <input
                    type="text"
                    required
                    value={formState.NAMA_SISWA}
                    onChange={(e) => setFormState({ ...formState, NAMA_SISWA: e.target.value })}
                    className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Kelas *</label>
                  <select
                    required
                    value={formState.KELAS_ID}
                    onChange={(e) => setFormState({ ...formState, KELAS_ID: e.target.value })}
                    className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                  >
                    {classes.map((k) => (
                      <option key={k.KELAS_ID} value={k.KELAS_ID}>
                        {k.NAMA_KELAS}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    NIS (Untuk Akses Wali Murid)
                  </label>
                  <input
                    type="text"
                    value={formState.NIS}
                    onChange={(e) => setFormState({ ...formState, NIS: e.target.value })}
                    placeholder="Contoh: 2026001"
                    className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">NISN (Opsional)</label>
                  <input
                    type="text"
                    value={formState.NISN}
                    onChange={(e) => setFormState({ ...formState, NISN: e.target.value })}
                    className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Nama Ayah</label>
                  <input
                    type="text"
                    value={formState.NAMA_AYAH}
                    onChange={(e) => setFormState({ ...formState, NAMA_AYAH: e.target.value })}
                    className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Nama Ibu</label>
                  <input
                    type="text"
                    value={formState.NAMA_IBU}
                    onChange={(e) => setFormState({ ...formState, NAMA_IBU: e.target.value })}
                    className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">No. HP Orang Tua</label>
                <input
                  type="text"
                  value={formState.NO_HP_ORANG_TUA}
                  onChange={(e) => setFormState({ ...formState, NO_HP_ORANG_TUA: e.target.value })}
                  placeholder="08xxxxxxxxxx"
                  className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 px-6 py-4 bg-slate-50 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-10 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
              >
                Batal
              </button>
              <button
                type="submit"
                className="h-10 px-5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg"
              >
                Simpan Data Siswa
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Student Passbook / Ledger Detail Modal */}
      {ledgerData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-3xl max-h-[88vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
              <div>
                <h3 className="font-display font-bold text-lg text-[#0B1F3A]">
                  Buku Tabungan: {ledgerData.student.NAMA_SISWA}
                </h3>
                <p className="text-xs text-slate-500">
                  {ledgerData.student.NAMA_KELAS} · {ledgerData.student.SISWA_ID}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLedgerData(null)}
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="text-[11px] text-slate-500">Wajib</div>
                  <div className="font-mono font-bold text-sm text-slate-900 mt-0.5">
                    {formatRupiah(ledgerData.student.saldo?.totalWajib || 0)}
                  </div>
                </div>
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="text-[11px] text-slate-500">Reguler</div>
                  <div className="font-mono font-bold text-sm text-slate-900 mt-0.5">
                    {formatRupiah(ledgerData.student.saldo?.totalReguler || 0)}
                  </div>
                </div>
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="text-[11px] text-slate-500">Potongan</div>
                  <div className="font-mono font-bold text-sm text-amber-700 mt-0.5">
                    {formatRupiah(ledgerData.student.saldo?.totalPotongan || 0)}
                  </div>
                </div>
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg">
                  <div className="text-[11px] text-slate-500">Penarikan</div>
                  <div className="font-mono font-bold text-sm text-red-700 mt-0.5">
                    {formatRupiah(ledgerData.student.saldo?.totalPenarikan || 0)}
                  </div>
                </div>
                <div className="p-3.5 bg-[#0B1F3A] text-white rounded-lg col-span-2 sm:col-span-1">
                  <div className="text-[11px] text-slate-300">Saldo Akhir</div>
                  <div className="font-mono font-bold text-sm text-[#DFB54A] mt-0.5">
                    {formatRupiah(ledgerData.student.saldo?.saldoAkhir || 0)}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-600">
                      <th className="py-2.5 px-3">Tanggal</th>
                      <th className="py-2.5 px-3">Jenis · Sesi</th>
                      <th className="py-2.5 px-3 text-right">Wajib</th>
                      <th className="py-2.5 px-3 text-right">Reguler</th>
                      <th className="py-2.5 px-3 text-right">Potongan</th>
                      <th className="py-2.5 px-3 text-right">Dampak</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ledgerData.transactions.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-500">
                          Belum ada riwayat transaksi untuk siswa ini.
                        </td>
                      </tr>
                    ) : (
                      ledgerData.transactions.map((tx) => (
                        <tr key={tx.TRANSAKSI_ID} className={tx.STATUS === 'BATAL' ? 'opacity-50 line-through' : ''}>
                          <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                            {formatDateJakarta(tx.TANGGAL_TRANSAKSI)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {tx.JENIS_TRANSAKSI} · {tx.SESI}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatRupiah(tx.TABUNGAN_WAJIB)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                            {formatRupiah(tx.TABUNGAN_REGULER)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-amber-700">
                            {formatRupiah(tx.POTONGAN)}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${
                              tx.SALDO_DAMPAK >= 0 ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {tx.SALDO_DAMPAK >= 0 ? '+' : ''}
                            {formatRupiah(tx.SALDO_DAMPAK)}
                          </td>
                          <td className="py-2.5 px-3">{tx.STATUS}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
