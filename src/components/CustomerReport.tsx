import { Pencil, Printer } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { LAPISTA_LOGO_SRC } from '../lib/brand';
import { formatDate, formatNumber } from '../lib/format';
import { isDeliveryComplete } from '../lib/records';
import type { CrushingRecord } from '../types';

interface CustomerReportProps {
  customerName: string;
  records: CrushingRecord[];
  onEdit: (record: CrushingRecord) => void;
  onClear: () => void;
}

export function CustomerReport({ customerName, records, onEdit, onClear }: CustomerReportProps) {
  const { language, t } = useLanguage();
  const printReport = () => {
    document.body.classList.add('printing-customer-report');
    const cleanup = () => document.body.classList.remove('printing-customer-report');
    window.addEventListener('afterprint', cleanup, { once: true });
    window.print();
    window.setTimeout(() => {
      window.removeEventListener('afterprint', cleanup);
      cleanup();
    }, 120_000);
  };
  const pendingCount = records.filter((record) => !isDeliveryComplete(record)).length;
  const crusherCount = new Set(records.map((record) => record.crusherNumber).filter((number): number is 1 | 2 | 3 => number !== null)).size;
  const orderedRecords = [...records].sort((a, b) =>
    b.crushingDate.localeCompare(a.crushingDate) || b.createdAt.localeCompare(a.createdAt),
  );

  return (
    <section className="customer-profile-report" aria-labelledby="customer-report-title">
      <header className="customer-report-header">
        <img className="customer-report-logo" src={LAPISTA_LOGO_SRC} alt="Lapista" />
        <div className="customer-report-title-copy">
          <span className="customer-report-kicker">{t('customerFile')}</span>
          <h3 id="customer-report-title">{customerName}</h3>
          <p>{t('customerFileHint')}</p>
        </div>
        <div className="customer-report-actions">
          <button type="button" className="button button-primary" onClick={printReport}><Printer size={16} /> {t('printCustomerReport')}</button>
          <button type="button" className="button button-outline" onClick={onClear}>{t('clearFilter')}</button>
        </div>
      </header>

      <div className="customer-summary-grid" aria-label={t('customerFile')}>
        <div className="customer-summary-card"><span>{t('customerOperationsCount')}</span><strong>{formatNumber(records.length, 0, language)}</strong></div>
        <div className="customer-summary-card"><span>{t('usedCrushers')}</span><strong>{formatNumber(crusherCount, 0, language)}</strong></div>
        <div className="customer-summary-card"><span>{t('pendingDeliveries')}</span><strong>{formatNumber(pendingCount, 0, language)}</strong></div>
        <div className="customer-summary-card"><span>{t('completedDeliveries')}</span><strong>{formatNumber(records.length - pendingCount, 0, language)}</strong></div>
      </div>

      <div className="customer-operations-heading"><h4>{t('customerOperations')}</h4><span>{formatNumber(orderedRecords.length, 0, language)}</span></div>
      <div className="customer-operations-list">
        {orderedRecords.map((record) => {
          const weights = record.weights
            .map((weight, index) => ({ weight, index }))
            .filter(({ weight }) => weight > 0);
          const notes = record.notes
            .map((note, index) => ({ note, index }))
            .filter(({ note }) => note.trim());

          return (
            <article className="customer-operation-card" key={record.id}>
              <header className="customer-operation-header">
                <div>
                  <span>{t('exportReceiptNumber')}: {record.receiptNumber ?? t('receiptNumberUnassigned')}</span>
                  <h5>{formatDate(record.crushingDate, language)} · {record.crusherNumber ? t(`crusher${record.crusherNumber}` as 'crusher1' | 'crusher2' | 'crusher3') : t('unassignedCrusher')} · {record.type}</h5>
                </div>
                <button type="button" className="button button-outline customer-edit-button" onClick={() => onEdit(record)}><Pencil size={15} /> {t('edit')}</button>
              </header>

              <dl className="customer-operation-details">
                <div><dt>{t('deliveryStatus')}</dt><dd><span className={`delivery-status-badge ${isDeliveryComplete(record) ? 'is-complete' : 'is-pending'}`}>{isDeliveryComplete(record) ? t('deliveryCompleteStatus') : t('deliveryPendingStatus')}</span></dd></div>
                <div><dt>{t('quantity')}</dt><dd>{formatNumber(record.quantity, 8, language)} {t('quantityUnit')}</dd></div>
                <div><dt>{t('masterName')}</dt><dd>{record.masterName || '—'}</dd></div>
                <div><dt>{t('fullPulpWeight')}</dt><dd>{formatNumber(record.totalPulpWeight, 8, language)} {t('kg')}</dd></div>
                <div><dt>{t('wasteWeight')}</dt><dd>{formatNumber(record.wasteWeight, 8, language)} {t('kg')}</dd></div>
                <div><dt>{t('netPulpWeight')}</dt><dd>{formatNumber(record.netUsableWeight, 8, language)} {t('kg')}</dd></div>
                <div><dt>{t('deliveryDate')}</dt><dd>{record.deliveryDate ? formatDate(record.deliveryDate, language) : '—'}</dd></div>
                <div><dt>{t('deliveryTime')}</dt><dd>{record.deliveryTime || '—'}</dd></div>
                <div><dt>{t('receivedBy')}</dt><dd>{record.receivedBy || '—'}</dd></div>
              </dl>

              <div className="customer-operation-weights">
                <h6>{t('pulpUnits')}</h6>
                {weights.length ? (
                  <div className="customer-weight-list">
                    {weights.map(({ weight, index }) => (
                      <span key={index}><small>{t('pulpWeight')} {formatNumber(index + 1, 0, language)}</small><strong>{formatNumber(weight, 8, language)} {t('kg')}</strong></span>
                    ))}
                  </div>
                ) : <p>—</p>}
              </div>

              {notes.length > 0 && <div className="customer-operation-notes"><h6>{t('notes')}</h6><ul>{notes.map(({ note, index }) => <li key={index}><strong>{t('note', { number: index + 1 })}:</strong> {note}</li>)}</ul></div>}
            </article>
          );
        })}
      </div>
    </section>
  );
}
