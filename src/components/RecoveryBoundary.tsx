import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Download, RefreshCw, ShieldAlert } from 'lucide-react';
import { translate, type Language } from '../lib/i18n';

interface RecoveryBoundaryProps {
  children: ReactNode;
}

interface RecoveryBoundaryState {
  hasError: boolean;
}

const RECORDS_STORAGE_KEY = 'lapista:crushing-records:v1';

function activeLanguage(): Language {
  return typeof document !== 'undefined' && document.documentElement.lang.toLowerCase().startsWith('tr') ? 'tr' : 'ar';
}

function downloadRawBackup(): void {
  let raw = '[]';
  try {
    raw = localStorage.getItem(RECORDS_STORAGE_KEY) ?? '[]';
  } catch {
    raw = JSON.stringify({ error: 'Local browser storage is unavailable' });
  }

  let records: unknown = raw;
  try {
    records = JSON.parse(raw) as unknown;
  } catch {
    // Preserve the raw value in the backup so malformed data can still be recovered.
  }
  const backup = JSON.stringify({ application: 'Lapista', exportedAt: new Date().toISOString(), records }, null, 2);
  const url = URL.createObjectURL(new Blob([backup], { type: 'application/json;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `lapista-recovery-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export class RecoveryBoundary extends Component<RecoveryBoundaryProps, RecoveryBoundaryState> {
  state: RecoveryBoundaryState = { hasError: false };

  static getDerivedStateFromError(): RecoveryBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Lapista interface recovery boundary caught an error.', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    const language = activeLanguage();
    const direction = language === 'ar' ? 'rtl' : 'ltr';

    return (
      <main className="recovery-screen" dir={direction} lang={language}>
        <section className="recovery-card" role="alert">
          <span className="recovery-icon"><ShieldAlert size={30} /></span>
          <h1>{translate(language, 'recoveryTitle')}</h1>
          <p>{translate(language, 'recoveryBody')}</p>
          <div className="recovery-actions">
            <button type="button" className="button button-primary" onClick={downloadRawBackup}><Download size={17} />{translate(language, 'recoveryExport')}</button>
            <button type="button" className="button button-outline" onClick={() => window.location.reload()}><RefreshCw size={17} />{translate(language, 'recoveryReload')}</button>
          </div>
        </section>
      </main>
    );
  }
}
