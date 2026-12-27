import assert from 'node:assert/strict';
import { File } from 'node:buffer';
import test from 'node:test';
import { importRecordsFromFile } from '../src/lib/records.ts';
import { nameIncludes, normalizeName, sameName } from '../src/lib/nameNormalization.ts';
import { normalizeSheetDate } from '../src/lib/googleSheets.ts';
import { isAllowedPushEndpoint } from '../server/pushService.ts';
import { matchesInviteCode } from '../server/invitation.ts';
import { translate } from '../src/lib/i18n.ts';
import { withAtomicReservationLock } from '../src/lib/receiptNumbers.ts';

function makeCsv(rows: Array<Array<string | number>>): string {
  return rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\r\n');
}

test('Arabic and Turkish name matching normalizes letter variants only for comparison', () => {
  assert.equal(sameName('أَحـمَد', 'احمد'), true);
  assert.equal(sameName('فاطمة', 'فاطمه'), true);
  assert.equal(sameName('مصطفى', 'مصطفي'), true);
  assert.equal(nameIncludes('إزمير', 'ازمير'), true);
  assert.equal(sameName('İZMİR', 'izmir'), true);
  assert.equal(normalizeName('  أحمد   علي  '), 'احمد علي');
  assert.equal(normalizeName('أحمد'), 'احمد');
});

test('Google Sheets date values normalize to a date-only ISO value without time-zone conversion', () => {
  assert.equal(normalizeSheetDate('2026-04-05'), '2026-04-05');
  assert.equal(normalizeSheetDate('2026-04-05T23:00:00-07:00'), '2026-04-05');
  assert.equal(normalizeSheetDate(1), '1899-12-31');
  assert.equal(normalizeSheetDate(1.75), '1899-12-31');
  assert.equal(normalizeSheetDate('not-a-date'), '');
});

test('Web Push accepts only explicit HTTPS FCM, Apple and Mozilla service hosts', () => {
  assert.equal(isAllowedPushEndpoint('https://fcm.googleapis.com/fcm/send/example'), true);
  assert.equal(isAllowedPushEndpoint('https://fcmregistrations.googleapis.com/v1/example'), true);
  assert.equal(isAllowedPushEndpoint('https://web.push.apple.com/example'), true);
  assert.equal(isAllowedPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/example'), true);
  assert.equal(isAllowedPushEndpoint('http://web.push.apple.com/example'), false);
  assert.equal(isAllowedPushEndpoint('https://attacker.example/web.push.apple.com'), false);
  assert.equal(isAllowedPushEndpoint('https://x.web.push.apple.com/example'), false);
  assert.equal(isAllowedPushEndpoint('https://web.push.apple.com:444/example'), false);
  assert.equal(isAllowedPushEndpoint('https://user@web.push.apple.com/example'), false);
});

test('shared-service invite code must match exactly and cannot be empty', () => {
  assert.equal(matchesInviteCode('long-random-invite-token', 'long-random-invite-token'), true);
  assert.equal(matchesInviteCode('long-random-invite-token', 'long-random-invite-token '), false);
  assert.equal(matchesInviteCode('long-random-invite-token', 'other-token'), false);
  assert.equal(matchesInviteCode('long-random-invite-token', ''), false);
  assert.equal(matchesInviteCode('', 'long-random-invite-token'), false);
});

test('receipt allocation fails closed instead of consuming a number without cross-tab locks', async () => {
  let callbackRan = false;
  const result = await withAtomicReservationLock(undefined, async () => {
    callbackRan = true;
    return 'LP-2026-0001';
  });
  assert.equal(result, null);
  assert.equal(callbackRan, false);
});

test('CSV import keeps IDs, skips duplicate IDs and counts invalid rows', async () => {
  const headers = [
    translate('ar', 'exportId'),
    translate('ar', 'exportCrushingDate'),
    translate('ar', 'exportCustomer'),
    translate('ar', 'exportQuantity'),
    translate('ar', 'exportType'),
    translate('ar', 'exportCrusher'),
    translate('ar', 'exportMasterName'),
    translate('ar', 'exportReceiptNumber'),
  ];
  const rows = [
    headers,
    ['id-001', '2026-04-05', 'زبون أ', '3', 'قولاق', 'كسارة 1', 'معلم 1', 'LP-2026-0001'],
    ['id-001', '2026-04-05', 'زبون أ', '3', 'قولاق', 'كسارة 1', 'معلم 1', 'LP-2026-0001'],
    ['id-invalid', '', 'زبون ب', '0', 'قولاق', 'كسارة 2', 'معلم 2', ''],
  ];
  const file = new File([makeCsv(rows)], 'lapista-export.csv', { type: 'text/csv' });
  const result = await importRecordsFromFile(file, []);
  assert.equal(result.addedCount, 1);
  assert.equal(result.duplicateCount, 1);
  assert.equal(result.invalidCount, 1);
  assert.equal(result.records[0]?.id, 'id-001');
  assert.equal(result.records[0]?.receiptNumber, 'LP-2026-0001');
  assert.equal(result.records[0]?.netUsableWeight, result.records[0]?.totalPulpWeight);
});

test('Excel import accepts native spreadsheet serial dates', async () => {
  const XLSX = await import('xlsx');
  const headers = [
    translate('tr', 'exportId'),
    translate('tr', 'exportCrushingDate'),
    translate('tr', 'exportCustomer'),
    translate('tr', 'exportQuantity'),
    translate('tr', 'exportType'),
    translate('tr', 'exportCrusher'),
    translate('tr', 'exportMasterName'),
    translate('tr', 'exportReceiptNumber'),
  ];
  const worksheet = XLSX.utils.aoa_to_sheet([
    headers,
    ['excel-id-001', 1, 'Müşteri A', 2, 'Golaq', 'Kırıcı 2', 'Usta A', 'LP-2026-0002'],
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Lapista');
  const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const file = new File([new Uint8Array(bytes)], 'lapista-export.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const result = await importRecordsFromFile(file, []);
  assert.equal(result.addedCount, 1);
  assert.equal(result.records[0]?.crushingDate, '1899-12-31');
  assert.equal(result.records[0]?.receiptNumber, 'LP-2026-0002');
});
