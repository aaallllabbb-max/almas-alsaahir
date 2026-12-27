const DEVICE_TOKEN_KEY = 'lapista.push.device-token.v1';

function createDeviceToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function getOrCreateDeviceToken(): string {
  const saved = localStorage.getItem(DEVICE_TOKEN_KEY);
  if (saved && /^[a-f0-9]{64}$/.test(saved)) return saved;
  const created = createDeviceToken();
  localStorage.setItem(DEVICE_TOKEN_KEY, created);
  return created;
}

export function clearDeviceToken(): void {
  localStorage.removeItem(DEVICE_TOKEN_KEY);
}
