import { useEffect, useState } from 'react';
import { Bell, BellOff, CheckCircle2, LoaderCircle } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import {
  disablePushNotifications,
  enablePushNotifications,
  loadPushInviteCode,
  readPushPanelStatus,
  type PushPanelStatus,
} from '../lib/pushNotifications';
import type { MessageKey } from '../lib/i18n';

interface PushNotificationsPanelProps {
  hasPending: boolean;
}

const STATUS_KEYS: Record<PushPanelStatus, MessageKey> = {
  checking: 'pushNotificationsChecking',
  disabled: 'pushNotificationsDisabled',
  enabled: 'pushNotificationsEnabled',
  unsupported: 'pushNotificationsUnsupported',
  denied: 'pushNotificationsDenied',
  'standalone-required': 'pushNotificationsStandaloneRequired',
  error: 'pushNotificationsError',
};

const INITIAL_NOTICE_KEYS: Record<'sent' | 'failed', MessageKey> = {
  sent: 'pushInitialNoticeSent',
  failed: 'pushInitialNoticeFailed',
};

export function PushNotificationsPanel({ hasPending }: PushNotificationsPanelProps) {
  const { language, t } = useLanguage();
  const [status, setStatus] = useState<PushPanelStatus>('checking');
  const [busy, setBusy] = useState(false);
  const [initialNoticeFeedback, setInitialNoticeFeedback] = useState<'sent' | 'failed' | null>(null);
  const [inviteCode, setInviteCode] = useState(loadPushInviteCode);
  const [savedInviteCode, setSavedInviteCode] = useState(loadPushInviteCode);
  const [requestError, setRequestError] = useState<MessageKey | null>(null);

  useEffect(() => {
    let active = true;
    void readPushPanelStatus().then((nextStatus) => {
      if (active) setStatus(nextStatus);
    });
    return () => { active = false; };
  }, []);

  const handleToggle = async () => {
    setBusy(true);
    setRequestError(null);
    try {
      const inviteChanged = inviteCode.trim() !== savedInviteCode;
      if (status === 'enabled' && (!inviteChanged || !inviteCode.trim())) {
        await disablePushNotifications();
        setStatus('disabled');
        setInitialNoticeFeedback(null);
      } else {
        const result = await enablePushNotifications(language, hasPending, inviteCode);
        setStatus(result.status);
        if (result.status === 'enabled') setSavedInviteCode(inviteCode.trim());
        setInitialNoticeFeedback(result.initialNoticeSent === null
          ? null
          : result.initialNoticeSent ? 'sent' : 'failed');
      }
    } catch (error) {
      setStatus('error');
      setInitialNoticeFeedback(null);
      const reason = error instanceof Error ? error.message : '';
      setRequestError(reason === 'invite_code_required'
        ? 'pushInviteCodeRequired'
        : reason === 'invalid_invite_code'
          ? 'pushInviteCodeInvalid'
          : reason === 'push_not_configured' || reason === 'push_unavailable' || reason === 'push_database_unavailable'
            ? 'pushServerNotConfigured'
            : null);
    } finally {
      setBusy(false);
    }
  };

  const showAction = status === 'disabled' || status === 'enabled' || status === 'error';
  const inviteChanged = inviteCode.trim() !== savedInviteCode;
  const updatingInvite = status === 'enabled' && inviteChanged && Boolean(inviteCode.trim());
  const actionLabel = updatingInvite
    ? t('pushNotificationsUpdateInvite')
    : status === 'enabled' ? t('pushNotificationsDisable') : t('pushNotificationsEnable');

  return (
    <section className="push-notifications-panel" aria-labelledby="push-notifications-title">
      <div className="push-panel-copy">
        <div className="section-kicker"><span className="welcome-line" /> {t('deliveryStatus')}</div>
        <h2 id="push-notifications-title">{t('pushNotificationsTitle')}</h2>
        <p>{t('pushNotificationsDescription')}</p>
      </div>
      <div className="push-panel-controls">
        <label className="field push-invite-field">
          <span>{t('pushInviteCode')}</span>
          <input type="password" autoComplete="off" value={inviteCode} onChange={(event) => setInviteCode(event.target.value)} aria-label={t('pushInviteCode')} />
        </label>
        <p className="push-invite-note">{t('pushInviteInfo')}</p>
        <p className="push-invite-note">{t('pushAllDevicesInfo')}</p>
        <div className={`push-notification-status push-status-${status}`} role="status" aria-live="polite">
          {status === 'checking' || busy
            ? <LoaderCircle size={18} className="push-spinner" />
            : status === 'enabled'
              ? <CheckCircle2 size={18} />
              : <Bell size={18} />}
          <span>{t(STATUS_KEYS[status])}</span>
        </div>
        {showAction && (
          <button type="button" className={`button ${status === 'enabled' && !updatingInvite ? 'button-secondary' : 'button-primary'}`} onClick={() => { void handleToggle(); }} disabled={busy}>
            {status === 'enabled' && !updatingInvite ? <BellOff size={17} /> : <Bell size={17} />}
            {busy ? t('pushNotificationsChecking') : actionLabel}
          </button>
        )}
        {initialNoticeFeedback && (
          <p className={`push-initial-feedback push-initial-${initialNoticeFeedback}`} role="status">
            {t(INITIAL_NOTICE_KEYS[initialNoticeFeedback])}
          </p>
        )}
        {requestError && <p className="push-initial-feedback push-initial-failed" role="alert">{t(requestError)}</p>}
      </div>
    </section>
  );
}
