const CACHE_PREFIX = 'lapista-';
const SHELL_CACHE = 'lapista-shell-v1';
const STATIC_CACHE = 'lapista-static-v1';
const LAPISTA_ICON = '/icons/lapista-logo-v1.png';
const PENDING_URL = '/?delivery=pending';
const MANIFEST_PATH = '/manifest.webmanifest';
const APP_SHELL_URL = new URL('/', self.location.origin).href;
const PRECACHE_PATHS = [
  MANIFEST_PATH,
  '/icons/lapista-icon-192-v1.png',
  '/icons/lapista-icon-512-v1.png',
  LAPISTA_ICON,
];

function isCacheableStaticPath(pathname) {
  return pathname === MANIFEST_PATH
    || pathname.startsWith('/assets/')
    || pathname.startsWith('/icons/');
}

async function cacheStaticPath(cache, value) {
  try {
    const url = new URL(value, self.location.origin);
    if (url.origin !== self.location.origin || !isCacheableStaticPath(url.pathname)) return;
    const response = await fetch(url.href, { cache: 'no-store' });
    if (response.ok && response.type === 'basic') await cache.put(url.href, response.clone());
  } catch {
    // A missing optional asset must not prevent the shell from being installed.
  }
}

async function precacheAppShell() {
  let pageResponse;
  try {
    pageResponse = await fetch(APP_SHELL_URL, { cache: 'no-store' });
  } catch {
    return;
  }
  if (!pageResponse.ok || !pageResponse.headers.get('content-type')?.includes('text/html')) return;

  const shellCache = await caches.open(SHELL_CACHE);
  try {
    await shellCache.put(APP_SHELL_URL, pageResponse.clone());
  } catch {
    return;
  }

  const assetPaths = new Set(PRECACHE_PATHS);
  const html = await pageResponse.text();
  const assetPattern = /(?:src|href)=["'](\/(?:assets\/[^"'?#]+|icons\/[^"'?#]+|manifest\.webmanifest))["']/g;
  for (const match of html.matchAll(assetPattern)) assetPaths.add(match[1]);

  try {
    const manifestResponse = await fetch(new URL(MANIFEST_PATH, self.location.origin), { cache: 'no-store' });
    if (manifestResponse.ok) {
      const manifest = await manifestResponse.clone().json();
      await (await caches.open(STATIC_CACHE)).put(manifestResponse.url, manifestResponse.clone());
      if (Array.isArray(manifest.icons)) {
        for (const icon of manifest.icons) {
          if (icon && typeof icon.src === 'string') assetPaths.add(icon.src);
        }
      }
    }
  } catch {
    // The manifest is optional for shell fallback; fetch handling can cache it later.
  }

  const staticCache = await caches.open(STATIC_CACHE);
  await Promise.all([...assetPaths].map((path) => cacheStaticPath(staticCache, path)));
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    await precacheAppShell();
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const shellCache = await caches.open(SHELL_CACHE);
    const hasCurrentShell = Boolean(await shellCache.match(APP_SHELL_URL));
    if (hasCurrentShell) {
      const keep = new Set([SHELL_CACHE, STATIC_CACHE]);
      const cacheNames = await caches.keys();
      await Promise.all(cacheNames
        .filter((name) => name.startsWith(CACHE_PREFIX) && !keep.has(name))
        .map((name) => caches.delete(name)));
    }
    await self.clients.claim();
  })());
});

async function serveNavigation(request) {
  try {
    const response = await fetch(request);
    if (response.ok && response.headers.get('content-type')?.includes('text/html')) {
      const shellCache = await caches.open(SHELL_CACHE);
      await shellCache.put(APP_SHELL_URL, response.clone()).catch(() => undefined);
      await shellCache.put(request, response.clone()).catch(() => undefined);
    }
    return response;
  } catch {
    const shellCache = await caches.open(SHELL_CACHE);
    return await shellCache.match(request)
      || await shellCache.match(APP_SHELL_URL)
      || await caches.match(request)
      || await caches.match(APP_SHELL_URL)
      || new Response('Lapista offline shell is not cached yet. Open the app once while online.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
      });
  }
}

async function serveStaticAsset(request) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response.ok && response.type === 'basic') await cache.put(request, response.clone()).catch(() => undefined);
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin
    || url.pathname === '/api'
    || url.pathname.startsWith('/api/')
    || url.pathname.startsWith('/manus-oauth/')
    || url.pathname.startsWith('/__manus/')
    || url.pathname.startsWith('/__system__')) return;

  if (request.mode === 'navigate') {
    event.respondWith(serveNavigation(request));
    return;
  }

  if (isCacheableStaticPath(url.pathname)) event.respondWith(serveStaticAsset(request));
});

function safePendingUrl(value) {
  try {
    const url = new URL(typeof value === 'string' ? value : PENDING_URL, self.location.origin);
    const queryEntries = Array.from(url.searchParams.entries());
    if (url.origin !== self.location.origin
      || url.pathname !== '/'
      || queryEntries.length !== 1
      || queryEntries[0][0] !== 'delivery'
      || queryEntries[0][1] !== 'pending') {
      return new URL(PENDING_URL, self.location.origin).href;
    }
    return url.href;
  } catch {
    return new URL(PENDING_URL, self.location.origin).href;
  }
}

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = {};
  }

  const title = typeof message.title === 'string' ? message.title.slice(0, 80) : 'Lapista';
  const body = typeof message.body === 'string'
    ? message.body.slice(0, 240)
    : 'لديك ذمّة معلّقة؛ افتح سجل العمليات للمتابعة.';
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: LAPISTA_ICON,
    badge: LAPISTA_ICON,
    tag: 'lapista-pending-delivery',
    renotify: false,
    data: { url: safePendingUrl(message.url) },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const requestedUrl = safePendingUrl(event.notification.data?.url);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const existing = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (existing) {
      await existing.navigate(requestedUrl);
      await existing.focus();
      return;
    }
    await self.clients.openWindow(requestedUrl);
  })());
});
