import type { CrusherNumber, CrushingRecord } from '../types';

export const LAPISTA_SPREADSHEET_ID = '11HDx3DVh7G9e4__rAssmYt4Rv6UygchtVOIYkVK5VE8';
export const LAPISTA_SPREADSHEET_URL = `https://docs.google.com/spreadsheets/d/${LAPISTA_SPREADSHEET_ID}/edit`;
export const GOOGLE_CLIENT_ID_KEY = 'lapista:google-client-id:v1';
const GOOGLE_DELETED_IDS_KEY = 'lapista:google-deleted-records:v1';
const GOOGLE_RESTORED_IDS_KEY = 'lapista:google-restored-records:v1';
const SHEET_NAME = 'Lapista';
const SHEET_ID = 708041687;
const DATA_RANGE = `${SHEET_NAME}!A2:BC`;
const TOTAL_COLUMNS = 55;
const API_ROOT = 'https://sheets.googleapis.com/v4/spreadsheets';
const ACCESS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
}

interface GoogleTokenClient {
  requestAccessToken(options?: { prompt?: string }): void;
}

interface GoogleIdentityApi {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback: (response: GoogleTokenResponse) => void;
    error_callback?: (error: { type?: string }) => void;
  }): GoogleTokenClient;
}

declare global {
  interface Window {
    google?: { accounts?: { oauth2?: GoogleIdentityApi } };
  }
}

export type GoogleSyncErrorCode = 'client_id_required' | 'invalid_client_id' | 'auth_failed' | 'token_expired' | 'api_error' | 'network_error';

export class GoogleSheetsError extends Error {
  readonly code: GoogleSyncErrorCode;

  constructor(code: GoogleSyncErrorCode) {
    super(code);
    this.name = 'GoogleSheetsError';
    this.code = code;
  }
}

interface ActiveToken {
  value: string;
  expiresAt: number;
}

interface RemoteRecord {
  id: string;
  record: CrushingRecord | null;
  sheetRow: number;
  deletedAt: string;
}

let activeToken: ActiveToken | null = null;
let gisLoadPromise: Promise<void> | null = null;

export function loadGoogleClientId(): string {
  try {
    return localStorage.getItem(GOOGLE_CLIENT_ID_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveGoogleClientId(clientId: string): void {
  try {
    localStorage.setItem(GOOGLE_CLIENT_ID_KEY, clientId.trim());
  } catch {
    // A client ID is public configuration; it can still be used for this session.
  }
}

export function clearGoogleAccessToken(): void {
  activeToken = null;
}

export function hasValidGoogleAccessToken(): boolean {
  return Boolean(activeToken && activeToken.expiresAt > Date.now() + 30_000);
}

export function getGoogleDeletedIds(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(GOOGLE_DELETED_IDS_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function addGoogleDeletedId(id: string): void {
  const ids = new Set(getGoogleDeletedIds());
  ids.add(id);
  try {
    localStorage.setItem(GOOGLE_DELETED_IDS_KEY, JSON.stringify([...ids]));
  } catch {
    // The local record is still removed; a later online sync can reconcile it.
  }
}

function clearGoogleDeletedIds(idsToClear: string[]): void {
  const toClear = new Set(idsToClear);
  const remaining = getGoogleDeletedIds().filter((id) => !toClear.has(id));
  try {
    localStorage.setItem(GOOGLE_DELETED_IDS_KEY, JSON.stringify(remaining));
  } catch {
    // Keep going; the spreadsheet already reflects the successful sync.
  }
}

export function getGoogleRestoredIds(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(GOOGLE_RESTORED_IDS_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function addGoogleRestoredId(id: string): void {
  const ids = new Set(getGoogleRestoredIds());
  ids.add(id);
  try {
    localStorage.setItem(GOOGLE_RESTORED_IDS_KEY, JSON.stringify([...ids]));
  } catch {
    // The local record remains restored; a later manual sync can reconcile it.
  }
}

function clearGoogleRestoredIds(idsToClear: string[]): void {
  const toClear = new Set(idsToClear);
  const remaining = getGoogleRestoredIds().filter((id) => !toClear.has(id));
  try {
    localStorage.setItem(GOOGLE_RESTORED_IDS_KEY, JSON.stringify(remaining));
  } catch {
    // Keep going; the spreadsheet already reflects the successful sync.
  }
}

function loadGoogleIdentity(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.accounts?.oauth2) resolve();
      else {
        gisLoadPromise = null;
        reject(new GoogleSheetsError('auth_failed'));
      }
    };
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new GoogleSheetsError('network_error'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export async function requestGoogleAccessToken(clientId: string): Promise<void> {
  const trimmed = clientId.trim();
  if (!trimmed) throw new GoogleSheetsError('client_id_required');
  if (!trimmed.endsWith('.apps.googleusercontent.com')) throw new GoogleSheetsError('invalid_client_id');

  await loadGoogleIdentity();
  const oauth = window.google?.accounts?.oauth2;
  if (!oauth) throw new GoogleSheetsError('auth_failed');

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const finishReject = (code: GoogleSyncErrorCode) => {
      if (settled) return;
      settled = true;
      reject(new GoogleSheetsError(code));
    };

    try {
      const tokenClient = oauth.initTokenClient({
        client_id: trimmed,
        scope: ACCESS_SCOPE,
        callback: (response) => {
          if (response.error || !response.access_token) {
            activeToken = null;
            finishReject('auth_failed');
            return;
          }
          const lifetime = Math.max(60, Number(response.expires_in) || 3600);
          activeToken = { value: response.access_token, expiresAt: Date.now() + lifetime * 1000 };
          settled = true;
          resolve();
        },
        error_callback: () => finishReject('auth_failed'),
      });
      tokenClient.requestAccessToken({ prompt: 'select_account' });
    } catch {
      finishReject('auth_failed');
    }
  });
}

function requireAccessToken(): string {
  if (!activeToken || activeToken.expiresAt <= Date.now() + 30_000) {
    activeToken = null;
    throw new GoogleSheetsError('token_expired');
  }
  return activeToken.value;
}

async function callSheetsApi(path: string, init: RequestInit = {}): Promise<unknown> {
  const token = requireAccessToken();
  let response: Response;
  try {
    response = await fetch(`${API_ROOT}/${LAPISTA_SPREADSHEET_ID}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new GoogleSheetsError('network_error');
  }

  if (response.status === 401) {
    activeToken = null;
    throw new GoogleSheetsError('token_expired');
  }
  if (!response.ok) throw new GoogleSheetsError('api_error');
  if (response.status === 204) return {};
  try {
    return await response.json() as unknown;
  } catch {
    throw new GoogleSheetsError('api_error');
  }
}

function valueText(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
}

function valueNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function normalizeSheetDate(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 1) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000).toISOString().slice(0, 10);
    return validDate(date) ? date : '';
  }
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    const date = value.toISOString().slice(0, 10);
    return validDate(date) ? date : '';
  }
  if (typeof value !== 'string') return '';
  const text = value.trim();
  const isoDate = /^\d{4}-\d{2}-\d{2}/.exec(text)?.[0] ?? '';
  if (validDate(isoDate)) return isoDate;
  if (/^\d{1,5}(?:\.\d+)?$/.test(text)) return normalizeSheetDate(Number(text));
  return '';
}

function parseRemoteRecord(row: unknown[], sheetRow: number): RemoteRecord | null {
  const id = valueText(row[0]).trim();
  const deletedAt = valueText(row[52]);
  if (!id) return null;
  const crushingDate = normalizeSheetDate(row[1]);
  const rawCrusher = valueNumber(row[53]);
  const crusherNumber = [1, 2, 3].includes(rawCrusher) ? rawCrusher as CrusherNumber : null;
  const customerName = valueText(row[2]).trim();
  const quantity = valueNumber(row[3]);
  const type = valueText(row[4]).trim();
  if (!validDate(crushingDate) || !customerName || !type || quantity <= 0) {
    return deletedAt ? { id, record: null, sheetRow, deletedAt } : null;
  }

  const rawWeights = row.slice(6, 41);
  let lastWeightIndex = -1;
  rawWeights.forEach((value, index) => {
    if (value !== '' && value !== null && value !== undefined) lastWeightIndex = index;
  });
  const weights = lastWeightIndex >= 0 ? rawWeights.slice(0, lastWeightIndex + 1).map(valueNumber) : [];
  const totalPulpWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const wasteWeight = Math.min(Math.max(0, valueNumber(row[42])), totalPulpWeight);
  const createdAt = valueText(row[50]) || `${crushingDate}T00:00:00.000Z`;
  const updatedAt = valueText(row[51]) || createdAt;

  const record: CrushingRecord = {
    id,
    crushingDate,
    crusherNumber,
    customerName,
    quantity,
    type,
    masterName: valueText(row[5]).trim(),
    weights,
    totalPulpWeight,
    wasteWeight,
    netUsableWeight: totalPulpWeight,
    deliveryDate: normalizeSheetDate(row[44]),
    deliveryTime: valueText(row[45]),
    receivedBy: valueText(row[46]),
    notes: [valueText(row[47]), valueText(row[48]), valueText(row[49])],
    createdAt,
    updatedAt,
    ...(valueText(row[54]).trim() ? { receiptNumber: valueText(row[54]).trim() } : {}),
    ...(deletedAt ? { deletedAt } : {}),
  };
  return { id, record, sheetRow, deletedAt };
}

function serializeRecord(record: CrushingRecord): (string | number)[] {
  const weights: (string | number)[] = Array.from({ length: 35 }, (_, index) => record.weights[index] ?? '');
  const totalPulpWeight = weights.reduce<number>((sum, weight) => sum + (typeof weight === 'number' ? weight : 0), 0);
  const createdAt = record.createdAt || `${record.crushingDate}T00:00:00.000Z`;
  const updatedAt = record.updatedAt || createdAt;
  const row: (string | number)[] = [
    record.id,
    record.crushingDate,
    record.customerName,
    record.quantity,
    record.type,
    record.masterName,
    ...weights,
    totalPulpWeight,
    record.wasteWeight,
    totalPulpWeight,
    record.deliveryDate,
    record.deliveryTime,
    record.receivedBy,
    record.notes[0],
    record.notes[1],
    record.notes[2],
    createdAt,
    updatedAt,
    record.deletedAt ?? '',
    record.crusherNumber ?? '',
    record.receiptNumber ?? '',
  ];
  return row.slice(0, TOTAL_COLUMNS);
}

function timestamp(record: CrushingRecord): number {
  const value = Date.parse(record.updatedAt || record.createdAt);
  return Number.isFinite(value) ? value : 0;
}

async function readRemoteRows(): Promise<RemoteRecord[]> {
  const query = new URLSearchParams({ majorDimension: 'ROWS', valueRenderOption: 'UNFORMATTED_VALUE' });
  const payload = await callSheetsApi(`/values/${encodeURIComponent(DATA_RANGE)}?${query.toString()}`) as { values?: unknown[][] };
  const rows = Array.isArray(payload.values) ? payload.values : [];
  return rows
    .map((row, index) => parseRemoteRecord(row, index + 2))
    .filter((item): item is RemoteRecord => item !== null);
}

async function setSheetRowsHidden(rows: Array<{ sheetRow: number }>, hidden: boolean): Promise<void> {
  if (!rows.length) return;
  for (let offset = 0; offset < rows.length; offset += 100) {
    const requests = rows.slice(offset, offset + 100).map(({ sheetRow }) => ({
      updateDimensionProperties: {
        range: { sheetId: SHEET_ID, dimension: 'ROWS', startIndex: sheetRow - 1, endIndex: sheetRow },
        properties: { hiddenByUser: hidden },
        fields: 'hiddenByUser',
      },
    }));
    await callSheetsApi(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) });
  }
}

async function markSheetRowsDeleted(rows: Array<{ sheetRow: number; deletedAt: string }>): Promise<void> {
  if (!rows.length) return;
  const data = rows.map(({ sheetRow, deletedAt }) => ({
    range: `${SHEET_NAME}!BA${sheetRow}`,
    majorDimension: 'ROWS',
    values: [[deletedAt]],
  }));
  await callSheetsApi('/values:batchUpdate', {
    method: 'POST',
    body: JSON.stringify({ valueInputOption: 'RAW', data }),
  });

  try {
    await setSheetRowsHidden(rows, true);
  } catch {
    // The BA tombstone and the application's active-record filter remain authoritative.
  }
}

async function markSheetRowsRestored(rows: Array<{ sheetRow: number }>): Promise<void> {
  if (!rows.length) return;
  const data = rows.map(({ sheetRow }) => ({
    range: `${SHEET_NAME}!BA${sheetRow}`,
    majorDimension: 'ROWS',
    values: [['']],
  }));
  await callSheetsApi('/values:batchUpdate', {
    method: 'POST',
    body: JSON.stringify({ valueInputOption: 'RAW', data }),
  });
  try {
    await setSheetRowsHidden(rows, false);
  } catch {
    // The row is active in the app once BA has been cleared.
  }
}

async function writeSheetRows(updates: Array<{ row: number; record: CrushingRecord }>): Promise<void> {
  if (!updates.length) return;
  const data = updates.map(({ row, record }) => ({
    range: `${SHEET_NAME}!A${row}:BC${row}`,
    majorDimension: 'ROWS',
    values: [serializeRecord(record)],
  }));
  await callSheetsApi('/values:batchUpdate', {
    method: 'POST',
    body: JSON.stringify({ valueInputOption: 'RAW', data }),
  });
}

async function appendSheetRows(records: CrushingRecord[]): Promise<Array<{ record: CrushingRecord; sheetRow: number }>> {
  if (!records.length) return [];
  const query = new URLSearchParams({ valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' });
  const payload = await callSheetsApi(`/values/${encodeURIComponent(`${SHEET_NAME}!A:BC`)}:append?${query.toString()}`, {
    method: 'POST',
    body: JSON.stringify({ majorDimension: 'ROWS', values: records.map(serializeRecord) }),
  }) as { updates?: { updatedRange?: string } };
  const startRow = /![A-Z]+(\d+):/i.exec(payload.updates?.updatedRange ?? '')?.[1];
  if (!startRow) return [];
  return records.map((record, index) => ({ record, sheetRow: Number(startRow) + index }));
}

let receiptHeaderChecked = false;

async function ensureReceiptNumberHeader(): Promise<void> {
  if (receiptHeaderChecked) return;
  const range = encodeURIComponent(`${SHEET_NAME}!BC1`);
  const query = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE' });
  const payload = await callSheetsApi(`/values/${range}?${query.toString()}`) as { values?: unknown[][] };
  if (!valueText(payload.values?.[0]?.[0]).trim()) {
    await callSheetsApi(`/values/${range}?valueInputOption=RAW`, {
      method: 'PUT',
      body: JSON.stringify({ values: [['رقم الوصل / Fiş numarası']] }),
    });
  }
  receiptHeaderChecked = true;
}

export interface GoogleSyncResult {
  records: CrushingRecord[];
  processedDeletedIds: string[];
  processedRestoredIds: string[];
  incomingChanges: number;
}

export async function synchronizeGoogleRecords(
  localRecords: CrushingRecord[],
  deletedIds: string[],
  restoredIds: string[] = [],
): Promise<GoogleSyncResult> {
  requireAccessToken();
  await ensureReceiptNumberHeader();
  const remoteRows = await readRemoteRows();
  const queuedDeletedIds = new Set(deletedIds);
  const queuedRestoredIds = new Set(restoredIds);
  const remoteById = new Map<string, RemoteRecord>();
  for (const item of remoteRows) {
    const previous = remoteById.get(item.id);
    if (!previous) {
      remoteById.set(item.id, item);
      continue;
    }
    const previousTime = Math.max(previous.record ? timestamp(previous.record) : 0, Date.parse(previous.deletedAt) || 0);
    const itemTime = Math.max(item.record ? timestamp(item.record) : 0, Date.parse(item.deletedAt) || 0);
    if (itemTime > previousTime) remoteById.set(item.id, item);
  }

  const localById = new Map(localRecords.map((record) => [record.id, record]));
  const resultById = new Map<string, CrushingRecord>();
  const updates: Array<{ row: number; record: CrushingRecord }> = [];
  const appends: CrushingRecord[] = [];
  const rowsToMarkDeleted: Array<{ sheetRow: number; deletedAt: string }> = [];
  const rowsToRestore: Array<{ sheetRow: number }> = [];
  const processedDeletedIds = new Set<string>();
  const processedRestoredIds = new Set<string>();
  let incomingChanges = 0;
  const now = new Date().toISOString();
  const ids = new Set([...remoteById.keys(), ...localById.keys(), ...deletedIds, ...restoredIds]);

  for (const id of ids) {
    const remote = remoteById.get(id);
    const local = localById.get(id);
    const localDeletedAt = local?.deletedAt || (queuedDeletedIds.has(id) ? now : '');
    const localDeletedTime = Date.parse(localDeletedAt) || 0;
    const remoteDeletedTime = Date.parse(remote?.deletedAt ?? '') || 0;
    const localUpdatedTime = local ? timestamp(local) : 0;
    const remoteUpdatedTime = remote?.record ? timestamp(remote.record) : 0;

    if (queuedRestoredIds.has(id) && (local || remote?.record)) {
      const source = local ?? remote?.record;
      if (!source) continue;
      const activeRecord = { ...source };
      delete activeRecord.deletedAt;
      if (remote) {
        if (remote.deletedAt) rowsToRestore.push({ sheetRow: remote.sheetRow });
        if (!remote.record || (local && localUpdatedTime > remoteUpdatedTime)) {
          updates.push({ row: remote.sheetRow, record: activeRecord });
        }
      } else {
        appends.push(activeRecord);
      }
      resultById.set(id, activeRecord);
      processedRestoredIds.add(id);
      if (queuedDeletedIds.has(id)) processedDeletedIds.add(id);
      continue;
    }

    if (localDeletedAt && localDeletedTime >= remoteUpdatedTime && localDeletedTime >= remoteDeletedTime) {
      const tombstone = local ?? remote?.record;
      if (remote && !remote.deletedAt) rowsToMarkDeleted.push({ sheetRow: remote.sheetRow, deletedAt: localDeletedAt });
      else if (remote?.deletedAt && localDeletedTime > remoteDeletedTime) rowsToMarkDeleted.push({ sheetRow: remote.sheetRow, deletedAt: localDeletedAt });
      if (!remote && local) appends.push({ ...local, deletedAt: localDeletedAt });
      if (tombstone) resultById.set(id, { ...tombstone, deletedAt: localDeletedAt });
      if (remote || local) processedDeletedIds.add(id);
      continue;
    }

    if (remote?.deletedAt && remoteDeletedTime >= localUpdatedTime) {
      const tombstone = remote.record ?? local;
      if (tombstone) resultById.set(id, { ...tombstone, deletedAt: remote.deletedAt });
      if (local && !local.deletedAt) incomingChanges += 1;
      if (queuedDeletedIds.has(id)) processedDeletedIds.add(id);
      continue;
    }

    if (local && remote) {
      if (!remote.record || localUpdatedTime > remoteUpdatedTime) {
        const activeRecord = { ...local };
        delete activeRecord.deletedAt;
        updates.push({ row: remote.sheetRow, record: activeRecord });
        resultById.set(id, activeRecord);
        if (remote.deletedAt) rowsToRestore.push({ sheetRow: remote.sheetRow });
        if (remote.deletedAt) processedRestoredIds.add(id);
      } else {
        const remoteRecord = { ...remote.record };
        delete remoteRecord.deletedAt;
        resultById.set(id, remoteRecord);
        if (remoteUpdatedTime > localUpdatedTime || local.deletedAt) incomingChanges += 1;
      }
      if (queuedDeletedIds.has(id)) processedDeletedIds.add(id);
      if (queuedRestoredIds.has(id)) processedRestoredIds.add(id);
      continue;
    }

    if (local) {
      const activeRecord = { ...local };
      delete activeRecord.deletedAt;
      appends.push(activeRecord);
      resultById.set(id, activeRecord);
      if (queuedRestoredIds.has(id)) processedRestoredIds.add(id);
      continue;
    }

    if (remote?.record) {
      const remoteRecord = { ...remote.record };
      delete remoteRecord.deletedAt;
      resultById.set(id, remoteRecord);
      incomingChanges += 1;
      if (queuedDeletedIds.has(id)) processedDeletedIds.add(id);
    }
  }

  await writeSheetRows(updates);
  if (rowsToMarkDeleted.length) await markSheetRowsDeleted(rowsToMarkDeleted);
  const appendedRows = await appendSheetRows(appends);
  const appendedDeletedRows = appendedRows.filter(({ record }) => Boolean(record.deletedAt));
  if (appendedDeletedRows.length) {
    try {
      await setSheetRowsHidden(appendedDeletedRows, true);
    } catch {
      // BA is still written and the app keeps deleted rows out of active views.
    }
  }
  if (rowsToRestore.length) await markSheetRowsRestored(rowsToRestore);
  clearGoogleDeletedIds([...processedDeletedIds]);
  clearGoogleRestoredIds([...processedRestoredIds]);

  const records = [...resultById.values()].sort((a, b) =>
    b.crushingDate.localeCompare(a.crushingDate) || b.createdAt.localeCompare(a.createdAt),
  );
  return {
    records,
    processedDeletedIds: [...processedDeletedIds],
    processedRestoredIds: [...processedRestoredIds],
    incomingChanges,
  };
}
