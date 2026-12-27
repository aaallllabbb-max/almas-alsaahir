import { createServer as createHttpServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { Pool } from 'mysql2/promise';
import {
  createLapistaPool,
  LapistaPushService,
  isAllowedPushEndpoint,
  PushSubscriptionCapacityError,
  type PushLanguage,
  type PushSubscriptionPayload,
} from './pushService.js';
import { ReceiptSequenceService } from './receiptSequence.js';
import { matchesInviteCode } from './invitation.js';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const isProduction = process.env.NODE_ENV === 'production';
const databaseUrl = process.env.DATABASE_URL?.trim() ?? '';
const pushInviteCode = process.env.LAPISTA_PUSH_INVITE_CODE?.trim() ?? '';
const deviceTokenPattern = /^[a-f0-9]{64}$/;
const eventIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const subscriptionAttempts = new Map<string, { count: number; resetAt: number }>();
const receiptAttempts = new Map<string, { count: number; resetAt: number }>();
const receiptAuthAttempts = new Map<string, { count: number; resetAt: number }>();
const noticeAttempts = new Map<string, { count: number; resetAt: number }>();
const SUBSCRIPTION_ATTEMPT_LIMIT = 20;
const SUBSCRIPTION_ATTEMPT_WINDOW_MS = 15 * 60_000;
const RECEIPT_ATTEMPT_LIMIT = 12;
const RECEIPT_ATTEMPT_WINDOW_MS = 60 * 60_000;
const RECEIPT_AUTH_ATTEMPT_LIMIT = 30;
const RECEIPT_AUTH_ATTEMPT_WINDOW_MS = 15 * 60_000;

function allowAttempt(bucket: Map<string, { count: number; resetAt: number }>, key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const current = bucket.get(key);
  if (!current || current.resetAt <= now) {
    if (bucket.size >= 2048) {
      for (const [oldKey, value] of bucket) {
        if (value.resetAt <= now || bucket.size >= 2048) bucket.delete(oldKey);
        if (bucket.size < 2048) break;
      }
    }
    bucket.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (current.count >= limit) return false;
  current.count += 1;
  return true;
}

function validSubscription(value: unknown): value is PushSubscriptionPayload {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  return typeof candidate.endpoint === 'string'
    && candidate.endpoint.length <= 2048
    && isAllowedPushEndpoint(candidate.endpoint)
    && typeof candidate.keys?.p256dh === 'string'
    && /^[A-Za-z0-9_-]{40,256}$/.test(candidate.keys.p256dh)
    && typeof candidate.keys.auth === 'string'
    && /^[A-Za-z0-9_-]{16,128}$/.test(candidate.keys.auth);
}

function inviteMatches(supplied: string): boolean {
  return matchesInviteCode(pushInviteCode, supplied);
}

function requirePushSetup(request: Request, response: Response): boolean {
  if (!pushInviteCode || !pushService) {
    response.status(503).json({ error: 'push_not_configured' });
    return false;
  }
  const supplied = request.get('x-lapista-invite-code') ?? '';
  if (!inviteMatches(supplied)) {
    response.status(401).json({ error: supplied ? 'invalid_invite_code' : 'invite_code_required' });
    return false;
  }
  return true;
}

function clientAddress(request: Request): string {
  return request.ip || request.socket.remoteAddress || 'unknown';
}

let pool: Pool | undefined;
let pushService: LapistaPushService | undefined;
let receiptSequence: ReceiptSequenceService | undefined;
let databaseReady = false;

async function startServer(): Promise<void> {
  if (databaseUrl) {
    try {
      pool = createLapistaPool(databaseUrl);
      await pool.query('SELECT 1');
      databaseReady = true;

      const subject = process.env.VAPID_SUBJECT?.trim()
        || process.env.PUBLIC_APP_URL?.trim()
        || 'https://example.org';
      try {
        const service = new LapistaPushService(pool, subject);
        await service.initialize();
        pushService = service;
      } catch {
        console.error('Lapista Push could not initialize; the web app will continue without notifications.');
      }
      try {
        const sequence = new ReceiptSequenceService(pool);
        await sequence.initialize();
        receiptSequence = sequence;
      } catch {
        console.error('Lapista receipt numbering could not initialize; the web app will continue without shared numbers.');
      }
    } catch {
      console.error('Lapista database is unavailable; continuing without Push or shared receipt numbers.');
      await pool?.end().catch(() => undefined);
      pool = undefined;
      pushService = undefined;
      receiptSequence = undefined;
      databaseReady = false;
    }
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16kb' }));
  app.use((_request, response, next) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  const api = express.Router();
  api.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });

  api.get('/health', (_request, response) => {
    response.status(200).json({
      ok: true,
      database: databaseReady,
      push: Boolean(pushService && pushInviteCode),
      receipts: Boolean(receiptSequence && pushInviteCode),
    });
  });

  api.get('/push/config', (_request, response) => {
    if (!pushService || !pushInviteCode) {
      response.status(503).json({ error: 'push_not_configured' });
      return;
    }
    response.status(200).json({ publicKey: pushService.getPublicKey() });
  });

  api.post('/push/subscribe', async (request, response) => {
    const address = clientAddress(request);
    if (!allowAttempt(subscriptionAttempts, address, SUBSCRIPTION_ATTEMPT_LIMIT, SUBSCRIPTION_ATTEMPT_WINDOW_MS)) {
      response.status(429).json({ error: 'subscription_rate_limited' });
      return;
    }
    if (!requirePushSetup(request, response)) return;
    const deviceToken = request.get('x-lapista-device-token') ?? '';
    const subscription = request.body?.subscription as unknown;
    if (!deviceTokenPattern.test(deviceToken) || !validSubscription(subscription)) {
      response.status(400).json({ error: 'invalid_subscription' });
      return;
    }
    try {
      await pushService!.saveSubscription(deviceToken, subscription);
      response.status(201).json({ ok: true });
    } catch (error) {
      if (error instanceof PushSubscriptionCapacityError) {
        response.status(429).json({ error: 'subscription_limit' });
        return;
      }
      response.status(503).json({ error: 'push_unavailable' });
    }
  });

  api.post('/push/unsubscribe', async (request, response) => {
    const deviceToken = request.get('x-lapista-device-token') ?? '';
    if (!deviceTokenPattern.test(deviceToken)) {
      response.status(400).json({ error: 'invalid_device' });
      return;
    }
    if (!pushService) {
      response.status(200).json({ ok: true });
      return;
    }
    try {
      await pushService.removeDeviceSubscriptions(deviceToken);
      response.status(200).json({ ok: true });
    } catch {
      response.status(503).json({ error: 'push_unavailable' });
    }
  });

  api.post('/push/pending', async (request, response) => {
    if (!allowAttempt(noticeAttempts, clientAddress(request), 30, 15 * 60_000)) {
      response.status(429).json({ error: 'notice_rate_limited' });
      return;
    }
    if (!requirePushSetup(request, response)) return;
    const deviceToken = request.get('x-lapista-device-token') ?? '';
    const eventId = request.body?.eventId;
    const language = request.body?.language;
    if (!deviceTokenPattern.test(deviceToken)
      || typeof eventId !== 'string'
      || !eventIdPattern.test(eventId)
      || (language !== 'ar' && language !== 'tr')) {
      response.status(400).json({ error: 'invalid_notice_request' });
      return;
    }
    try {
      const result = await pushService!.sendPendingNotice(deviceToken, eventId, language as PushLanguage);
      response.status(result.rateLimited ? 202 : 200).json({ ok: true, sent: result.sent });
    } catch {
      response.status(503).json({ error: 'push_unavailable' });
    }
  });

  api.post('/receipts/reserve', async (request, response) => {
    if (!receiptSequence || !pushInviteCode) {
      response.status(503).json({ error: 'receipt_sequence_unavailable' });
      return;
    }
    const address = clientAddress(request);
    if (!allowAttempt(receiptAuthAttempts, address, RECEIPT_AUTH_ATTEMPT_LIMIT, RECEIPT_AUTH_ATTEMPT_WINDOW_MS)) {
      response.status(429).json({ error: 'receipt_auth_rate_limited' });
      return;
    }
    const suppliedInviteCode = request.get('x-lapista-invite-code') ?? '';
    if (!inviteMatches(suppliedInviteCode)) {
      response.status(401).json({ error: suppliedInviteCode ? 'invalid_invite_code' : 'invite_code_required' });
      return;
    }
    if (!allowAttempt(receiptAttempts, address, RECEIPT_ATTEMPT_LIMIT, RECEIPT_ATTEMPT_WINDOW_MS)) {
      response.status(429).json({ error: 'receipt_rate_limited' });
      return;
    }
    const year = Number(request.body?.year);
    const count = Number(request.body?.count);
    if (!Number.isInteger(year) || year < 2000 || year > 9999 || !Number.isInteger(count) || count < 1 || count > 20) {
      response.status(400).json({ error: 'invalid_receipt_request' });
      return;
    }
    try {
      const numbers = await receiptSequence.reserve(year, count);
      response.status(200).json({ numbers });
    } catch {
      response.status(503).json({ error: 'receipt_sequence_unavailable' });
    }
  });

  api.use((_request, response) => {
    response.status(404).json({ error: 'not_found' });
  });
  app.use('/api', api);

  const httpServer = createHttpServer(app);
  let closeVite: (() => Promise<void>) | undefined;

  if (isProduction) {
    const distDirectory = resolve(projectRoot, 'dist');
    app.use(express.static(distDirectory, {
      index: false,
      maxAge: '1h',
      setHeaders: (response, filePath) => {
        if (filePath.endsWith('/sw.js') || filePath.endsWith('/manus-routes.json') || filePath.endsWith('/manifest.webmanifest')) {
          response.setHeader('Cache-Control', 'no-cache');
        }
      },
    }));
    app.use((request, response, next) => {
      if (request.method !== 'GET' || request.path === '/api' || request.path.startsWith('/api/')) {
        next();
        return;
      }
      response.setHeader('Cache-Control', 'no-cache');
      response.sendFile(resolve(distDirectory, 'index.html'), (error) => {
        if (error) next(error);
      });
    });
  } else {
    const vite = await import('vite');
    const viteServer = await vite.createServer({
      configFile: resolve(projectRoot, 'vite.config.ts'),
      appType: 'spa',
      server: { middlewareMode: true, hmr: { server: httpServer } },
    });
    closeVite = () => viteServer.close();
    app.use(viteServer.middlewares);
  }

  app.use((error: unknown, _request: Request, response: Response, next: NextFunction) => {
    if (response.headersSent) {
      next(error);
      return;
    }
    console.error('Lapista request failed.');
    response.status(500).json({ error: 'server_error' });
  });

  const port = Number(process.env.PORT || 3000);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    await pool?.end();
    throw new Error('Invalid server port');
  }

  await new Promise<void>((resolveListen, rejectListen) => {
    httpServer.once('error', rejectListen);
    httpServer.listen(port, '0.0.0.0', () => resolveListen());
  });
  console.log(`Lapista service listening on ${port}`);

  const shutdown = () => {
    httpServer.close(() => {
      void closeVite?.();
      void pool?.end();
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

void startServer().catch(() => {
  console.error('Lapista service could not start.');
  process.exit(1);
});
