export const SITAB_GAS_SCRIPT_TEMPLATE = `/**
 * ============================================================================
 * SITAB - Google Apps Script Sinkronisasi & Arsip Google Spreadsheet + Drive
 * MI Muslimat NU | Zona Waktu: Asia/Jakarta | Mata Uang: IDR
 * ============================================================================
 * Cara Pemasangan:
 * 1. Buka Google Spreadsheet baru -> Extensions -> Apps Script.
 * 2. Hapus kode lama, tempel seluruh kode ini, lalu klik Save.
 * 3. Jalankan fungsi setupDatabase() sekali (beri izin akses Spreadsheet & Drive).
 * 4. Klik Deploy -> New deployment -> Web app:
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 5. Salin Web App URL (/exec) lalu tempel di SITAB -> Pengaturan & Backup.
 */

var SYNC_TOKEN_PROPERTY = 'SITAB_SYNC_TOKEN';
var BACKUP_FOLDER_NAME = 'SITAB_BACKUP_MI_MUSLIMAT_NU';

var SHEET_HEADERS = {
  USERS: ['USER_ID', 'USERNAME', 'NAMA_LENGKAP', 'ROLE', 'STATUS', 'EMAIL', 'TERAKHIR_LOGIN', 'CREATED_AT', 'UPDATED_AT'],
  SISWA: ['SISWA_ID', 'NIS', 'NISN', 'NAMA_SISWA', 'KELAS_ID', 'NAMA_AYAH', 'NAMA_IBU', 'NO_HP_ORANG_TUA', 'STATUS', 'CREATED_AT', 'UPDATED_AT'],
  KELAS: ['KELAS_ID', 'NAMA_KELAS', 'TINGKAT', 'WALI_KELAS_ID', 'STATUS'],
  ORANG_TUA: ['ORANG_TUA_ID', 'USER_ID', 'NAMA_ORANG_TUA', 'EMAIL', 'STATUS', 'CREATED_AT'],
  RELASI_ORANG_TUA: ['RELASI_ID', 'ORANG_TUA_ID', 'SISWA_ID', 'HUBUNGAN', 'STATUS'],
  TRANSAKSI: [
    'TRANSAKSI_ID', 'TIMESTAMP', 'TANGGAL_TRANSAKSI', 'SISWA_ID', 'KELAS_ID',
    'JENIS_TRANSAKSI', 'TABUNGAN_WAJIB', 'TABUNGAN_REGULER', 'POTONGAN',
    'JUMLAH_PENARIKAN', 'TOTAL_KREDIT', 'TOTAL_DEBIT', 'SALDO_DAMPAK',
    'KETERANGAN', 'PENGIMPUT_ID', 'SESI', 'STATUS', 'REFERENSI_ID',
    'CREATED_AT', 'UPDATED_AT'
  ],
  PENGAJUAN_PENARIKAN: [
    'PENGAJUAN_ID', 'TANGGAL_PENGAJUAN', 'SISWA_ID', 'ORANG_TUA_ID',
    'JUMLAH_PENARIKAN', 'ALASAN', 'STATUS', 'CATATAN_ADMIN',
    'DIPROSES_OLEH', 'TANGGAL_KEPUTUSAN', 'TRANSAKSI_ID'
  ],
  PENGATURAN: ['SETTING_KEY', 'SETTING_VALUE', 'KETERANGAN'],
  AUDIT_LOG: ['LOG_ID', 'TIMESTAMP', 'USER_ID', 'USERNAME', 'AKTIVITAS', 'MODUL', 'REFERENSI', 'KETERANGAN']
};

function setupDatabase() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var names = Object.keys(SHEET_HEADERS);
  for (var i = 0; i < names.length; i++) {
    var name = names[i];
    var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
    var headers = SHEET_HEADERS[name];
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length)
      .setFontWeight('bold')
      .setBackground('#0B1F3A')
      .setFontColor('#FFFFFF');
    sheet.setFrozenRows(1);
  }
  getOrCreateBackupFolder_();
  return 'Database SITAB siap (9 sheet + folder Google Drive).';
}

function setSyncToken(token) {
  PropertiesService.getScriptProperties().setProperty(SYNC_TOKEN_PROPERTY, String(token || '').trim());
}

function getOrCreateBackupFolder_() {
  var it = DriveApp.getFoldersByName(BACKUP_FOLDER_NAME);
  if (it.hasNext()) return it.next();
  return DriveApp.createFolder(BACKUP_FOLDER_NAME);
}

function writeSheetRows_(ss, sheetName, rows) {
  var headers = SHEET_HEADERS[sheetName];
  var sheet = ss.getSheetByName(sheetName) || ss.insertSheet(sheetName);
  sheet.clearContents();
  var output = [headers];
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i] || {};
    var line = [];
    for (var j = 0; j < headers.length; j++) {
      var val = row[headers[j]];
      line.push(val === undefined || val === null ? '' : val);
    }
    output.push(line);
  }
  sheet.getRange(1, 1, output.length, headers.length).setValues(output);
  sheet.getRange(1, 1, 1, headers.length)
    .setFontWeight('bold')
    .setBackground('#0B1F3A')
    .setFontColor('#FFFFFF');
  sheet.setFrozenRows(1);
}

function jsonOutput_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return jsonOutput_({
    ok: true,
    app: 'SITAB-GAS-SYNC',
    timezone: 'Asia/Jakarta',
    sheets: Object.keys(SHEET_HEADERS).length
  });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) {
    return jsonOutput_({ ok: false, error: 'Server sibuk, coba beberapa saat lagi.' });
  }
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var expectedToken = PropertiesService.getScriptProperties().getProperty(SYNC_TOKEN_PROPERTY) || '';
    if (expectedToken && String(body.syncToken || '') !== expectedToken) {
      return jsonOutput_({ ok: false, error: 'Token sinkronisasi tidak valid.' });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var snapshot = body.snapshot || {};
    var sheetNames = Object.keys(SHEET_HEADERS);
    for (var i = 0; i < sheetNames.length; i++) {
      var name = sheetNames[i];
      writeSheetRows_(ss, name, Array.isArray(snapshot[name]) ? snapshot[name] : []);
    }

    var driveFileUrl = '';
    if (body.saveDriveBackup !== false) {
      var folder = getOrCreateBackupFolder_();
      var stamp = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMdd-HHmmss');
      var file = folder.createFile(
        'SITAB-BACKUP-' + stamp + '.json',
        JSON.stringify(snapshot, null, 2),
        MimeType.PLAIN_TEXT
      );
      driveFileUrl = file.getUrl();
    }

    return jsonOutput_({
      ok: true,
      syncedAt: new Date().toISOString(),
      spreadsheetUrl: ss.getUrl(),
      driveFileUrl: driveFileUrl,
      counts: {
        siswa: (snapshot.SISWA || []).length,
        transaksi: (snapshot.TRANSAKSI || []).length,
        penarikan: (snapshot.PENGAJUAN_PENARIKAN || []).length
      }
    });
  } catch (err) {
    return jsonOutput_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}
`;

export interface GasSyncPayload {
  syncToken?: string;
  saveDriveBackup?: boolean;
  snapshot: {
    USERS: Array<Record<string, unknown>>;
    SISWA: Array<Record<string, unknown>>;
    KELAS: Array<Record<string, unknown>>;
    ORANG_TUA: Array<Record<string, unknown>>;
    RELASI_ORANG_TUA: Array<Record<string, unknown>>;
    TRANSAKSI: Array<Record<string, unknown>>;
    PENGAJUAN_PENARIKAN: Array<Record<string, unknown>>;
    PENGATURAN: Array<{ SETTING_KEY: string; SETTING_VALUE: string; KETERANGAN: string }>;
    AUDIT_LOG: Array<Record<string, unknown>>;
  };
}

export interface GasSyncResult {
  ok: boolean;
  syncedAt?: string;
  spreadsheetUrl?: string;
  driveFileUrl?: string;
  counts?: {
    siswa: number;
    transaksi: number;
    penarikan: number;
  };
  error?: string;
}

export async function postSnapshotToGoogleAppsScript(
  gasWebAppUrl: string,
  payload: GasSyncPayload
): Promise<GasSyncResult> {
  const trimmed = gasWebAppUrl.trim();
  if (!trimmed || !/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/i.test(trimmed)) {
    throw new Error(
      'URL Google Apps Script tidak valid. Gunakan URL Web App berakhiran /exec dari Google Apps Script.'
    );
  }

  // Google Apps Script Web Apps accept text/plain POST without triggering a failing OPTIONS CORS preflight
  const response = await fetch(trimmed, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
    redirect: 'follow',
  });

  const text = await response.text();
  let parsed: GasSyncResult | null = null;
  try {
    parsed = JSON.parse(text) as GasSyncResult;
  } catch {
    parsed = null;
  }

  if (!response.ok || !parsed?.ok) {
    throw new Error(
      parsed?.error ||
        `Gagal menyinkronkan ke Google Spreadsheet (HTTP ${response.status}). Pastikan Web App di-deploy dengan akses "Anyone".`
    );
  }

  return parsed;
}
