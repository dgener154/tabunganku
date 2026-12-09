import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Mail, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api } from '../services/api';
import { formatFriendlyFirebaseError } from '../services/firestoreErrors';
import type { KelasRecord, Role, SafeUser, SiswaRecord, UserInviteRecord } from '../types';
import { formatDateTimeJakarta, roleLabel } from '../utils/format';

export function UsersPage() {
  const [users, setUsers] = useState<SafeUser[]>([]);
  const [invites, setInvites] = useState<UserInviteRecord[]>([]);
  const [classes, setClasses] = useState<KelasRecord[]>([]);
  const [students, setStudents] = useState<SiswaRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Invite User Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [namaLengkap, setNamaLengkap] = useState('');
  const [role, setRole] = useState<Role>('PETUGAS');
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([]);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  // Edit Existing Active User Modal
  const [editTarget, setEditTarget] = useState<SafeUser | null>(null);
  const [editNama, setEditNama] = useState('');
  const [editRole, setEditRole] = useState<Role>('PETUGAS');
  const [editClassIds, setEditClassIds] = useState<string[]>([]);
  const [editStudentIds, setEditStudentIds] = useState<string[]>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, cRes, sRes] = await Promise.all([api.getUsers(), api.getClasses(), api.getStudents()]);
      setUsers(uRes.users);
      setInvites(uRes.invites || []);
      setClasses(cRes.classes);
      setStudents(sRes.students);
    } catch (err) {
      setError(formatFriendlyFirebaseError(err, 'Gagal memuat daftar pengguna.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const resetForm = () => {
    setEmail('');
    setNamaLengkap('');
    setRole('PETUGAS');
    setSelectedClassIds([]);
    setSelectedStudentIds([]);
  };

  const handleInviteUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSaving(true);
    try {
      await api.createUser({
        EMAIL: email.trim().toLowerCase(),
        NAMA_LENGKAP: namaLengkap.trim(),
        ROLE: role,
        assignedClassIds: role === 'GURU' ? selectedClassIds : [],
        linkedStudents:
          role === 'ORANG_TUA'
            ? selectedStudentIds.map((id) => ({ siswaId: id, hubungan: 'Orang Tua / Wali' }))
            : [],
      });
      setSuccess(
        `Akses untuk ${email.trim().toLowerCase()} (${roleLabel(role)}) berhasil disimpan. Pengguna dapat langsung masuk menggunakan akun Google tersebut.`
      );
      setModalOpen(false);
      resetForm();
      await loadData();
    } catch (err) {
      setError(formatFriendlyFirebaseError(err, 'Gagal menyimpan akses pengguna.'));
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = (u: SafeUser) => {
    setEditTarget(u);
    setEditNama(u.NAMA_LENGKAP);
    setEditRole(u.ROLE);
    setEditClassIds(u.assignedClassIds || []);
    setEditStudentIds(u.linkedStudentIds || []);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setError(null);
    setSuccess(null);
    setSaving(true);
    try {
      await api.updateUser(editTarget.USER_ID, {
        NAMA_LENGKAP: editNama.trim(),
        ROLE: editRole,
        assignedClassIds: editRole === 'GURU' ? editClassIds : [],
        linkedStudents:
          editRole === 'ORANG_TUA' ? editStudentIds.map((id) => ({ siswaId: id })) : [],
      });
      setSuccess(`Perubahan peran & akses untuk ${editTarget.EMAIL} berhasil disimpan.`);
      setEditTarget(null);
      await loadData();
    } catch (err) {
      setError(formatFriendlyFirebaseError(err, 'Gagal memperbarui akun pengguna.'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleUserStatus = async (u: SafeUser) => {
    setError(null);
    setSuccess(null);
    const next = u.STATUS === 'AKTIF' ? 'NONAKTIF' : 'AKTIF';
    try {
      await api.updateUser(u.USER_ID, { STATUS: next });
      setSuccess(`Status akun ${u.EMAIL || u.USERNAME} diubah menjadi ${next}.`);
      await loadData();
    } catch (err) {
      setError(formatFriendlyFirebaseError(err, 'Gagal mengubah status pengguna.'));
    }
  };

  const handleDeleteInvite = async (inv: UserInviteRecord) => {
    setError(null);
    setSuccess(null);
    try {
      await api.deleteUserInvite(inv.INVITE_ID);
      setSuccess(`Undangan untuk ${inv.EMAIL} telah dihapus.`);
      await loadData();
    } catch (err) {
      setError(formatFriendlyFirebaseError(err, 'Gagal menghapus undangan.'));
    }
  };

  const toggleSelection = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const classLabelMap = new Map(classes.map((k) => [k.KELAS_ID, k.NAMA_KELAS.replace('KELAS ', '')]));

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0B1F3A]">Manajemen Pengguna &amp; Akses Google</h2>
          <p className="text-sm text-slate-600 mt-1">
            Daftarkan alamat Email Google untuk Admin, Petugas Tabungan, Wali Kelas, atau Orang Tua. Wali Murid juga
            dapat langsung masuk memakai NIS &amp; Nama Lengkap Siswa di halaman login.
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
          Tambah Akses Pengguna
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

      {/* Active Users Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-display font-bold text-sm text-[#0B1F3A]">Pengguna Aktif ({users.length})</h3>
          <span className="text-xs text-slate-500">Login terverifikasi via Google</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Nama · Email Google</th>
                <th className="py-3 px-4">Peran (Role)</th>
                <th className="py-3 px-4">Cakupan Akses</th>
                <th className="py-3 px-4">Status</th>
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
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    Belum ada pengguna aktif.
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.USER_ID} className={u.STATUS === 'NONAKTIF' ? 'opacity-60' : 'hover:bg-slate-50/70'}>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{u.NAMA_LENGKAP}</div>
                      <div className="text-xs font-mono text-slate-500">{u.EMAIL || `@${u.USERNAME}`}</div>
                    </td>
                    <td className="py-3 px-4 font-medium text-[#0B1F3A]">{roleLabel(u.ROLE)}</td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {u.ROLE === 'ADMIN' && 'Akses penuh seluruh modul'}
                      {u.ROLE === 'PETUGAS' && 'Input transaksi & laporan operasional'}
                      {u.ROLE === 'GURU' &&
                        (u.assignedClassIds && u.assignedClassIds.length > 0
                          ? `Kelas: ${u.assignedClassIds.map((id) => classLabelMap.get(id) || id).join(', ')}`
                          : 'Belum ditugaskan ke kelas')}
                      {u.ROLE === 'ORANG_TUA' && `${u.linkedStudentIds?.length || 0} anak terhubung`}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span className={u.STATUS === 'AKTIF' ? 'font-semibold text-emerald-700' : 'font-semibold text-red-700'}>
                        {u.STATUS}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                      {formatDateTimeJakarta(u.TERAKHIR_LOGIN)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded whitespace-nowrap"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Ubah Akses
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleUserStatus(u)}
                          className="h-8 px-2.5 text-xs font-medium text-slate-600 hover:text-red-700 hover:bg-red-50 rounded whitespace-nowrap"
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

      {/* Pending Google Email Invitations */}
      {invites.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-[#1D4ED8]" />
              <h3 className="font-display font-bold text-sm text-[#0B1F3A]">
                Undangan Menunggu Login Pertama ({invites.length})
              </h3>
            </div>
            <span className="text-xs text-slate-500">Aktif otomatis saat login Google pertama kali</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Nama · Email Google</th>
                  <th className="py-3 px-4">Peran (Role)</th>
                  <th className="py-3 px-4">Cakupan Akses</th>
                  <th className="py-3 px-4">Didaftarkan</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invites.map((inv) => (
                  <tr key={inv.INVITE_ID} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{inv.NAMA_LENGKAP}</div>
                      <div className="text-xs font-mono text-slate-500">{inv.EMAIL}</div>
                    </td>
                    <td className="py-3 px-4 font-medium text-[#0B1F3A]">{roleLabel(inv.ROLE)}</td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      {inv.ROLE === 'ADMIN' && 'Akses penuh seluruh modul'}
                      {inv.ROLE === 'PETUGAS' && 'Input transaksi & laporan operasional'}
                      {inv.ROLE === 'GURU' &&
                        (inv.assignedClassIds && inv.assignedClassIds.length > 0
                          ? `Kelas: ${inv.assignedClassIds.map((id) => classLabelMap.get(id) || id).join(', ')}`
                          : 'Belum ditugaskan ke kelas')}
                      {inv.ROLE === 'ORANG_TUA' && `${inv.linkedStudentIds?.length || 0} anak terhubung`}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                      {formatDateTimeJakarta(inv.CREATED_AT)}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handleDeleteInvite(inv)}
                        className="h-8 px-2.5 inline-flex items-center gap-1 text-xs font-medium text-red-700 hover:bg-red-50 rounded whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Invite User Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleInviteUser}
            className="w-full max-w-xl max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
              <h3 className="font-display font-bold text-base text-[#0B1F3A]">Daftarkan Email Google Pengguna</h3>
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
                  <label className="block text-sm font-medium text-slate-700 mb-1">Nama Lengkap *</label>
                  <input
                    type="text"
                    required
                    value={namaLengkap}
                    onChange={(e) => setNamaLengkap(e.target.value)}
                    placeholder="Contoh: Ibu Aisyah, S.Pd"
                    className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Alamat Email Google *</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama.guru@gmail.com"
                  className="w-full h-10 px-3 text-sm font-mono border border-slate-300 rounded-lg"
                />
                <p className="text-xs text-slate-500 mt-1">
                  Pastikan alamat Gmail/Google sama persis dengan akun yang dipakai pengguna untuk login.
                </p>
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
                  <label className="block text-sm font-medium text-slate-700">
                    Hubungkan dengan Anak ({selectedStudentIds.length} dipilih)
                  </label>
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
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 px-6 py-4 bg-slate-50 border-t border-slate-200 shrink-0">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-10 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg whitespace-nowrap"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-10 px-5 text-sm font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-60 rounded-lg whitespace-nowrap"
              >
                {saving ? 'Menyimpan...' : 'Simpan Akses'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Active User Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-xl max-h-[90vh] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 shrink-0">
              <h3 className="font-display font-bold text-base text-[#0B1F3A]">
                Ubah Akses: {editTarget.EMAIL || editTarget.USERNAME}
              </h3>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Peran (Role)</label>
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value as Role)}
                    className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                  >
                    <option value="PETUGAS">Petugas Tabungan</option>
                    <option value="GURU">Guru / Wali Kelas</option>
                    <option value="ORANG_TUA">Orang Tua / Wali</option>
                    <option value="ADMIN">Administrator</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">Nama Lengkap</label>
                  <input
                    type="text"
                    required
                    value={editNama}
                    onChange={(e) => setEditNama(e.target.value)}
                    className="w-full h-10 px-3 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {editRole === 'GURU' && (
                <div className="space-y-2 pt-2 border-t border-slate-200">
                  <label className="block text-sm font-medium text-slate-700">Kelas Binaan (Wali Kelas)</label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {classes.map((k) => {
                      const active = editClassIds.includes(k.KELAS_ID);
                      return (
                        <button
                          key={k.KELAS_ID}
                          type="button"
                          onClick={() => toggleSelection(editClassIds, k.KELAS_ID, setEditClassIds)}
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

              {editRole === 'ORANG_TUA' && (
                <div className="space-y-2 pt-2 border-t border-slate-200">
                  <label className="block text-sm font-medium text-slate-700">
                    Anak Terhubung ({editStudentIds.length} dipilih)
                  </label>
                  <div className="max-h-44 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                    {students.map((s) => (
                      <label
                        key={s.SISWA_ID}
                        className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={editStudentIds.includes(s.SISWA_ID)}
                            onChange={() => toggleSelection(editStudentIds, s.SISWA_ID, setEditStudentIds)}
                          />
                          <span className="font-medium text-slate-900">{s.NAMA_SISWA}</span>
                        </span>
                        <span className="text-slate-500">{s.NAMA_KELAS}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 px-6 py-4 bg-slate-50 border-t border-slate-200 shrink-0">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="h-10 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg whitespace-nowrap"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-10 px-5 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#132C52] disabled:opacity-60 rounded-lg whitespace-nowrap"
              >
                {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
