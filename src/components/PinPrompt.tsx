import { useState, type FormEvent } from 'react';
import { LockKeyhole } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { verifyProtectionPin } from '../lib/pinProtection';

interface PinPromptProps {
  open: boolean;
  onCancel: () => void;
  onVerified: () => void;
}

export function PinPrompt({ open, onCancel, onVerified }: PinPromptProps) {
  const { t } = useLanguage();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    const valid = await verifyProtectionPin(pin);
    setBusy(false);
    if (!valid) {
      setError(t('pinIncorrect'));
      setPin('');
      return;
    }
    setPin('');
    onVerified();
  };

  return (
    <div className="pin-overlay" role="presentation">
      <section className="pin-dialog" role="dialog" aria-modal="true" aria-labelledby="pin-prompt-title" dir="auto">
        <span className="pin-dialog-icon"><LockKeyhole size={22} /></span>
        <h2 id="pin-prompt-title">{t('pinEnterPrompt')}</h2>
        <p>{t('pinPromptDescription')}</p>
        <form onSubmit={(event) => { void handleSubmit(event); }}>
          <label className="field">
            <span>{t('pinCurrentValue')}</span>
            <input autoFocus type="password" inputMode="numeric" autoComplete="one-time-code" maxLength={8} pattern="[0-9]{4,8}" value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 8))} required />
          </label>
          {error && <p className="pin-error" role="alert">{error}</p>}
          <div className="pin-dialog-actions">
            <button type="button" className="button button-outline" onClick={onCancel} disabled={busy}>{t('pinClear')}</button>
            <button type="submit" className="button button-primary" disabled={busy || pin.length < 4}>{busy ? t('googleWorking') : t('pinSave')}</button>
          </div>
        </form>
      </section>
    </div>
  );
}
