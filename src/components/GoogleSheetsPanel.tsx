import { Cloud, ExternalLink, RefreshCw } from 'lucide-react';
import { LAPISTA_SPREADSHEET_URL } from '../lib/googleSheets';
import { useLanguage } from '../lib/LanguageContext';
import type { MessageKey } from '../lib/i18n';

export type GoogleSyncStatus = 'disconnected' | 'connecting' | 'syncing' | 'connected' | 'error';

interface GoogleSheetsPanelProps {
  clientId: string;
  status: GoogleSyncStatus;
  lastSyncedAt: string;
  unsavedCount: number;
  errorMessage?: string;
  onClientIdChange: (value: string) => void;
  onConnect: () => void;
  onSync: () => void;
  onDisconnect: () => void;
}

const statusKeys: Record<GoogleSyncStatus, MessageKey> = {
  disconnected: 'googleStatusDisconnected',
  connecting: 'googleStatusConnecting',
  syncing: 'googleStatusSyncing',
  connected: 'googleStatusConnected',
  error: 'googleStatusError',
};

export function GoogleSheetsPanel({
  clientId,
  status,
  lastSyncedAt,
  unsavedCount,
  errorMessage,
  onClientIdChange,
  onConnect,
  onSync,
  onDisconnect,
}: GoogleSheetsPanelProps) {
  const { t } = useLanguage();
  const busy = status === 'connecting' || status === 'syncing';
  const connected = status === 'connected';
  const claudeMode = Boolean((window as Window & { claude?: unknown }).claude);

  return (
    <section className="google-sync-panel panel" aria-labelledby="google-sync-title">
      <div className="google-sync-heading">
        <div className="google-sync-heading-main">
          <span className="google-sync-icon"><Cloud size={19} /></span>
          <div className="google-sync-title-copy">
            <div className="google-sync-title-line">
              <h2 id="google-sync-title">{t('googleSyncTitle')}</h2>
              <span className={`google-sync-status ${connected ? 'is-connected' : status === 'error' ? 'has-error' : ''}`}>
                <i />{t(statusKeys[status])}
              </span>
            </div>
            <p>{t('googleSyncDescription')}</p>
          </div>
        </div>
        <a className="button button-outline google-open-sheet" href={LAPISTA_SPREADSHEET_URL} target="_blank" rel="noopener noreferrer">
          {t('googleOpenSheet')}<ExternalLink size={15} />
        </a>
      </div>

      <div className="google-sync-body">
        <label className="field google-client-id-field">
          <span>{t('googleClientId')}</span>
          <input
            type="text"
            dir="ltr"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={clientId}
            onChange={(event) => onClientIdChange(event.target.value)}
            placeholder="000000000000-xxxxxxxx.apps.googleusercontent.com"
            aria-label={t('googleClientId')}
          />
        </label>

        <details className="google-sync-help">
          <summary>{t('googleSetupTitle')}</summary>
          <p>{t('googleSetupSteps')}</p>
          <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener noreferrer">
            {t('googleCloudConsole')}<ExternalLink size={13} />
          </a>
        </details>

        <div className="google-origin-note">
          <span>{t('googleAuthorizedOrigin')}</span>
          <code dir="ltr">{window.location.origin}</code>
        </div>
        <p className="google-consent-note">{t('googleConsentNote')}</p>
        <p className="google-consent-note">{t('googleDeleteBehavior')}</p>
        <div className="google-sync-metrics" aria-live="polite">
          <span><strong>{t('googleLastSync')}:</strong> {lastSyncedAt || t('googleNeverSynced')}</span>
          <span>{t('googleUnsavedCount', { count: unsavedCount })}</span>
        </div>
        <p className="google-sheet-warning" role="note">{t('googleSheetManualEditWarning')}</p>

        {errorMessage && <p className="google-sync-error" role="alert">{errorMessage}</p>}

        <div className="google-sync-actions">
          <button type="button" className="button button-primary" onClick={onConnect} disabled={busy}>
            <Cloud size={16} />{busy ? t('googleWorking') : t(claudeMode ? 'googleConnectAndSyncClaude' : 'googleConnectAndSync')}
          </button>
          <button type="button" className="button button-soft" onClick={onSync} disabled={!connected || busy}>
            <RefreshCw size={15} />{t('googleSyncNow')}
          </button>
          {connected && <button type="button" className="button button-outline" onClick={onDisconnect} disabled={busy}>{t('googleDisconnect')}</button>}
        </div>
      </div>
    </section>
  );
}
