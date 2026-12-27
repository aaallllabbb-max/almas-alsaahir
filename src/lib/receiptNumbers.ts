import { loadPushInviteCode } from './pushNotifications';

const RESERVATION_KEY_PREFIX = 'lapista:receipt-reservations:v1:';
const RESERVATION_BATCH_SIZE = 20;
const RESERVATION_LOW_WATERMARK = 5;
const RESERVATION_LOCK_NAME = 'lapista-receipt-number-queue';
const reserveInFlight = new Map<number, Promise<boolean>>();

type ReservationLockManager = Pick<LockManager, 'request'>;

function reservationKey(year: number): string {
  return `${RESERVATION_KEY_PREFIX}${year}`;
}

function getReservationLockManager(): ReservationLockManager | null {
  if (typeof navigator === 'undefined') return null;
  const locks = navigator.locks;
  return locks && typeof locks.request === 'function' ? locks : null;
}

/**
 * A fail-closed lock wrapper: if the browser cannot provide a cross-tab Web Lock,
 * the callback is never run and no locally reserved receipt number is consumed.
 */
export async function withAtomicReservationLock<T>(
  lockManager: ReservationLockManager | null | undefined,
  callback: () => Promise<T>,
): Promise<T | null> {
  if (!lockManager || typeof lockManager.request !== 'function') return null;
  try {
    return await lockManager.request(RESERVATION_LOCK_NAME, callback);
  } catch {
    return null;
  }
}

function readReservedNumbers(year: number): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(reservationKey(year)) ?? '[]');
    return Array.isArray(parsed)
      ? parsed.filter((value): value is string => typeof value === 'string' && new RegExp(`^LP-${year}-\\d{4,}$`).test(value))
      : [];
  } catch {
    return [];
  }
}

function writeReservedNumbers(year: number, numbers: string[]): boolean {
  try {
    localStorage.setItem(reservationKey(year), JSON.stringify(numbers));
    return true;
  } catch {
    // A receipt number remains optional if browser storage is unavailable.
    return false;
  }
}

async function requestReservation(year: number): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.onLine) return false;
  const lockManager = getReservationLockManager();
  if (!lockManager) return false;
  const inviteCode = loadPushInviteCode();
  if (!inviteCode) return false;
  const response = await fetch('/api/receipts/reserve', {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      'X-Lapista-Invite-Code': inviteCode,
    },
    body: JSON.stringify({ year, count: RESERVATION_BATCH_SIZE }),
  });
  if (!response.ok) return false;
  const payload: unknown = await response.json().catch(() => null);
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as { numbers?: unknown }).numbers)) return false;
  const numbers = (payload as { numbers: unknown[] }).numbers.filter(
    (value): value is string => typeof value === 'string' && new RegExp(`^LP-${year}-\\d{4,}$`).test(value),
  );
  if (!numbers.length) return false;
  const merged = await withAtomicReservationLock(lockManager, async () => {
    const combined = [...new Set([...readReservedNumbers(year), ...numbers])];
    return writeReservedNumbers(year, combined);
  });
  return merged === true;
}

export async function ensureReceiptNumberPool(year = new Date().getFullYear()): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.onLine || !getReservationLockManager()) return false;
  if (readReservedNumbers(year).length >= RESERVATION_LOW_WATERMARK) return true;
  const current = reserveInFlight.get(year);
  if (current) return current;
  const request = requestReservation(year).catch(() => false).finally(() => reserveInFlight.delete(year));
  reserveInFlight.set(year, request);
  return request;
}

export async function takeReceiptNumber(year = new Date().getFullYear()): Promise<string | null> {
  if (typeof navigator === 'undefined') return null;
  const lockManager = getReservationLockManager();
  // Do not fall back to an unlocked localStorage shift: another tab could consume the same ID.
  if (!lockManager) return null;

  if (!readReservedNumbers(year).length && navigator.onLine) {
    await ensureReceiptNumberPool(year);
  }

  const number = await withAtomicReservationLock(lockManager, async () => {
    const numbers = readReservedNumbers(year);
    const nextNumber = numbers[0] ?? null;
    if (!nextNumber) return null;
    return writeReservedNumbers(year, numbers.slice(1)) ? nextNumber : null;
  });

  if (readReservedNumbers(year).length < RESERVATION_LOW_WATERMARK && navigator.onLine) {
    void ensureReceiptNumberPool(year);
  }
  return number;
}
