import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import { api } from '../services/api';
import type { AuditLogRecord } from '../types';
import { formatDateTimeJakarta } from '../utils/format';

export function AuditLogPage() {
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [modul, setModul] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getAuditLogs({
        modul: modul || undefined,
        search: search || undefined,
      });
      setLogs(res.logs);
    } finally {
      setLoading(false);
    }
  }, [modul, search]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#0B1F3A]">Audit Log Aktivitas Sistem</h2>
          <p className="text-sm text-slate-600 mt-1">
            Catatan permanen seluruh aktivitas autentikasi, pencatatan transaksi, keputusan penarikan, migrasi, dan
            perubahan pengaturan.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadLogs()}
          className="h-10 inline-flex items-center gap-2 px-4 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap self-start sm:self-auto"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Segarkan Log
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari username, aktivitas, referensi..."
                className="h-10 pl-9 pr-3 text-sm border border-slate-300 rounded-lg w-64"
              />
            </div>
            <select
              value={modul}
              onChange={(e) => setModul(e.target.value)}
              className="h-10 px-3 text-sm border border-slate-300 rounded-lg"
            >
              <option value="">Semua Modul</option>
              <option value="AUTH">AUTH</option>
              <option value="TRANSAKSI">TRANSAKSI</option>
              <option value="PENARIKAN">PENARIKAN</option>
              <option value="SISWA">SISWA</option>
              <option value="KELAS">KELAS</option>
              <option value="PENGGUNA">PENGGUNA</option>
              <option value="MIGRASI">MIGRASI</option>
              <option value="PENGATURAN">PENGATURAN</option>
              <option value="BACKUP">BACKUP</option>
            </select>
          </div>
          <div className="text-xs font-mono text-slate-500">{logs.length} log ditampilkan</div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Waktu (WIB)</th>
                <th className="py-3 px-4">Pengguna</th>
                <th className="py-3 px-4">Modul · Aktivitas</th>
                <th className="py-3 px-4">Referensi</th>
                <th className="py-3 px-4">Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-500">
                    Memuat catatan audit...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-500">
                    Belum ada catatan audit pada filter ini.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.LOG_ID} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {formatDateTimeJakarta(log.TIMESTAMP)}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-slate-900">
                      @{log.USERNAME}
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <span className="font-semibold text-[#0B1F3A]">{log.MODUL}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span className="font-mono text-slate-700">{log.AKTIVITAS}</span>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                      {log.REFERENSI}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">{log.KETERANGAN}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
