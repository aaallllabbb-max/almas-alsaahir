import { useEffect, useRef, useState } from 'react';
import {
  CalendarDays,
  Download,
  FileSpreadsheet,
  FileText,
  Pencil,
  Printer,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { formatDate, formatNumber } from '../lib/format';
import { exportCsv, exportExcel, isDeliveryComplete } from '../lib/records';
import type { CrushingRecord } from '../types';
import { CustomerReport } from './CustomerReport';
import { CustomerCombobox } from './CustomerCombobox';

interface RecordsPanelProps {
  records: CrushingRecord[];
  totalCount: number;
  deliveryStatusFilter: 'all' | 'pending';
  customers: string[];
  masters: string[];
  customerName: string;
  customerRecords: CrushingRecord[];
  searchTerm: string;
  onSearch: (value: string) => void;
  onClearCustomer: () => void;
  onClearFilters: () => void;
  filterDate: string;
  onFilterDate: (value: string) => void;
  onEdit: (record: CrushingRecord) => void;
  onReceipt: (record: CrushingRecord) => void;
  onDelete: (record: CrushingRecord) => void;
  onImport: (file: File) => void;
}

export function RecordsPanel({
  records,
  totalCount,
  deliveryStatusFilter,
  customers,
  masters,
  customerName,
  customerRecords,
  searchTerm,
  onSearch,
  onClearCustomer,
  onClearFilters,
  filterDate,
  onFilterDate,
  onEdit,
  onReceipt,
  onDelete,
  onImport,
}: RecordsPanelProps) {
  const { language, t } = useLanguage();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [visibleLimit, setVisibleLimit] = useState(50);
  useEffect(() => setVisibleLimit(50), [searchTerm, filterDate, deliveryStatusFilter]);
  const searchOptions = [...new Set([...customers, ...masters, t('crusher1'), t('crusher2'), t('crusher3')])];
  const visibleRecords = records.slice(0, visibleLimit);

  const handleImportFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    if (file) onImport(file);
    event.currentTarget.value = '';
  };

  return (
    <section className="panel records-panel" id="records" aria-labelledby="records-title">
      <div className="records-heading">
        <div className="heading-copy">
          <div className="section-kicker"><span className="kicker-dot" /> {t('records')}</div>
          <h2 id="records-title">{t('recordsTitle')} <span className="record-count">{formatNumber(totalCount, 0, language)}</span></h2>
          <p>{t('recordsDescription')}</p>
        </div>
        <div className="export-actions">
          <input ref={fileInputRef} className="visually-hidden-file-input" type="file" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={handleImportFile} aria-label={t('importRecords')} />
          <button type="button" className="button button-outline export-button" onClick={() => fileInputRef.current?.click()} title={t('importRecords')}><Upload size={16} /> {t('importRecords')}</button>
          <button type="button" className="button button-outline export-button" disabled={!records.length} onClick={() => exportCsv(records, language)} title={t('exportCsv')}><FileText size={16} /> {t('exportCsv')}</button>
          <button type="button" className="button button-soft export-button" disabled={!records.length} onClick={() => { void exportExcel(records, language); }} title={t('exportExcel')}><FileSpreadsheet size={16} /> {t('exportExcel')}</button>
        </div>
      </div>

      <div className="records-toolbar">
        <div className="search-box"><Search size={17} /><CustomerCombobox id="lapista-record-customer-search" value={searchTerm} options={searchOptions} optionsLabel={t('searchSuggestionGroup')} placeholder={t('searchPlaceholder')} ariaLabel={t('searchRecords')} onChange={onSearch} /></div>
        <label className="date-filter"><CalendarDays size={16} /><span className="sr-only">{t('filterByDate')}</span><input type="date" value={filterDate} onChange={(event) => onFilterDate(event.target.value)} /></label>
        {deliveryStatusFilter === 'pending' && <span className="pending-filter-note" role="status">{t('pendingFilterActive')}</span>}
        {(searchTerm || filterDate || deliveryStatusFilter !== 'all') && <button className="clear-filter" type="button" onClick={onClearFilters}>{t('clearFilter')}</button>}
        <span className="filter-result">{t('resultCount', { count: formatNumber(records.length, 0, language), total: formatNumber(totalCount, 0, language) })}</span>
      </div>

      {customerName && customerRecords.length > 0 && <CustomerReport customerName={customerName} records={customerRecords} onEdit={onEdit} onClear={onClearCustomer} />}

      {records.length ? (
        <div className="table-scroll">
          <table className="records-table">
            <thead><tr><th>{t('columnDate')}</th><th>{t('columnCrusher')}</th><th>{t('columnCustomer')}</th><th>{t('columnCategory')}</th><th>{t('columnMasterName')}</th><th>{t('columnQuantity')}</th><th>{t('columnTotalWeight')}</th><th>{t('columnWaste')}</th><th>{t('columnNet')}</th><th>{t('columnDeliveryStatus')}</th><th>{t('columnDelivery')}</th><th>{t('columnReceivedBy')}</th><th>{t('columnActions')}</th></tr></thead>
            <tbody>
              {visibleRecords.map((record) => (
                <tr key={record.id}>
                  <td><span className="table-date">{formatDate(record.crushingDate, language)}</span></td>
                  <td><span className="crusher-badge">{record.crusherNumber ? t(`crusher${record.crusherNumber}` as 'crusher1' | 'crusher2' | 'crusher3') : t('unassignedCrusher')}</span></td>
                  <td><div className="customer-cell"><span className="customer-avatar">{record.customerName.trim().slice(0, 1) || 'ز'}</span><strong>{record.customerName}</strong></div></td>
                  <td><span className="type-badge">{record.type}</span></td>
                  <td>{record.masterName || '—'}</td>
                  <td>{formatNumber(record.quantity, 8, language)} <small>{t('quantityUnit')}</small></td>
                  <td><strong className="weight-number">{formatNumber(record.totalPulpWeight, 8, language)}</strong> <small>{t('kg')}</small></td>
                  <td>{formatNumber(record.wasteWeight, 8, language)} <small>{t('kg')}</small></td>
                  <td><strong className="net-number">{formatNumber(record.netUsableWeight, 8, language)}</strong> <small>{t('kg')}</small></td>
                  <td><span className={`delivery-status-badge ${isDeliveryComplete(record) ? 'is-complete' : 'is-pending'}`}>{isDeliveryComplete(record) ? t('deliveryCompleteStatus') : t('deliveryPendingStatus')}</span></td>
                  <td><span className="delivery-cell">{record.deliveryDate ? formatDate(record.deliveryDate, language) : '—'}{record.deliveryTime ? <small>{record.deliveryTime}</small> : null}</span></td>
                  <td>{record.receivedBy || '—'}</td>
                  <td><div className="row-actions">
                    <button className="icon-button" type="button" onClick={() => onReceipt(record)} aria-label={t('printReceipt')} title={t('printReceipt')}><Printer size={16} /></button>
                    <button className="icon-button" type="button" onClick={() => onEdit(record)} aria-label={t('edit')} title={t('edit')}><Pencil size={16} /></button>
                    <button className="icon-button danger-icon" type="button" onClick={() => onDelete(record)} aria-label={t('delete')} title={t('delete')}><Trash2 size={16} /></button>
                  </div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty-state">
          <div className="empty-icon"><Download size={23} /></div>
          <strong>{totalCount ? t('noMatchingResults') : t('noRecordsYet')}</strong>
          <p>{totalCount ? t('changeSearch') : t('saveFirstRecord')}</p>
        </div>
      )}
      {records.length > visibleRecords.length && (
        <div className="records-pagination">
          <span>{t('recordsShown', { shown: formatNumber(visibleRecords.length, 0, language), total: formatNumber(records.length, 0, language) })}</span>
          <button type="button" className="button button-soft" onClick={() => setVisibleLimit((limit) => limit + 50)}>{t('showMore')}</button>
        </div>
      )}
      <div className="records-footnote"><span><FileSpreadsheet size={14} /></span> {t('exportFootnote')}</div>
    </section>
  );
}
