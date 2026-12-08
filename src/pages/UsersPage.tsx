import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, KeyRound, Plus, X } from 'lucide-react';
import { api } from '../services/api';
import type { KelasRecord, Role, SafeUser, SiswaRecord } from '../types';
import { formatDateTimeJakarta, roleLabel } from '../utils/format';

export function UsersPage() {
  const [users, setUsers] = useState<SafeUser[]>([]);
  const [classes, setClasses] = useState<KelasRecord[]>([]);
  const [students, setStudents] = useState<SiswaRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Create User Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [namaLengkap, setNamaLengkap] = useState('');
  const [email, setEmail] = useState('');
  const [noHp, setNoHp] = useState('');
  const [role, setRole] = useState<Role>('PETUGAS');
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [hubungan, setHubungan] = useState('Orang Tua');

  // Reset Password Modal
  const [resetTarget, setResetTarget] = useState<SafeUser | null>(null);
  const [resetPassword, setResetPassword] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, cRes, sRes] = await Promise.all([api.getUsers(), api.getClasses(), api.getStudents()]);
      setUsers(uRes.users);
      setClasses(cRes.classes);
      setStudents(sRes.students);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const resetForm = () => {
    setUsername('');
    setPassword('');
    setNamaLengkap('');
    setEmail('');
    setNoHp('');
    setRole('PETUGAS');
    setSelectedClassIds([]);
    setSelectedStudentIds([]);
    setHubungan('Orang Tua');
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await api.createUser({
        USERNAME: username.trim().toLowerCase(),
        PASSWORD: password,
        NAMA_LENGKAP: namaLengkap.trim(),
        ROLE: role,
        EMAIL: email.trim(),
        NO_HP: noHp.trim(),
        assignedClassIds: role === 'GURU' ? selectedClassIds : undefined,
        linkedStudents:
          role === 'ORANG_TUA'
            ? selectedStudentIds.map((id) => ({ siswaId: id, hubungan }))
            : undefined,
      });
      setSuccess(
        `Akun "${username.trim().toLowerCase()}" (${roleLabel(role)}) berhasil dibuat.${
          role === 'ORANG_TUA' ? ' Akun wajib mengganti password saat login pertama.' : ''
        }`
      );
      setModalOpen(false);
      resetForm();
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat akun pengguna.');
    }
  };

  const handleToggleUserStatus = async (u: SafeUser) => {
    setError(null);
    const next = u.STATUS === 'AKTIF' ? 'NONAKTIF' : 'AKTIF';
    try {
      await api.updateUser(u.USER_ID, { STATUS: next });
      setSuccess(`Status akun ${u.USERNAME} diubah menjadi ${next}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengubah status pengguna.');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setError(null);
    try {
      await api.updateUser(resetTarget.USER_ID, {
        NEW_PASSWORD: resetPassword,
        MUST_CHANGE_PASSWORD: true,
      });
      setSuccess(`Password akun ${resetTarget.USERNAME} berhasil direset.`);
      setResetTarget(null);
      setResetPassword('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mereset password.');
    }
  };

  const toggleSelection = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0B1F3A]">Manajemen Pengguna & Orang Tua</h2>
          <p className="text-sm text-slate-600 mt-1">
            Buat akun Admin, Petugas Tabungan, Wali Kelas (terhubung ke kelas), dan Orang Tua (terhubung ke 1 atau
            beberapa anak).
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            resetForm();
            setModalOpen(true);
          }}
          className="h-10 inline-flex items-center gap-2 px-4 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg whitespace-nowrap self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          Tambah Pengguna
        </button>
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

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Nama · Username</th>
                <th className="py-3 px-4">Peran (Role)</th>
                <th className="py-3 px-4">Cakupan Akses</th>
                <th className="py-3 px-4">Status · Keamanan</th>
                <th className="py-3 px-4">Terakhir Login</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Memuat daftar pengguna...
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.USER_ID} className={u.STATUS === 'NONAKTIF' ? 'opacity-60' : 'hover:bg-slate-50/70'}>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{u.NAMA_LENGKAP}</div>
                      <div className="text-xs font-mono text-slate-500">@{u.USERNAME}</div>
                    </td>
                    <td className="py-3 px-4 font-medium text-[#0B1F3A]">{roleLabel(u.ROLE)}</td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {u.ROLE === 'ADMIN' && 'Akses penuh seluruh modul'}
                      {u.ROLE === 'PETUGAS' && 'Input transaksi & laporan operasional'}
                      {u.ROLE === 'GURU' &&
                        (u.assignedClassIds && u.assignedClassIds.length > 0
                          ? `Kelas: ${u.assignedClassIds.join(', ')}`
                          : 'Belum ditugaskan ke kelas')}
                      {u.ROLE === 'ORANG_TUA' &&
                        `${u.linkedStudentIds?.length || 0} anak terhubung`}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span className={u.STATUS === 'AKTIF' ? 'font-semibold text-emerald-700' : 'font-semibold text-red-700'}>
                        {u.STATUS}
                      </span>
                      {u.MUST_CHANGE_PASSWORD && (
                        <span className="text-amber-700"> · Wajib ganti password</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                      {formatDateTimeJakarta(u.TERAKHIR_LOGIN)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setResetTarget(u);
                            setResetPassword('');
                          }}
                          className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          Reset Password
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleUserStatus(u)}
                          className="h-8 px-2.5 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 rounded"
                        >
                          {u.STATUS === 'AKTIF' ? 'Nonaktifkan' : 'Aktifkan'}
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

      {/* Create User Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleCreateUser}
            className="w-full max-w-xl max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
              <h3 className="font-display font-bold text-base text-[#0B1F3A]">Tambah Akun Pengguna Baru</h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Peran (Role) *</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value as Role)}
                    className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="PETUGAS">Petugas Tabungan</option>
                    <option value="GURU">Guru / Wali Kelas</option>
                    <option value="ORANG_TUA">Orang Tua / Wali</option>
                    <option value="ADMIN">Administrator</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Username *</label>
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="contoh: ibu.aisyah"
                    className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Nama Lengkap *</label>
                  <input
                    type="text"
                    required
                    value={namaLengkap}
                    onChange={(e) => setNamaLengkap(e.target.value)}
                    className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Password Awal (min. 8) *</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Email (Opsional)</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                {role === 'ORANG_TUA' && (
                  <div>
                    <label className="block text-sm font-medium text-slate-700 mb-1">No. HP Orang Tua</label>
                    <input
                      type="text"
                      value={noHp}
                      onChange={(e) => setNoHp(e.target.value)}
                      className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg"
                    />
                  </div>
                )}
              </div>

              {role === 'GURU' && (
                <div className="space-y-2 pt-2 border-t border-slate-200">
                  <label className="block text-sm font-medium text-slate-700">
                    Pilih Kelas Binaan (Wali Kelas)
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {classes.map((k) => {
                      const active = selectedClassIds.includes(k.KELAS_ID);
                      return (
                        <button
                          key={k.KELAS_ID}
                          type="button"
                          onClick={() => toggleSelection(selectedClassIds, k.KELAS_ID, setSelectedClassIds)}
                          className={`h-9 text-xs font-semibold rounded-lg border transition-colors ${
                            active
                              ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {k.NAMA_KELAS.replace('KELAS ', '')}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {role === 'ORANG_TUA' && (
                <div className="space-y-3 pt-2 border-t border-slate-200">
                  <div className="flex items-center justify-between">
                    <label className="block text-sm font-medium text-slate-700">
                      Hubungkan dengan Anak ({selectedStudentIds.length} dipilih)
                    </label>
                    <select
                      value={hubungan}
                      onChange={(e) => setHubungan(e.target.value)}
                      className="h-8 px-2 text-xs border border-slate-300 rounded-md"
                    >
                      <option value="Ayah">Ayah</option>
                      <option value="Ibu">Ibu</option>
                      <option value="Orang Tua">Orang Tua</option>
                      <option value="Wali">Wali</option>
                    </select>
                  </div>
                  <div className="max-h-44 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                    {students.length === 0 ? (
                      <div className="p-4 text-xs text-slate-500 text-center">
                        Belum ada data siswa. Tambahkan data siswa terlebih dahulu.
                      </div>
                    ) : (
                      students.map((s) => (
                        <label
                          key={s.SISWA_ID}
                          className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                        >
                          <span className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={selectedStudentIds.includes(s.SISWA_ID)}
                              onChange={() =>
                                toggleSelection(selectedStudentIds, s.SISWA_ID, setSelectedStudentIds)
                              }
                            />
                            <span className="font-medium text-slate-900">{s.NAMA_SISWA}</span>
                          </span>
                          <span className="text-slate-500">{s.NAMA_KELAS}</span>
                        </label>
                      ))
                    )}
                  </div>
                  <p className="text-xs text-amber-700">
                    Catatan: Akun Orang Tua otomatis diminta mengganti password saat login pertama kali.
                  </p>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 px-6 py-4 bg-slate-50 border-t border-slate-200 shrink-0">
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
                Simpan Pengguna
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleResetPassword}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-6 space-y-4 shadow-xl"
          >
            <h3 className="font-display font-bold text-lg text-[#0B1F3A]">
              Reset Password: @{resetTarget.USERNAME}
            </h3>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Password Baru Sementara (min. 8 karakter)
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                className="w-full h-11 px-3.5 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="h-10 px-4 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg"
              >
                Batal
              </button>
              <button
                type="submit"
                className="h-10 px-4 text-sm font-semibold text-white bg-[#0B1F3A] rounded-lg"
              >
                Simpan Password Baru
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
