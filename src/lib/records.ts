import type * as XLSX from 'xlsx';
import type { CrusherNumber, CrushingRecord } from '../types';
import { compactDate, todayISO } from './format';
import { normalizeName } from './nameNormalization';
import { translate, type Language } from './i18n';

const STORAGE_KEY = 'lapista:crushing-records:v1';
const GOOGLE_SYNC_META_KEY = 'lapista:google-sync-meta:v1';
const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
const MAX_IMPORT_ROWS = 20_000;

interface GoogleSyncMeta {
  lastSyncedAt: string | null;
  versions: Record<string, string>;
}

export class RecordsImportError extends Error {
  constructor(readonly code: 'file_too_large' | 'empty_file' | 'invalid_file') {
    super(code);
    this.name = 'RecordsImportError';
  }
}

function asText(value: unknown): string {
  if (typeof value === 'string') return value;
  return typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
}

function validIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function normalizeRecord(candidate: unknown): CrushingRecord | null {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return null;
  const source = candidate as Record<string, unknown>;
  const id = asText(source.id).trim();
  const crushingDate = asText(source.crushingDate).trim();
  const rawCrusher = Number(source.crusherNumber);
  const crusherNumber = [1, 2, 3].includes(rawCrusher) ? rawCrusher as CrusherNumber : null;
  const customerName = asText(source.customerName).trim();
  const masterName = asText(source.masterName).trim();
  const type = asText(source.type).trim();
  const quantity = Number(source.quantity);
  if (!id || !validIsoDate(crushingDate) || !customerName || !type || !Number.isFinite(quantity) || quantity <= 0) return null;

  const weights = Array.isArray(source.weights)
    ? source.weights.slice(0, 35).map((item) => {
      const value = Number(item);
      return Number.isFinite(value) && value >= 0 ? value : 0;
    })
    : [];
  const totalPulpWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const requestedWaste = Number(source.wasteWeight);
  const wasteWeight = Number.isFinite(requestedWaste) && requestedWaste >= 0
    ? Math.min(requestedWaste, totalPulpWeight)
    : 0;
  const rawNotes = Array.isArray(source.notes) ? source.notes : [];
  const notes: [string, string, string] = [asText(rawNotes[0]), asText(rawNotes[1]), asText(rawNotes[2])];
  const createdAt = asText(source.createdAt) || `${crushingDate}T00:00:00.000Z`;
  const deletedAt = asText(source.deletedAt).trim();
  const receiptNumber = asText(source.receiptNumber).trim();

  return {
    id,
    crushingDate,
    crusherNumber,
    customerName,
    quantity,
    type,
    masterName,
    weights,
    totalPulpWeight,
    wasteWeight,
    netUsableWeight: totalPulpWeight,
    deliveryDate: asText(source.deliveryDate),
    deliveryTime: asText(source.deliveryTime),
    receivedBy: asText(source.receivedBy),
    notes,
    createdAt,
    updatedAt: asText(source.updatedAt) || createdAt,
    ...(receiptNumber ? { receiptNumber } : {}),
    ...(deletedAt ? { deletedAt } : {}),
  };
}

export function loadRecords(): CrushingRecord[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    const parsed: unknown = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeRecord).filter((record): record is CrushingRecord => record !== null);
  } catch {
    return [];
  }
}

export function saveRecords(records: CrushingRecord[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
}

function recordVersion(record: CrushingRecord): string {
  return `${record.updatedAt || record.createdAt}|${record.deletedAt ?? ''}|${record.receiptNumber ?? ''}`;
}

function readGoogleSyncMeta(): GoogleSyncMeta {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(GOOGLE_SYNC_META_KEY) ?? 'null');
    if (!parsed || typeof parsed !== 'object') return { lastSyncedAt: null, versions: {} };
    const candidate = parsed as Partial<GoogleSyncMeta>;
    const versions = candidate.versions && typeof candidate.versions === 'object' && !Array.isArray(candidate.versions)
      ? Object.fromEntries(Object.entries(candidate.versions).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
      : {};
    return { lastSyncedAt: typeof candidate.lastSyncedAt === 'string' ? candidate.lastSyncedAt : null, versions };
  } catch {
    return { lastSyncedAt: null, versions: {} };
  }
}

export function getLastGoogleSyncAt(): string | null {
  return readGoogleSyncMeta().lastSyncedAt;
}

export function getUnsavedRecordCount(records: CrushingRecord[]): number {
  const versions = readGoogleSyncMeta().versions;
  return records.filter((record) => versions[record.id] !== recordVersion(record)).length;
}

export function saveGoogleSyncSnapshot(records: CrushingRecord[], syncedAt = new Date().toISOString()): void {
  const versions = Object.fromEntries(records.map((record) => [record.id, recordVersion(record)]));
  try {
    localStorage.setItem(GOOGLE_SYNC_META_KEY, JSON.stringify({ lastSyncedAt: syncedAt, versions } satisfies GoogleSyncMeta));
  } catch {
    // The user can still sync; the next page load will conservatively show records as unsaved.
  }
}

export function isDeliveryComplete(record: Pick<CrushingRecord, 'deliveryDate' | 'receivedBy'>): boolean {
  return Boolean(record.deliveryDate.trim() && record.receivedBy.trim());
}

function safeSpreadsheetText(value: string): string {
  return /^[\s]*[=+\-@]/.test(value) ? `'${value}` : value;
}

function exportRows(records: CrushingRecord[], language: Language): Record<string, string | number>[] {
  return records.map((record) => {
    const row: Record<string, string | number> = {
      [translate(language, 'exportId')]: record.id,
      [translate(language, 'exportReceiptNumber')]: record.receiptNumber ?? '',
      [translate(language, 'exportCrushingDate')]: record.crushingDate,
      [translate(language, 'exportCrusher')]: record.crusherNumber ? translate(language, `crusher${record.crusherNumber}` as 'crusher1' | 'crusher2' | 'crusher3') : translate(language, 'unassignedCrusher'),
      [translate(language, 'exportCustomer')]: record.customerName,
      [translate(language, 'exportQuantity')]: record.quantity,
      [translate(language, 'exportType')]: record.type,
      [translate(language, 'exportMasterName')]: record.masterName,
    };
    for (let index = 0; index < 35; index += 1) {
      row[`${translate(language, 'pulpWeight', { number: index + 1 })} (${translate(language, 'kg')})`] = record.weights[index] ?? '';
    }
    row[translate(language, 'exportTotal')] = record.totalPulpWeight;
    row[translate(language, 'exportWaste')] = record.wasteWeight;
    row[translate(language, 'exportNet')] = record.netUsableWeight;
    row[translate(language, 'exportDeliveryDate')] = record.deliveryDate;
    row[translate(language, 'exportDeliveryTime')] = record.deliveryTime;
    row[translate(language, 'exportReceivedBy')] = record.receivedBy;
    row[translate(language, 'exportDeliveryStatus')] = isDeliveryComplete(record) ? translate(language, 'deliveryCompleteStatus') : translate(language, 'deliveryPendingStatus');
    row[translate(language, 'exportNote', { number: 1 })] = record.notes[0];
    row[translate(language, 'exportNote', { number: 2 })] = record.notes[1];
    row[translate(language, 'exportNote', { number: 3 })] = record.notes[2];
    return Object.fromEntries(Object.entries(row).map(([header, value]) => [
      header,
      typeof value === 'string' ? safeSpreadsheetText(value) : value,
    ])) as Record<string, string | number>;
  });
}

function filenameFor(extension: string): string {
  return `lapista-crushing-report-${compactDate(todayISO())}.${extension}`;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportCsv(records: CrushingRecord[], language: Language = 'ar'): void {
  const rows = exportRows(records, language);
  const headers = rows.length ? Object.keys(rows[0]) : Object.keys(exportRows([emptyRecord()], language)[0]);
  const csv = [headers, ...rows.map((row) => headers.map((header) => row[header] ?? ''))]
    .map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(','))
    .join('\r\n');
  downloadBlob(new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8;' }), filenameFor('csv'));
}

export async function exportExcel(records: CrushingRecord[], language: Language = 'ar'): Promise<void> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.utils.book_new();
  const rows = exportRows(records, language);
  const templateHeaders = Object.keys(exportRows([emptyRecord()], language)[0]);
  const worksheet = XLSX.utils.json_to_sheet(rows, { header: templateHeaders });
  worksheet['!cols'] = templateHeaders.map((header) => ({ wch: Math.max(14, Math.min(28, header.length + 4)) }));
  XLSX.utils.book_append_sheet(workbook, worksheet, translate(language, 'excelSheet'));
  XLSX.writeFile(workbook, filenameFor('xlsx'));
}

function headerAliases(key: Parameters<typeof translate>[1], params?: Parameters<typeof translate>[2]): string[] {
  return (['ar', 'tr'] as const).map((language) => normalizeName(translate(language, key, params)));
}

function pickValue(row: Record<string, unknown>, aliases: string[]): unknown {
  const cells = new Map(Object.entries(row).map(([key, value]) => [normalizeName(key), value]));
  for (const alias of aliases) {
    if (cells.has(alias)) return cells.get(alias);
  }
  return undefined;
}

function parseNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value !== 'string') return 0;
  const normalized = value.trim().replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
  const parsed = Number(normalized) || Number(normalized.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
}

function dateToIso(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000).toISOString().slice(0, 10);
    return validIsoDate(date) ? date : '';
  }
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    const date = `${String(value.getUTCFullYear()).padStart(4, '0')}-${String(value.getUTCMonth() + 1).padStart(2, '0')}-${String(value.getUTCDate()).padStart(2, '0')}`;
    return validIsoDate(date) ? date : '';
  }
  if (typeof value !== 'string') return '';
  const text = value.trim();
  if (validIsoDate(text)) return text;
  if (/^\d{1,5}(?:\.\d+)?$/.test(text)) return dateToIso(Number(text));
  const yearFirst = /^(\d{4})[./](\d{1,2})[./](\d{1,2})$/.exec(text);
  const dayFirst = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(text);
  const match = yearFirst
    ? [yearFirst[1], yearFirst[2], yearFirst[3]]
    : dayFirst ? [dayFirst[3], dayFirst[2], dayFirst[1]] : null;
  if (!match) return '';
  const date = `${match[0].padStart(4, '0')}-${match[1].padStart(2, '0')}-${match[2].padStart(2, '0')}`;
  return validIsoDate(date) ? date : '';
}

function generatedId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `lapista-import-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function importedRecord(row: Record<string, unknown>): CrushingRecord | null {
  const get = (key: Parameters<typeof translate>[1], params?: Parameters<typeof translate>[2]) => pickValue(row, headerAliases(key, params));
  const customerName = asText(get('exportCustomer')).trim();
  const type = asText(get('exportType')).trim();
  const crushingDate = dateToIso(get('exportCrushingDate'));
  const quantity = parseNumber(get('exportQuantity'));
  if (!crushingDate || !customerName || !type || quantity <= 0) return null;

  const rawCrusher = asText(get('exportCrusher')).replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)));
  const crusherMatch = /[1-3]/.exec(rawCrusher);
  const crusherNumber = crusherMatch ? Number(crusherMatch[0]) as CrusherNumber : null;
  const weights = Array.from({ length: 35 }, (_, index) => Math.max(0, parseNumber(pickValue(
    row,
    (['ar', 'tr'] as const).map((language) => normalizeName(`${translate(language, 'pulpWeight', { number: index + 1 })} (${translate(language, 'kg')})`)),
  ))));
  while (weights.length && weights[weights.length - 1] === 0) weights.pop();
  const totalPulpWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const wasteWeight = Math.min(totalPulpWeight, Math.max(0, parseNumber(get('exportWaste'))));
  const id = asText(get('exportId')).trim() || generatedId();
  const now = new Date().toISOString();
  const receiptNumber = asText(get('exportReceiptNumber')).trim();
  const note = (number: 1 | 2 | 3) => asText(get('exportNote', { number })).replace(/^'(?=[=+\-@])/, '');
  const clean = (value: unknown) => asText(value).replace(/^'(?=[=+\-@])/, '').trim();

  return {
    id,
    crushingDate,
    crusherNumber,
    customerName: customerName.replace(/^'(?=[=+\-@])/, '').trim(),
    quantity,
    type: type.replace(/^'(?=[=+\-@])/, '').trim(),
    masterName: clean(get('exportMasterName')),
    weights,
    totalPulpWeight,
    wasteWeight,
    netUsableWeight: totalPulpWeight,
    deliveryDate: dateToIso(get('exportDeliveryDate')),
    deliveryTime: clean(get('exportDeliveryTime')),
    receivedBy: clean(get('exportReceivedBy')),
    notes: [note(1), note(2), note(3)],
    createdAt: now,
    updatedAt: now,
    ...(receiptNumber ? { receiptNumber } : {}),
  };
}

export interface ImportRecordsResult {
  records: CrushingRecord[];
  addedCount: number;
  duplicateCount: number;
  invalidCount: number;
}

export async function importRecordsFromFile(file: File, existingRecords: CrushingRecord[]): Promise<ImportRecordsResult> {
  if (file.size > MAX_IMPORT_BYTES) throw new RecordsImportError('file_too_large');
  if (file.size === 0) throw new RecordsImportError('empty_file');
  let XLSXRuntime: typeof import('xlsx');
  let workbook: XLSX.WorkBook;
  try {
    XLSXRuntime = await import('xlsx');
    const isCsv = file.name.toLowerCase().endsWith('.csv') || file.type.toLowerCase().includes('csv');
    workbook = isCsv
      ? XLSXRuntime.read(await file.text(), { type: 'string', cellDates: false })
      : XLSXRuntime.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
  } catch {
    throw new RecordsImportError('invalid_file');
  }
  const firstSheetName = workbook.SheetNames[0];
  const sheet = firstSheetName ? workbook.Sheets[firstSheetName] : undefined;
  if (!sheet) throw new RecordsImportError('empty_file');
  const rows = XLSXRuntime.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: true });
  if (rows.length > MAX_IMPORT_ROWS) throw new RecordsImportError('file_too_large');

  const knownIds = new Set(existingRecords.map((record) => record.id));
  const additions: CrushingRecord[] = [];
  let duplicateCount = 0;
  let invalidCount = 0;
  for (const row of rows) {
    if (Object.values(row).every((value) => value === '' || value === null || value === undefined)) continue;
    const record = importedRecord(row);
    if (!record) {
      invalidCount += 1;
      continue;
    }
    if (knownIds.has(record.id)) {
      duplicateCount += 1;
      continue;
    }
    knownIds.add(record.id);
    additions.push(record);
  }
  return { records: additions, addedCount: additions.length, duplicateCount, invalidCount };
}

export function exportRecoveryBackup(records: CrushingRecord[]): void {
  const backup = JSON.stringify({ application: 'Lapista', exportedAt: new Date().toISOString(), records }, null, 2);
  downloadBlob(new Blob([backup], { type: 'application/json;charset=utf-8' }), `lapista-backup-${compactDate(todayISO())}.json`);
}

function emptyRecord(): CrushingRecord {
  return {
    id: '', crushingDate: '', crusherNumber: null, customerName: '', quantity: 0, type: '', masterName: '', weights: [],
    totalPulpWeight: 0, wasteWeight: 0, netUsableWeight: 0, deliveryDate: '',
    deliveryTime: '', receivedBy: '', notes: ['', '', ''], createdAt: '',
  };
}
