import readXlsxFile, { readSheet } from 'read-excel-file/browser';
import writeXlsxFile, { type Row } from 'write-excel-file/browser';

export async function getExcelSheetNames(file: File): Promise<string[]> {
  const sheets = await readXlsxFile(file);
  return sheets.map((s) => s.sheet);
}

export async function readExcelSheetMatrix(file: File, sheetName?: string): Promise<unknown[][]> {
  const rows = sheetName ? await readSheet(file, sheetName) : await readSheet(file);
  return rows as unknown[][];
}

export async function exportObjectsToExcel(
  rows: Array<Record<string, string | number>>,
  fileName: string,
  sheetName = 'DATA'
): Promise<void> {
  if (rows.length === 0) {
    const emptyData: Row[] = [[{ value: 'Tidak ada data untuk diekspor', type: String }]];
    await writeXlsxFile(emptyData, { sheet: sheetName }).toFile(fileName);
    return;
  }

  const headers = Object.keys(rows[0]);
  const headerRow: Row = headers.map((h) => ({
    value: h,
    fontWeight: 'bold' as const,
  }));

  const dataRows: Row[] = rows.map((row) =>
    headers.map((key) => {
      const val = row[key];
      if (typeof val === 'number' && Number.isFinite(val)) {
        return { value: val, type: Number };
      }
      return { value: String(val ?? ''), type: String };
    })
  );

  await writeXlsxFile([headerRow, ...dataRows], { sheet: sheetName }).toFile(fileName);
}
