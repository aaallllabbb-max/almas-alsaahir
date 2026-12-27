export async function registerOfflineServiceWorker(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.isSecureContext || !('serviceWorker' in navigator)) return false;

  try {
    await navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
    const registration = await navigator.serviceWorker.ready;
    return Boolean(registration.active);
  } catch {
    return false;
  }
}
