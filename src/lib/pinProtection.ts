const PIN_STORAGE_KEY = 'lapista:edit-pin:v1';
const PBKDF2_ITERATIONS = 120_000;
const HASH_BITS = 256;

interface StoredPin {
  version: 1;
  salt: string;
  hash: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

function readStoredPin(): StoredPin | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(PIN_STORAGE_KEY) ?? 'null');
    if (!value || typeof value !== 'object') return null;
    const candidate = value as Partial<StoredPin>;
    if (candidate.version !== 1 || typeof candidate.salt !== 'string' || typeof candidate.hash !== 'string') return null;
    return candidate as StoredPin;
  } catch {
    return null;
  }
}

async function derivePinHash(pin: string, salt: Uint8Array): Promise<Uint8Array> {
  if (!globalThis.crypto?.subtle) throw new Error('pin_crypto_unavailable');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const saltBuffer = new ArrayBuffer(salt.byteLength);
  new Uint8Array(saltBuffer).set(salt);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: saltBuffer, iterations: PBKDF2_ITERATIONS }, key, HASH_BITS);
  return new Uint8Array(bits);
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

export function hasPinConfigured(): boolean {
  return readStoredPin() !== null;
}

export function isValidPinFormat(pin: string): boolean {
  return /^\d{4,8}$/.test(pin);
}

export async function setProtectionPin(pin: string): Promise<void> {
  if (!isValidPinFormat(pin)) throw new Error('pin_invalid_format');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePinHash(pin, salt);
  localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify({ version: 1, salt: bytesToBase64(salt), hash: bytesToBase64(hash) } satisfies StoredPin));
}

export async function verifyProtectionPin(pin: string): Promise<boolean> {
  const stored = readStoredPin();
  if (!stored || !isValidPinFormat(pin)) return false;
  try {
    return equalBytes(await derivePinHash(pin, base64ToBytes(stored.salt)), base64ToBytes(stored.hash));
  } catch {
    return false;
  }
}

export function clearProtectionPin(): void {
  localStorage.removeItem(PIN_STORAGE_KEY);
}
