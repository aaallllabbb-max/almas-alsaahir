import { getOrCreateDeviceToken } from './deviceIdentity';

export type PushPanelStatus = 'checking' | 'disabled' | 'enabled' | 'unsupported' | 'denied' | 'standalone-required' | 'error';
export type PushLanguage = 'ar' | 'tr';

export interface PushEnableResult {
  status: PushPanelStatus;
  initialNoticeSent: boolean | null;
}

const DEVICE_TOKEN_KEY = 'lapista.push.device-token.v1';
const PUSH_INVITE_CODE_KEY = 'lapista.push.invite-code.v1';

export function loadPushInviteCode(): string {
  try {
    return localStorage.getItem(PUSH_INVITE_CODE_KEY) ?? '';
  } catch {
    return '';
  }
}

function savePushInviteCode(value: string): void {
  try {
    localStorage.setItem(PUSH_INVITE_CODE_KEY, value.trim());
  } catch {
    // The current activation may still proceed with the submitted code in memory only.
  }
}

function isEmbedded(): boolean {
  return typeof window !== 'undefined' && window.self !== window.top;
}

function isPushSupported(): boolean {
  return typeof window !== 'undefined'
    && window.isSecureContext
    && 'serviceWorker' in navigator
    && 'PushManager' in window
    && 'Notification' in window;
}

function decodeApplicationServerKey(encoded: string): Uint8Array {
  const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  const raw = window.atob(padded);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

async function responseJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: unknown } | null;
    throw new Error(typeof payload?.error === 'string' ? payload.error : 'push_request_failed');
  }
  return response.json() as Promise<T>;
}

export async function readPushPanelStatus(): Promise<PushPanelStatus> {
  if (!isPushSupported()) return 'unsupported';
  if (isEmbedded()) return 'standalone-required';
  if (Notification.permission === 'denied') return 'denied';
  try {
    const registration = await navigator.serviceWorker.getRegistration('/');
    const subscription = await registration?.pushManager.getSubscription();
    const token = localStorage.getItem(DEVICE_TOKEN_KEY);
    return Notification.permission === 'granted' && subscription && token ? 'enabled' : 'disabled';
  } catch {
    return 'error';
  }
}

export async function enablePushNotifications(language: PushLanguage, hasPending: boolean, inviteCode: string): Promise<PushEnableResult> {
  const normalizedInviteCode = inviteCode.trim();
  if (!normalizedInviteCode) throw new Error('invite_code_required');
  if (!isPushSupported()) return { status: 'unsupported', initialNoticeSent: null };
  if (isEmbedded()) return { status: 'standalone-required', initialNoticeSent: null };

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { status: 'denied', initialNoticeSent: null };

  const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  const configResponse = await fetch('/api/push/config', { cache: 'no-store' });
  const config = await responseJson<{ publicKey?: string }>(configResponse);
  if (!config.publicKey) throw new Error('push_not_configured');

  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    const applicationServerKey = decodeApplicationServerKey(config.publicKey);
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationServerKey as unknown as BufferSource,
    });
  }

  const token = getOrCreateDeviceToken();
  const saveResponse = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Lapista-Device-Token': token,
      'X-Lapista-Invite-Code': normalizedInviteCode,
    },
    body: JSON.stringify({ subscription: subscription.toJSON() }),
  });
  await responseJson<{ ok: boolean }>(saveResponse);
  savePushInviteCode(normalizedInviteCode);

  const initialNoticeSent = hasPending
    ? await sendPendingPush(crypto.randomUUID(), language).catch(() => false)
    : null;
  return { status: 'enabled', initialNoticeSent };
}

export async function disablePushNotifications(): Promise<void> {
  const token = localStorage.getItem(DEVICE_TOKEN_KEY);
  const registration = await navigator.serviceWorker.getRegistration('/').catch(() => undefined);
  const subscription = await registration?.pushManager.getSubscription().catch(() => null);

  if (token) {
    await fetch('/api/push/unsubscribe', {
      method: 'POST',
      headers: { 'X-Lapista-Device-Token': token },
    }).catch(() => undefined);
  }
  await subscription?.unsubscribe().catch(() => false);
  localStorage.removeItem(DEVICE_TOKEN_KEY);
}

export async function sendPendingPush(eventId: string, language: PushLanguage): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.onLine) return false;
  const inviteCode = loadPushInviteCode();
  if (!inviteCode) return false;
  let token = '';
  try {
    token = getOrCreateDeviceToken();
  } catch {
    return false;
  }

  const response = await fetch('/api/push/pending', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Lapista-Device-Token': token,
      'X-Lapista-Invite-Code': inviteCode,
    },
    body: JSON.stringify({ eventId, language }),
  });
  if (!response.ok) return false;
  const result = await response.json().catch(() => null) as { sent?: unknown } | null;
  return typeof result?.sent === 'number' && result.sent > 0;
}
