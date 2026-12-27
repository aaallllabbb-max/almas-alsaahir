-- LAPISTA MySQL schema snapshot
-- These tables are created automatically by server/pushService.ts and
-- server/receiptSequence.ts. Crushing records themselves are stored in browser
-- localStorage and synchronized directly with the configured Google Sheet.
-- No credentials, VAPID keys, or invite codes belong in this file.

CREATE TABLE IF NOT EXISTS lapista_push_vapid (
  singleton_id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  public_key VARCHAR(128) NOT NULL,
  private_key VARCHAR(128) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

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
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS lapista_receipt_sequences (
  receipt_year SMALLINT UNSIGNED NOT NULL PRIMARY KEY,
  next_number INT UNSIGNED NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;
