import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Activity,
  ArrowUpLeft,
  ArrowUpRight,
  Boxes,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock3,
  LayoutDashboard,
  Plus,
  ShieldCheck,
  UsersRound,
  WifiOff,
} from 'lucide-react';
import { CrushingForm } from './components/CrushingForm';
import { GoogleSheetsPanel, type GoogleSyncStatus } from './components/GoogleSheetsPanel';
import { PushNotificationsPanel } from './components/PushNotificationsPanel';
import { PinPrompt } from './components/PinPrompt';
import { PinSettingsPanel } from './components/PinSettingsPanel';
import { ReceiptDialog } from './components/ReceiptDialog';
import { RecordsPanel } from './components/RecordsPanel';
import { LAPISTA_LOGO_SRC } from './lib/brand';
import { useLanguage } from './lib/LanguageContext';
import { formatDate, formatNumber, todayISO } from './lib/format';
import {
  addGoogleDeletedId,
  addGoogleRestoredId,
  clearGoogleAccessToken,
  getGoogleDeletedIds,
  getGoogleRestoredIds,
  hasValidGoogleAccessToken,
  loadGoogleClientId,
  requestGoogleAccessToken,
  saveGoogleClientId,
  synchronizeGoogleRecords,
  GoogleSheetsError,
  type GoogleSyncErrorCode,
} from './lib/googleSheets';
import type { MessageKey } from './lib/i18n';
import { getLastGoogleSyncAt, getUnsavedRecordCount, importRecordsFromFile, isDeliveryComplete, loadRecords, RecordsImportError, saveGoogleSyncSnapshot, saveRecords } from './lib/records';
import { sendPendingPush } from './lib/pushNotifications';
import { registerOfflineServiceWorker } from './lib/offline';
import { takeReceiptNumber, ensureReceiptNumberPool } from './lib/receiptNumbers';
import { hasPinConfigured } from './lib/pinProtection';
import { nameIncludes, normalizeName } from './lib/nameNormalization';
import type { CrushingRecord } from './types';

function makeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `LP-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function usePhoneDate(): string {
  const [date, setDate] = useState(todayISO);
  useEffect(() => {
    const refresh = () => {
      const currentDate = todayISO();
      setDate((previous) => previous === currentDate ? previous : currentDate);
    };
    const interval = window.setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return date;
}

function StatCard({
  label,
  value,
  unit,
  hint,
  icon,
  tone,
  onClick,
  ariaLabel,
}: {
  label: string;
  value: string;
  unit?: string;
  hint: string;
  icon: ReactNode;
  tone: string;
  onClick?: () => void;
  ariaLabel?: string;
}) {
  const content = (
    <>
      <div className="stat-top"><span className={`stat-icon ${tone}`}>{icon}</span><span className="stat-hint"><span className="tiny-pulse" />{hint}</span></div>
      <div className="stat-value-row"><strong>{value}</strong>{unit && <span>{unit}</span>}</div>
      <div className="stat-label">{label}</div>
    </>
  );
  return onClick ? (
    <button type="button" className="stat-card stat-card-action" onClick={onClick} aria-label={ariaLabel ?? label}>
      {content}
    </button>
  ) : (
    <article className="stat-card">{content}</article>
  );
}

export default function App() {
  const { language, setLanguage, direction, t } = useLanguage();
  const [records, setRecords] = useState<CrushingRecord[]>(loadRecords);
  const recordsRef = useRef(records);
  const today = usePhoneDate();
  const [searchTerm, setSearchTerm] = useState('');
  const [filterDate, setFilterDate] = useState('');
  const [deliveryStatusFilter, setDeliveryStatusFilter] = useState<'all' | 'pending'>('all');
  const [editingRecord, setEditingRecord] = useState<CrushingRecord | null>(null);
  const [receiptRecord, setReceiptRecord] = useState<CrushingRecord | null>(null);
  const [toast, setToast] = useState('');
  const [undoDeleteId, setUndoDeleteId] = useState<string | null>(null);
  const [pinRequest, setPinRequest] = useState<{ action: 'edit' | 'delete'; record: CrushingRecord } | null>(null);
  const [isOnline, setIsOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [offlineReady, setOfflineReady] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState(getLastGoogleSyncAt);
  const [googleClientId, setGoogleClientId] = useState(loadGoogleClientId);
  const [googleStatus, setGoogleStatus] = useState<GoogleSyncStatus>('disconnected');
  const [googleErrorKey, setGoogleErrorKey] = useState<MessageKey | ''>('');
  const googleSyncQueue = useRef<Promise<void>>(Promise.resolve());
  const undoTimer = useRef<number | null>(null);
  useEffect(() => {
    let active = true;
    void ensureReceiptNumberPool();
    void registerOfflineServiceWorker().then((ready) => {
      if (active) setOfflineReady(ready);
    });
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      active = false;
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);
  useEffect(() => {
    recordsRef.current = records;
    try {
      saveRecords(records);
    } catch {
      setToast(t('localSaveError'));
    }
  }, [records, t]);

  const activeRecords = useMemo(() => records.filter((record) => !record.deletedAt), [records]);
  const customers = useMemo(() => {
    const unique = new Map<string, string>();
    for (const record of activeRecords) if (record.customerName.trim()) unique.set(normalizeName(record.customerName), unique.get(normalizeName(record.customerName)) ?? record.customerName.trim());
    return [...unique.values()].sort((a, b) => a.localeCompare(b, language));
  }, [activeRecords, language]);
  const masters = useMemo(() => {
    const unique = new Map<string, string>();
    for (const record of activeRecords) if (record.masterName.trim()) unique.set(normalizeName(record.masterName), unique.get(normalizeName(record.masterName)) ?? record.masterName.trim());
    return [...unique.values()].sort((a, b) => a.localeCompare(b, language));
  }, [activeRecords, language]);

  const normalizedSearch = normalizeName(searchTerm);
  const customerName = customers.find((name) => normalizeName(name) === normalizedSearch) ?? '';
  const customerRecords = useMemo(
    () => customerName ? activeRecords.filter((record) => normalizeName(record.customerName) === normalizeName(customerName)) : [],
    [activeRecords, customerName],
  );

  const filteredRecords = useMemo(() => {
    const query = normalizedSearch;
    const exactCustomerKey = normalizeName(customerName);
    return [...activeRecords]
      .filter((record) => {
        const matchesText = !query || (customerName
          ? normalizeName(record.customerName) === exactCustomerKey
          : nameIncludes(record.customerName, searchTerm) || nameIncludes(record.masterName, searchTerm) || nameIncludes(record.type, searchTerm) || (record.crusherNumber ? nameIncludes(t(`crusher${record.crusherNumber}` as 'crusher1' | 'crusher2' | 'crusher3'), searchTerm) : false));
        const matchesDate = Boolean(customerName) || !filterDate || record.crushingDate === filterDate;
        const matchesDeliveryStatus = deliveryStatusFilter === 'all' || !isDeliveryComplete(record);
        return matchesText && matchesDate && matchesDeliveryStatus;
      })
      .sort((a, b) => b.crushingDate.localeCompare(a.crushingDate) || b.createdAt.localeCompare(a.createdAt));
  }, [activeRecords, normalizedSearch, searchTerm, filterDate, language, customerName, deliveryStatusFilter]);

  const todayRecords = activeRecords.filter((record) => record.crushingDate === today);
  const pendingDeliveryCount = activeRecords.filter((record) => !isDeliveryComplete(record)).length;
  const activeCrusherCount = new Set(todayRecords.map((record) => record.crusherNumber).filter((number): number is 1 | 2 | 3 => number !== null)).size;

  const flash = (message: string, duration = 3800) => {
    setToast(message);
    window.setTimeout(() => setToast(''), duration);
  };

  const replaceRecords = (next: CrushingRecord[]) => {
    recordsRef.current = next;
    setRecords(next);
  };

  const googleErrorKeys: Record<GoogleSyncErrorCode, MessageKey> = {
    client_id_required: 'googleClientIdRequired',
    invalid_client_id: 'googleInvalidClientId',
    auth_failed: 'googleAuthFailed',
    token_expired: 'googleTokenExpired',
    api_error: 'googleApiError',
    network_error: 'googleNetworkError',
  };

  const runGoogleSync = (mode: 'manual' | 'automatic' | 'local' = 'automatic') => {
    if (!navigator.onLine) {
      setIsOnline(false);
      return Promise.resolve();
    }
    const syncTask = async () => {
      setGoogleErrorKey('');
      setGoogleStatus('syncing');
      try {
        const result = await synchronizeGoogleRecords(recordsRef.current, getGoogleDeletedIds(), getGoogleRestoredIds());
        const merged = new Map(result.records.map((record) => [record.id, record]));
        for (const localRecord of recordsRef.current) {
          const syncedRecord = merged.get(localRecord.id);
          const localTime = Math.max(Date.parse(localRecord.updatedAt || localRecord.createdAt) || 0, Date.parse(localRecord.deletedAt ?? '') || 0);
          const syncedTime = syncedRecord ? Math.max(Date.parse(syncedRecord.updatedAt || syncedRecord.createdAt) || 0, Date.parse(syncedRecord.deletedAt ?? '') || 0) : 0;
          if (!syncedRecord || localTime > syncedTime) merged.set(localRecord.id, localRecord);
        }
        const syncedRecords = [...merged.values()];
        replaceRecords(syncedRecords);
        saveGoogleSyncSnapshot(syncedRecords);
        setLastSyncedAt(getLastGoogleSyncAt());
        setGoogleStatus('connected');
        setGoogleErrorKey('');
        if (result.incomingChanges > 0) flash(t('googleIncomingChanges', { count: result.incomingChanges }));
        else if (mode === 'manual') flash(t('googleSyncSuccess'));
      } catch (error) {
        const code = error instanceof GoogleSheetsError ? error.code : 'api_error';
        setGoogleStatus('error');
        setGoogleErrorKey(googleErrorKeys[code]);
      }
    };

    googleSyncQueue.current = googleSyncQueue.current.then(syncTask, syncTask);
    return googleSyncQueue.current;
  };

  useEffect(() => {
    const syncWhenActive = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      if (!hasValidGoogleAccessToken()) {
        if (googleStatus === 'connected') {
          setGoogleStatus('error');
          setGoogleErrorKey('googleTokenExpired');
        }
        return;
      }
      if (googleStatus === 'connected' || (googleStatus === 'error' && googleErrorKey === 'googleNetworkError')) {
        void runGoogleSync('automatic');
      }
    };
    const onOnline = () => {
      if (!hasValidGoogleAccessToken()) return;
      setGoogleStatus('connected');
      void runGoogleSync('automatic');
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncWhenActive();
    };
    const interval = window.setInterval(syncWhenActive, 300_000);
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', syncWhenActive);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', syncWhenActive);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [googleStatus, googleErrorKey, language]);

  const handleGoogleConnect = async () => {
    const clientId = googleClientId.trim();
    if (!clientId) {
      setGoogleStatus('error');
      setGoogleErrorKey('googleClientIdRequired');
      return;
    }
    if (clientId !== loadGoogleClientId()) clearGoogleAccessToken();
    setGoogleClientId(clientId);
    saveGoogleClientId(clientId);
    setGoogleStatus('connecting');
    setGoogleErrorKey('');
    try {
      await requestGoogleAccessToken(clientId);
      await runGoogleSync('manual');
    } catch (error) {
      const code = error instanceof GoogleSheetsError ? error.code : 'auth_failed';
      setGoogleStatus('error');
      setGoogleErrorKey(googleErrorKeys[code]);
    }
  };

  const handleGoogleClientIdChange = (value: string) => {
    if (value.trim() !== googleClientId.trim()) {
      clearGoogleAccessToken();
      setGoogleStatus('disconnected');
      setGoogleErrorKey('');
    }
    setGoogleClientId(value);
  };

  const handleGoogleDisconnect = () => {
    clearGoogleAccessToken();
    setGoogleStatus('disconnected');
    setGoogleErrorKey('');
  };

  const handleRecordSearch = (value: string) => {
    setSearchTerm(value);
    const query = normalizeName(value);
    if (customers.some((name) => normalizeName(name) === query)) setFilterDate('');
  };

  const handleSave = (data: Omit<CrushingRecord, 'id' | 'createdAt'>, id?: string) => {
    const now = new Date().toISOString();
    let nextRecords: CrushingRecord[];
    let savedRecord: CrushingRecord;
    let shouldSendPendingNotice = false;
    if (id) {
      const existingRecord = recordsRef.current.find((record) => record.id === id);
      savedRecord = { ...data, id, createdAt: existingRecord?.createdAt ?? now, updatedAt: now, ...(existingRecord?.receiptNumber ? { receiptNumber: existingRecord.receiptNumber } : {}) };
      nextRecords = existingRecord
        ? recordsRef.current.map((record) => record.id === id ? savedRecord : record)
        : [savedRecord, ...recordsRef.current];
      shouldSendPendingNotice = !isDeliveryComplete(savedRecord)
        && (!existingRecord || isDeliveryComplete(existingRecord));
      setEditingRecord(null);
      flash(t('editSuccess'));
    } else {
      savedRecord = { ...data, id: makeId(), createdAt: now, updatedAt: now };
      nextRecords = [savedRecord, ...recordsRef.current];
      shouldSendPendingNotice = !isDeliveryComplete(savedRecord);
      flash(t('saveSuccess'));
    }
    replaceRecords(nextRecords);
    if (hasValidGoogleAccessToken()) void runGoogleSync('local');
    if (!id) {
      const recordId = savedRecord.id;
      void takeReceiptNumber(Number(savedRecord.crushingDate.slice(0, 4))).then((receiptNumber) => {
        const current = recordsRef.current.find((record) => record.id === recordId);
        if (!receiptNumber) {
          if (current) flash(t('receiptNumberUnavailable'));
          return;
        }
        if (!current || current.receiptNumber) return;
        const numberedRecord = { ...current, receiptNumber, updatedAt: new Date().toISOString() };
        replaceRecords(recordsRef.current.map((record) => record.id === recordId ? numberedRecord : record));
        if (hasValidGoogleAccessToken()) void runGoogleSync('local');
      }).catch(() => flash(t('receiptNumberUnavailable')));
    }
    if (shouldSendPendingNotice) {
      void sendPendingPush(crypto.randomUUID(), language).catch(() => false);
    }
  };

  const performDelete = (record: CrushingRecord) => {
    const approved = window.confirm(t('deleteConfirm', {
      customer: record.customerName,
      date: formatDate(record.crushingDate, language),
    }));
    if (!approved) return;
    addGoogleDeletedId(record.id);
    const deletedAt = new Date().toISOString();
    replaceRecords(recordsRef.current.map((item) => item.id === record.id ? { ...item, deletedAt } : item));
    if (editingRecord?.id === record.id) setEditingRecord(null);
    if (undoTimer.current !== null) window.clearTimeout(undoTimer.current);
    setUndoDeleteId(record.id);
    flash(t('deleteUndoSuccess'), 8000);
    undoTimer.current = window.setTimeout(() => {
      setUndoDeleteId(null);
      undoTimer.current = null;
    }, 8000);
    if (hasValidGoogleAccessToken()) void runGoogleSync('local');
  };

  const executeRecordAction = (action: 'edit' | 'delete', record: CrushingRecord) => {
    if (action === 'edit') {
      setEditingRecord(record);
      navigateTo('new-record');
    } else {
      performDelete(record);
    }
  };

  const requestRecordAction = (action: 'edit' | 'delete', record: CrushingRecord) => {
    if (hasPinConfigured()) {
      setPinRequest({ action, record });
      return;
    }
    executeRecordAction(action, record);
  };

  const handleUndoDelete = () => {
    if (!undoDeleteId) return;
    const deletedRecord = recordsRef.current.find((record) => record.id === undoDeleteId);
    if (!deletedRecord?.deletedAt) return;
    addGoogleRestoredId(deletedRecord.id);
    const restoredRecord = { ...deletedRecord, updatedAt: new Date().toISOString() };
    delete restoredRecord.deletedAt;
    replaceRecords(recordsRef.current.map((record) => record.id === restoredRecord.id ? restoredRecord : record));
    if (undoTimer.current !== null) window.clearTimeout(undoTimer.current);
    undoTimer.current = null;
    setUndoDeleteId(null);
    setToast('');
    flash(t('editSuccess'));
    if (hasValidGoogleAccessToken()) void runGoogleSync('local');
  };

  const handleImport = async (file: File) => {
    try {
      const result = await importRecordsFromFile(file, recordsRef.current);
      if (result.addedCount) replaceRecords([...result.records, ...recordsRef.current]);
      flash(t('importSummary', { added: result.addedCount, duplicates: result.duplicateCount, invalid: result.invalidCount }));
      if (result.addedCount && hasValidGoogleAccessToken()) void runGoogleSync('local');
    } catch (error) {
      flash(error instanceof RecordsImportError && error.code === 'file_too_large' ? t('importTooLarge') : t('importInvalidFile'));
    }
  };

  const navigateTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get('delivery') !== 'pending') return;
    setDeliveryStatusFilter('pending');
    url.searchParams.delete('delivery');
    window.history.replaceState(null, '', `${url.pathname}${url.hash}`);
    window.requestAnimationFrame(() => navigateTo('records'));
  }, []);

  const handleShowPendingDeliveries = () => {
    setSearchTerm('');
    setFilterDate('');
    setDeliveryStatusFilter('pending');
    navigateTo('records');
  };

  const handleClearRecordFilters = () => {
    setSearchTerm('');
    setFilterDate('');
    setDeliveryStatusFilter('all');
  };

  const formattedToday = new Intl.DateTimeFormat(language === 'ar' ? 'ar' : 'tr-TR', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date());
  const formattedLastSync = lastSyncedAt ? new Date(lastSyncedAt).toLocaleString(language === 'ar' ? 'ar' : 'tr-TR') : '';
  const DirectionArrow = language === 'ar' ? ArrowUpLeft : ArrowUpRight;

  return (
    <div className="app-shell" dir={direction}>
      <aside className="sidebar">
        <a className="brand-lockup" href="#top" aria-label={`Lapista - ${t('dashboard')}`}>
          <img src={LAPISTA_LOGO_SRC} alt="" className="brand-mark" />
          <span className="brand-text"><small>{t('brandSubtitle')}</small></span>
        </a>
        <div className="sidebar-divider" />
        <div className="nav-caption">{t('workspace')}</div>
        <nav className="sidebar-nav" aria-label={t('mainNavigation')}>
          <button type="button" className="sidebar-link active" onClick={() => navigateTo('top')}><LayoutDashboard size={18} /><span>{t('dashboard')}</span><span className="nav-current" /></button>
          <button type="button" className="sidebar-link" onClick={() => navigateTo('new-record')}><Plus size={18} /><span>{t('newOperation')}</span></button>
          <button type="button" className="sidebar-link" onClick={() => navigateTo('records')}><ClipboardList size={18} /><span>{t('records')}</span><span className="nav-count">{formatNumber(activeRecords.length, 8, language)}</span></button>
        </nav>
        <div className="sidebar-spacer" />
        <div className="sidebar-operation-card">
          <div className="operation-card-icon"><Activity size={17} /></div>
          <strong>{t('slogan')}</strong>
          <p>{t('sloganBody')}</p>
          <span className="operation-card-line"><i /></span>
        </div>
        <div className="sidebar-footer"><span className="connection-dot" /> {t('systemReady')} <span className="version-label">v1.0</span></div>
      </aside>

      <main className="main-area" id="top">
        <header className="topbar">
          <div className="mobile-brand"><img src={LAPISTA_LOGO_SRC} alt="Lapista" /></div>
          <div className="breadcrumb"><span>{t('workspace')}</span><span className="breadcrumb-separator">/</span><strong>{t('systemTitle')}</strong></div>
          <div className="topbar-controls">
            <div className="language-toggle" role="group" aria-label={t('language')}>
              <button type="button" className={language === 'ar' ? 'language-option selected' : 'language-option'} aria-pressed={language === 'ar'} onClick={() => setLanguage('ar')}>{t('arabic')}</button>
              <button type="button" className={language === 'tr' ? 'language-option selected' : 'language-option'} aria-pressed={language === 'tr'} onClick={() => setLanguage('tr')}>{t('turkish')}</button>
            </div>
            <div className="topbar-date"><CalendarDays size={16} /><span>{formattedToday}</span><span className="topbar-divider" /><span className={isOnline ? 'live-status' : 'live-status is-offline'}><i /> {isOnline ? t('live') : t('offlineStatusLabel')}</span></div>
          </div>
        </header>

        <div className="content-wrap">
          {!isOnline && (
            <section className="offline-banner" role="status" aria-live="polite">
              <WifiOff size={18} aria-hidden="true" />
              <div>
                <strong>{t('offlineBannerTitle')}</strong>
                <p>{offlineReady ? t('offlineBannerBody') : t('offlineNotReady')}</p>
              </div>
            </section>
          )}
          <section className="welcome-row">
            <div>
              <div className="welcome-eyebrow"><span className="welcome-line" /> {t('operationsCenter')}</div>
              <h1>{language === 'ar' ? <>متابعة عمليات <span>التكسير واستلام اللب</span></> : <>Takip: <span>Kırma ve Posa Teslimatı</span></>}</h1>
              <p>{t('intro')}</p>
            </div>
            <button type="button" className="button button-primary welcome-action" onClick={() => navigateTo('new-record')}><Plus size={18} /> {t('addOperation')} <DirectionArrow size={15} /></button>
          </section>

          <section className="stats-grid" aria-label={t('todaySummary')}>
            <StatCard label={t('todayOperations')} value={formatNumber(todayRecords.length, 0, language)} unit={language === 'ar' ? 'عملية' : 'işlem'} hint={t('crushingToday')} icon={<Boxes size={19} />} tone="blue-tone" />
            <StatCard label={t('pendingDeliveries')} value={formatNumber(pendingDeliveryCount, 0, language)} unit={language === 'ar' ? 'عملية' : 'işlem'} hint={t('openPendingDeliveries')} icon={<Clock3 size={19} />} tone="amber-tone" onClick={handleShowPendingDeliveries} ariaLabel={t('openPendingDeliveries')} />
            <StatCard label={t('activeCrushersToday')} value={formatNumber(activeCrusherCount, 0, language)} unit={language === 'ar' ? 'كسارات' : 'kırıcı'} hint={t('crushingToday')} icon={<Activity size={19} />} tone="mint-tone" />
            <StatCard label={t('registeredCustomers')} value={formatNumber(customers.length, 0, language)} unit={language === 'ar' ? 'زبون' : 'müşteri'} hint={t('inLapista')} icon={<UsersRound size={19} />} tone="amber-tone" />
          </section>

          <CrushingForm
            customers={customers}
            masters={masters}
            initialRecord={editingRecord}
            onSave={handleSave}
            onCancelEdit={() => setEditingRecord(null)}
          />

          <RecordsPanel
            records={filteredRecords}
            totalCount={activeRecords.length}
            deliveryStatusFilter={deliveryStatusFilter}
            customers={customers}
            masters={masters}
            customerName={customerName}
            customerRecords={customerRecords}
            searchTerm={searchTerm}
            onSearch={handleRecordSearch}
            onClearCustomer={handleClearRecordFilters}
            onClearFilters={handleClearRecordFilters}
            filterDate={filterDate}
            onFilterDate={setFilterDate}
            onEdit={(record) => requestRecordAction('edit', record)}
            onReceipt={setReceiptRecord}
            onDelete={(record) => requestRecordAction('delete', record)}
            onImport={handleImport}
          />

          <PushNotificationsPanel hasPending={pendingDeliveryCount > 0} />
          <PinSettingsPanel />

          <GoogleSheetsPanel
            clientId={googleClientId}
            status={googleStatus}
            lastSyncedAt={formattedLastSync}
            unsavedCount={getUnsavedRecordCount(records)}
            errorMessage={googleErrorKey ? t(googleErrorKey) : undefined}
            onClientIdChange={handleGoogleClientIdChange}
            onConnect={handleGoogleConnect}
            onSync={() => { void runGoogleSync('manual'); }}
            onDisconnect={handleGoogleDisconnect}
          />

          <div className="local-storage-note"><ShieldCheck size={16} /><span>{t('savedOnDevice')}</span><span className="storage-note-divider" /><small>{googleStatus === 'connected' ? t('googleSyncSuccess') : googleClientId ? t('googleLocalPending') : t('storageLimit')}</small></div>

          <footer className="page-footer"><span>Lapista <b>·</b> {t('systemTitle')}</span><span><Clock3 size={13} /> {t('lastUpdated')}: {formattedToday}</span></footer>
        </div>
      </main>

      {receiptRecord && <ReceiptDialog record={receiptRecord} onClose={() => setReceiptRecord(null)} />}
      {pinRequest && <PinPrompt open onCancel={() => setPinRequest(null)} onVerified={() => { const pending = pinRequest; setPinRequest(null); executeRecordAction(pending.action, pending.record); }} />}
      {toast && <div className="toast-message" role="status"><CheckCircle2 size={17} /><span>{toast}</span>{undoDeleteId && <button type="button" className="toast-undo-button" onClick={handleUndoDelete}>{t('undoDelete')}</button>}</div>}
      <div className="sr-only" aria-live="polite">{activeRecords.length ? t('recordsCount', { count: formatNumber(activeRecords.length, 0, language) }) : t('noSavedRecords')}</div>
    </div>
  );
}
