import { createHash } from 'node:crypto';
import { createPool, type Pool, type RowDataPacket } from 'mysql2/promise';
import webPush from 'web-push';

export type PushLanguage = 'ar' | 'tr';

export interface PushSubscriptionPayload {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

interface VapidRow extends RowDataPacket {
  public_key: string;
  private_key: string;
}

interface SubscriptionRow extends RowDataPacket {
  endpoint_hash: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  last_event_id: string | null;
}

interface SubscriptionCountRow extends RowDataPacket {
  total: number | string;
}

export class PushSubscriptionCapacityError extends Error {
  constructor() {
    super('Push subscription capacity reached');
    this.name = 'PushSubscriptionCapacityError';
  }
}

const MAX_PUSH_SUBSCRIPTIONS = 100;

export function createLapistaPool(databaseUrl: string): Pool {
  const parsed = new URL(databaseUrl);
  if (parsed.protocol !== 'mysql:') throw new Error('Unsupported database protocol');
  const tlsEnabled = process.env.LAPISTA_MYSQL_TLS?.trim().toLowerCase() !== 'false';

  return createPool({
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 3306,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: decodeURIComponent(parsed.pathname.replace(/^\/+/, '')),
    ...(tlsEnabled ? { ssl: { rejectUnauthorized: true } } : {}),
    waitForConnections: true,
    connectionLimit: 5,
    queueLimit: 0,
    connectTimeout: 10_000,
    enableKeepAlive: true,
  });
}

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function isAllowedPushEndpoint(endpoint: string): boolean {
  try {
    if (endpoint.length > 2048) return false;
    const url = new URL(endpoint);
    return url.protocol === 'https:'
      && !url.username
      && !url.password
      && !url.port
      && [
        'fcm.googleapis.com',
        'fcmregistrations.googleapis.com',
        'web.push.apple.com',
        'push.services.mozilla.com',
        'updates.push.services.mozilla.com',
      ].includes(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function getPushStatusCode(error: unknown): number | null {
  if (typeof error !== 'object' || error === null || !('statusCode' in error)) return null;
  const statusCode = Number((error as { statusCode?: unknown }).statusCode);
  return Number.isFinite(statusCode) ? statusCode : null;
}

export class LapistaPushService {
  private publicKey = '';
  private readonly sendTimes = new Map<string, number[]>();

  constructor(
    private readonly pool: Pool,
    private readonly subject: string,
  ) {}

  async initialize(): Promise<void> {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS lapista_push_vapid (
        singleton_id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
        public_key VARCHAR(128) NOT NULL,
        private_key VARCHAR(128) NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS lapista_push_subscriptions (
        endpoint_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
        device_token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
        endpoint TEXT NOT NULL,
        p256dh VARCHAR(512) NOT NULL,
        auth VARCHAR(512) NOT NULL,
        last_event_id VARCHAR(191) NULL,
        last_event_at DATETIME NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_lapista_push_device (device_token_hash)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    const generatedKeys = webPush.generateVAPIDKeys();
    await this.pool.execute(
      'INSERT IGNORE INTO lapista_push_vapid (singleton_id, public_key, private_key) VALUES (1, ?, ?)',
      [generatedKeys.publicKey, generatedKeys.privateKey],
    );

    const [rows] = await this.pool.query<VapidRow[]>(
      'SELECT public_key, private_key FROM lapista_push_vapid WHERE singleton_id = 1 LIMIT 1',
    );
    const storedKeys = rows[0];
    if (!storedKeys?.public_key || !storedKeys.private_key) throw new Error('Push keys are unavailable');

    this.publicKey = storedKeys.public_key;
    webPush.setVapidDetails(this.subject, storedKeys.public_key, storedKeys.private_key);
  }

  getPublicKey(): string {
    return this.publicKey;
  }

  async saveSubscription(deviceToken: string, subscription: PushSubscriptionPayload): Promise<void> {
    const endpoint = subscription.endpoint.trim();
    const p256dh = subscription.keys.p256dh.trim();
    const auth = subscription.keys.auth.trim();
    if (!isAllowedPushEndpoint(endpoint)
      || !/^[A-Za-z0-9_-]{40,256}$/.test(p256dh)
      || !/^[A-Za-z0-9_-]{16,128}$/.test(auth)) {
      throw new Error('Invalid push subscription');
    }

    const tokenHash = sha256(deviceToken);
    const endpointHash = sha256(endpoint);
    const connection = await this.pool.getConnection();
    try {
      await connection.beginTransaction();
      const [lockRows] = await connection.execute<RowDataPacket[]>(
        'SELECT singleton_id FROM lapista_push_vapid WHERE singleton_id = 1 FOR UPDATE',
      );
      if (!lockRows.length) throw new Error('Push storage is unavailable');
      const [existingRows] = await connection.execute<RowDataPacket[]>(
        `SELECT endpoint_hash FROM lapista_push_subscriptions
         WHERE endpoint_hash = ? OR device_token_hash = ? LIMIT 1`,
        [endpointHash, tokenHash],
      );
      if (!existingRows.length) {
        const [countRows] = await connection.query<SubscriptionCountRow[]>(
          'SELECT COUNT(*) AS total FROM lapista_push_subscriptions',
        );
        if (Number(countRows[0]?.total ?? 0) >= MAX_PUSH_SUBSCRIPTIONS) {
          throw new PushSubscriptionCapacityError();
        }
      }
      await connection.execute(
        'DELETE FROM lapista_push_subscriptions WHERE device_token_hash = ? AND endpoint_hash <> ?',
        [tokenHash, endpointHash],
      );
      await connection.execute(
        `INSERT INTO lapista_push_subscriptions
          (endpoint_hash, device_token_hash, endpoint, p256dh, auth, last_event_id, last_event_at)
         VALUES (?, ?, ?, ?, ?, NULL, NULL)
         ON DUPLICATE KEY UPDATE
          device_token_hash = VALUES(device_token_hash), endpoint = VALUES(endpoint),
          p256dh = VALUES(p256dh), auth = VALUES(auth), last_event_id = NULL, last_event_at = NULL`,
        [endpointHash, tokenHash, endpoint, p256dh, auth],
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  async removeDeviceSubscriptions(deviceToken: string): Promise<void> {
    await this.pool.execute(
      'DELETE FROM lapista_push_subscriptions WHERE device_token_hash = ?',
      [sha256(deviceToken)],
    );
  }

  async sendPendingNotice(deviceToken: string, eventId: string, language: PushLanguage): Promise<{ sent: number; rateLimited: boolean }> {
    const tokenHash = sha256(deviceToken);
    const now = Date.now();
    const recent = (this.sendTimes.get(tokenHash) ?? []).filter((time) => now - time < 60_000);
    if (recent.length >= 6) {
      this.sendTimes.set(tokenHash, recent);
      return { sent: 0, rateLimited: true };
    }

    const [rows] = await this.pool.execute<SubscriptionRow[]>(
      `SELECT endpoint_hash, endpoint, p256dh, auth, last_event_id
       FROM lapista_push_subscriptions`,
    );
    if (!rows.length) return { sent: 0, rateLimited: false };

    const payload = JSON.stringify({
      title: language === 'tr' ? 'Lapista — Bekleyen hesap' : 'Lapista — ذمّة معلّقة',
      body: language === 'tr'
        ? 'Bekleyen bir hesap var. Devam etmek için kayıtları açın.'
        : 'لديك ذمّة معلّقة؛ افتح سجل العمليات للمتابعة.',
      url: '/?delivery=pending',
      tag: 'lapista-pending-delivery',
      icon: '/icons/lapista-logo-v1.png',
    });

    let sent = 0;
    for (const row of rows) {
      if (row.last_event_id === eventId) continue;
      const [claim] = await this.pool.execute(
        `UPDATE lapista_push_subscriptions
         SET last_event_id = ?, last_event_at = UTC_TIMESTAMP()
         WHERE endpoint_hash = ? AND (last_event_id IS NULL OR last_event_id <> ?)`,
        [eventId, row.endpoint_hash, eventId],
      );
      if ((claim as { affectedRows?: number }).affectedRows !== 1) continue;
      const subscription = { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } };
      try {
        await webPush.sendNotification(subscription, payload, { TTL: 3600, urgency: 'high' });
        sent += 1;
      } catch (error) {
        const statusCode = getPushStatusCode(error);
        if (statusCode === 404 || statusCode === 410) {
          await this.pool.execute(
            'DELETE FROM lapista_push_subscriptions WHERE endpoint_hash = ?',
            [row.endpoint_hash],
          );
          continue;
        }
        await this.pool.execute(
          'UPDATE lapista_push_subscriptions SET last_event_id = ?, last_event_at = NULL WHERE endpoint_hash = ? AND last_event_id = ?',
          [row.last_event_id, row.endpoint_hash, eventId],
        );
        throw error;
      }
    }

    if (sent > 0) this.sendTimes.set(tokenHash, [...recent, now]);
    return { sent, rateLimited: false };
  }
}
