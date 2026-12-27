import { useState, type FormEvent } from 'react';
import { LockKeyhole } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { clearProtectionPin, hasPinConfigured, isValidPinFormat, setProtectionPin, verifyProtectionPin } from '../lib/pinProtection';

export function PinSettingsPanel() {
  const { t } = useLanguage();
  const [enabled, setEnabled] = useState(hasPinConfigured);
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);

  const resetFields = () => {
    setCurrentPin('');
    setNewPin('');
    setConfirmation('');
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setFeedback('');
    if (enabled && !await verifyProtectionPin(currentPin)) {
      setError(t('pinIncorrect'));
      return;
    }
    if (!isValidPinFormat(newPin)) {
      setError(t('pinInvalid'));
      return;
    }
    if (newPin !== confirmation) {
      setError(t('pinMismatch'));
      return;
    }
    setBusy(true);
    try {
      await setProtectionPin(newPin);
      setEnabled(true);
      setFeedback(t(enabled ? 'pinChanged' : 'pinEnabled'));
      resetFields();
    } catch {
      setError(t('pinCryptoUnavailable'));
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    setError('');
    setFeedback('');
    if (!await verifyProtectionPin(currentPin)) {
      setError(t('pinIncorrect'));
      return;
    }
    clearProtectionPin();
    setEnabled(false);
    setFeedback(t('pinDisabled'));
    resetFields();
  };

  return (
    <section className="pin-settings-panel panel" aria-labelledby="pin-settings-title">
      <div className="pin-settings-heading">
        <span className="pin-settings-icon"><LockKeyhole size={18} /></span>
        <div>
          <h2 id="pin-settings-title">{t('pinSettings')}</h2>
          <p>{t('pinSettingsDescription')}</p>
        </div>
        <span className={`pin-state ${enabled ? 'is-enabled' : ''}`}>{t(enabled ? 'pinEnabled' : 'pinDisabled')}</span>
      </div>
      <form className="pin-settings-form" onSubmit={(event) => { void handleSave(event); }}>
        {enabled && <label className="field"><span>{t('pinCurrentValue')}</span><input type="password" inputMode="numeric" autoComplete="current-password" maxLength={8} value={currentPin} onChange={(event) => setCurrentPin(event.target.value.replace(/\D/g, '').slice(0, 8))} /></label>}
        <label className="field"><span>{t('pinNewValue')}</span><input type="password" inputMode="numeric" autoComplete="new-password" maxLength={8} value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, '').slice(0, 8))} /></label>
        <label className="field"><span>{t('pinConfirmValue')}</span><input type="password" inputMode="numeric" autoComplete="new-password" maxLength={8} value={confirmation} onChange={(event) => setConfirmation(event.target.value.replace(/\D/g, '').slice(0, 8))} /></label>
        <div className="pin-settings-actions">
          <button type="submit" className="button button-primary" disabled={busy}>{busy ? t('googleWorking') : t(enabled ? 'pinChange' : 'pinSet')}</button>
          {enabled && <button type="button" className="button button-outline" onClick={() => { void handleDisable(); }} disabled={busy || !currentPin}>{t('pinDisable')}</button>}
        </div>
      </form>
      {error && <p className="pin-error" role="alert">{error}</p>}
      {feedback && <p className="pin-success" role="status">{feedback}</p>}
    </section>
  );
}
