import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Leaf,
  Plus,
  Save,
  Truck,
  UserRound,
  Weight,
  X,
} from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { formatNumber, todayISO } from '../lib/format';
import type { MessageKey } from '../lib/i18n';
import type { CrusherNumber, CrushingFormValues, CrushingRecord } from '../types';
import { CustomerCombobox } from './CustomerCombobox';

const categories = ['قولاق', 'سيرت', 'فوش', 'نوع آخر'];

function emptyValues(): CrushingFormValues {
  return {
    crushingDate: todayISO(),
    crusherNumber: '',
    customerName: '',
    quantity: '',
    type: '',
    customType: '',
    masterName: '',
    weights: [''],
    wasteWeight: '',
    deliveryDate: '',
    deliveryTime: '',
    receivedBy: '',
    notes: ['', '', ''],
  };
}

interface CrushingFormProps {
  customers: string[];
  masters: string[];
  initialRecord: CrushingRecord | null;
  onSave: (data: Omit<CrushingRecord, 'id' | 'createdAt'>, id?: string) => void;
  onCancelEdit: () => void;
}

export function CrushingForm({ customers, masters, initialRecord, onSave, onCancelEdit }: CrushingFormProps) {
  const { language, t } = useLanguage();
  const [values, setValues] = useState<CrushingFormValues>(emptyValues);
  const [error, setError] = useState<MessageKey | null>(null);

  useEffect(() => {
    if (!initialRecord) {
      setValues(emptyValues());
      setError(null);
      return;
    }
    const isCustomType = !categories.slice(0, 3).includes(initialRecord.type);
    setValues({
      crushingDate: initialRecord.crushingDate,
      crusherNumber: initialRecord.crusherNumber ? String(initialRecord.crusherNumber) : '',
      customerName: initialRecord.customerName,
      quantity: String(initialRecord.quantity),
      type: isCustomType ? 'نوع آخر' : initialRecord.type,
      customType: isCustomType ? initialRecord.type : '',
      masterName: initialRecord.masterName ?? '',
      weights: initialRecord.weights.length ? initialRecord.weights.map(String) : [''],
      wasteWeight: initialRecord.wasteWeight ? String(initialRecord.wasteWeight) : '',
      deliveryDate: initialRecord.deliveryDate,
      deliveryTime: initialRecord.deliveryTime,
      receivedBy: initialRecord.receivedBy,
      notes: [...initialRecord.notes] as [string, string, string],
    });
    setError(null);
  }, [initialRecord]);

  const totalWeight = useMemo(
    () => values.weights.reduce((sum, value) => sum + (value.trim() ? Number(value) || 0 : 0), 0),
    [values.weights],
  );
  const wasteValue = values.wasteWeight.trim() ? Number(values.wasteWeight) : 0;
  const wasteExceedsTotal = values.wasteWeight.trim() !== '' && wasteValue > totalWeight;

  const setField = <K extends keyof CrushingFormValues>(key: K, value: CrushingFormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const updateWeight = (index: number, value: string) => {
    setValues((current) => ({
      ...current,
      weights: current.weights.map((weight, position) => position === index ? value : weight),
    }));
  };

  const removeWeight = (index: number) => {
    setValues((current) => ({ ...current, weights: current.weights.filter((_, position) => position !== index) }));
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const quantity = Number(values.quantity);
    const selectedType = values.type === 'نوع آخر' ? values.customType.trim() : values.type;
    const weights = values.weights.map((value) => value.trim() ? Number(value) : 0);
    const waste = values.wasteWeight.trim() ? Number(values.wasteWeight) : 0;
    const crusherNumber = Number(values.crusherNumber);

    if (!values.crushingDate || !values.customerName.trim() || !selectedType) {
      setError('errorRequired');
      return;
    }
    if (![1, 2, 3].includes(crusherNumber)) {
      setError('errorCrusherRequired');
      return;
    }
    if (!values.masterName.trim()) {
      setError('errorMasterRequired');
      return;
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      setError('errorQuantity');
      return;
    }
    if (weights.some((weight) => !Number.isFinite(weight) || weight < 0)) {
      setError('errorWeights');
      return;
    }
    if (!Number.isFinite(waste) || waste < 0) {
      setError('errorWaste');
      return;
    }
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    if (total <= 0) {
      setError('errorTotal');
      return;
    }
    if (waste > total) {
      setError('errorWasteGreater');
      return;
    }

    onSave({
      crushingDate: values.crushingDate,
      crusherNumber: crusherNumber as CrusherNumber,
      customerName: values.customerName.trim(),
      quantity,
      type: selectedType,
      masterName: values.masterName.trim(),
      weights,
      totalPulpWeight: total,
      wasteWeight: waste,
      netUsableWeight: total,
      deliveryDate: values.deliveryDate,
      deliveryTime: values.deliveryTime,
      receivedBy: values.receivedBy.trim(),
      notes: values.notes.map((note) => note.trim()) as [string, string, string],
    }, initialRecord?.id);

    if (!initialRecord) setValues(emptyValues());
    setError(null);
  };

  return (
    <section className="panel form-panel" id="new-record" aria-labelledby="form-title">
      <div className="panel-heading">
        <div className="heading-copy">
          <div className="section-kicker"><span className="kicker-dot" /> {t('newRecord')}</div>
          <h2 id="form-title">{initialRecord ? t('formEditTitle') : t('formNewTitle')}</h2>
          <p>{t('formSubtitle')}</p>
        </div>
        <div className="form-state-pill"><span className="state-indicator" />{initialRecord ? t('editMode') : t('draft')}</div>
      </div>

      <form onSubmit={submit} noValidate>
        <div className="form-section">
          <div className="section-title-row">
            <div className="section-icon blue-icon"><CalendarDays size={18} /></div>
            <div><h3>{t('basicInfo')}</h3><p>{t('customerOperation')}</p></div>
            <span className="required-note">{t('requiredField')}</span>
          </div>
          <div className="crusher-picker">
            <div className="crusher-picker-label">{t('crusherForAccount')} <b>*</b></div>
            <div className="crusher-picker-options" role="radiogroup" aria-label={t('crusherForAccount')}>
              {([1, 2, 3] as const).map((number) => (
                <button key={number} type="button" role="radio" aria-checked={values.crusherNumber === String(number)} className={`crusher-option${values.crusherNumber === String(number) ? ' selected' : ''}`} onClick={() => setField('crusherNumber', String(number))}>
                  <span className="crusher-option-index">{formatNumber(number, 0, language)}</span>
                  <span>{t(`crusher${number}` as 'crusher1' | 'crusher2' | 'crusher3')}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="fields-grid basic-fields">
            <label className="field">
              <span>{t('crushingDate')} <b>*</b></span>
              <div className="input-wrap"><CalendarDays className="input-icon" size={17} /><input type="date" value={values.crushingDate} onChange={(event) => setField('crushingDate', event.target.value)} required /></div>
            </label>
            <div className="field">
              <label htmlFor="lapista-customer-name">{t('customerName')} <b>*</b></label>
              <div className="input-wrap customer-input-wrap"><UserRound className="input-icon" size={17} /><CustomerCombobox id="lapista-customer-name" value={values.customerName} options={customers} placeholder={t('customerPlaceholder')} ariaLabel={t('customerName')} required onChange={(value) => setField('customerName', value)} /></div>
            </div>
            <label className="field">
              <span>{t('quantity')} <b>*</b></span>
              <div className="input-wrap"><span className="input-icon unit-cube">#</span><input type="number" inputMode="decimal" min="0.01" step="any" placeholder="0" value={values.quantity} onChange={(event) => setField('quantity', event.target.value)} required /><span className="input-unit">{t('quantityUnit')}</span></div>
            </label>
            <label className="field">
              <span>{t('category')} <b>*</b></span>
              <div className="input-wrap"><Leaf className="input-icon" size={17} /><select value={values.type} onChange={(event) => setField('type', event.target.value)} required><option value="">{t('chooseCategory')}</option>{categories.map((category) => <option key={category} value={category}>{category === 'نوع آخر' ? t('otherCategory') : category}</option>)}</select></div>
              {values.type === 'نوع آخر' && <input className="custom-type-input" type="text" placeholder={t('enterCustomCategory')} value={values.customType} onChange={(event) => setField('customType', event.target.value)} aria-label={t('enterCustomCategory')} required />}
            </label>
            <div className="field master-name-field">
              <label htmlFor="lapista-master-name">{t('masterName')} <b>*</b></label>
              <div className="input-wrap customer-input-wrap"><UserRound className="input-icon" size={17} /><CustomerCombobox id="lapista-master-name" value={values.masterName} options={masters} placeholder={t('masterNamePlaceholder')} ariaLabel={t('masterName')} optionsLabel={t('registeredMasters')} required onChange={(value) => setField('masterName', value)} /></div>
            </div>
          </div>
        </div>

        <div className="form-section weights-section">
          <div className="section-title-row">
            <div className="section-icon mint-icon"><Weight size={18} /></div>
            <div><h3>{t('pulpUnits')}</h3><p>{t('pulpUnitsHint')}</p></div>
            <span className="weight-count">{t('weightFieldCount', { count: formatNumber(values.weights.length, 0, language) })}</span>
          </div>
          <div className="weight-grid">
            {values.weights.map((weight, index) => {
              const unitNumber = formatNumber(index + 1, 0, language);
              return (
                <div className="weight-field" key={`weight-${index}`}>
                  <label htmlFor={`pulp-weight-${index}`}>{t('pulpWeight')} <span>{unitNumber.padStart(2, '0')}</span></label>
                  <div className="weight-input-wrap">
                    <input id={`pulp-weight-${index}`} type="number" inputMode="decimal" min="0" step="any" placeholder="0.00" value={weight} onChange={(event) => updateWeight(index, event.target.value)} aria-label={`${t('pulpWeight')} ${unitNumber} (${t('kg')})`} />
                    <span>{t('kg')}</span>
                    {values.weights.length > 1 && <button type="button" className="remove-weight" onClick={() => removeWeight(index)} aria-label={`${t('delete')} ${t('pulpWeight')} ${unitNumber}`} title={t('delete')}><X size={13} /></button>}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="weight-tools">
            <button type="button" className="button button-soft" onClick={() => setValues((current) => ({ ...current, weights: [...current.weights, ''] }))} disabled={values.weights.length >= 35}><Plus size={16} /> {t('addWeightField')}</button>
            <span className="weight-cap-note">{t('max35Units')}</span>
          </div>
          <div className="calculation-strip">
            <div className="calc-label"><div className="calc-icon"><Weight size={17} /></div><div><strong>{t('fullPulpWeight')}</strong><small>{t('sumOfUnits')}</small></div></div>
            <div className="calc-value"><strong>{formatNumber(totalWeight, 8, language)}</strong><span>{t('kg')}</span><span className="auto-tag"><CheckCircle2 size={13} /> {t('automatic')}</span></div>
          </div>
        </div>

        <div className="form-section delivery-section">
          <div className="section-title-row">
            <div className="section-icon amber-icon"><Truck size={18} /></div>
            <div><h3>{t('deliveryExtra')}</h3><p>{t('deliverySubtitle')}</p></div>
          </div>
          <div className={`delivery-progress${values.deliveryDate && values.receivedBy.trim() ? ' complete' : ' pending'}`} role="status">
            <strong>{values.deliveryDate && values.receivedBy.trim() ? t('deliveryCompleteStatus') : t('deliveryPendingStatus')}</strong>
            <span>{t('deliveryPendingHint')}</span>
          </div>
          <div className="fields-grid delivery-fields">
            <label className="field">
              <span>{t('wasteWeight')}</span>
              <div className="input-wrap"><Weight className="input-icon" size={17} /><input type="number" inputMode="decimal" min="0" step="any" placeholder="0.00" value={values.wasteWeight} onChange={(event) => setField('wasteWeight', event.target.value)} /><span className="input-unit">{t('kg')}</span></div>
            </label>
            <div className={`net-weight-card ${wasteExceedsTotal ? 'net-warning' : ''}`}>
              <div className="net-card-label"><Leaf size={16} /><span>{t('netPulpWeight')}</span></div>
              <strong>{formatNumber(totalWeight, 8, language)} <small>{t('kg')}</small></strong>
              <span className="net-hint">{t('equalFullWeight')}</span>
            </div>
            <label className="field">
              <span>{t('deliveryDate')}</span>
              <div className="input-wrap"><CalendarDays className="input-icon" size={17} /><input type="date" value={values.deliveryDate} onChange={(event) => setField('deliveryDate', event.target.value)} /></div>
            </label>
            <label className="field">
              <span>{t('deliveryTime')}</span>
              <div className="input-wrap"><Clock3 className="input-icon" size={17} /><input type="time" value={values.deliveryTime} onChange={(event) => setField('deliveryTime', event.target.value)} /></div>
            </label>
            <label className="field">
              <span>{t('receivedBy')}</span>
              <div className="input-wrap"><UserRound className="input-icon" size={17} /><input type="text" placeholder={t('receiverPlaceholder')} value={values.receivedBy} onChange={(event) => setField('receivedBy', event.target.value)} /></div>
            </label>
          </div>
          <div className="notes-grid">
            {values.notes.map((note, index) => (
              <label className="field" key={`note-${index}`}>
                <span>{t('note', { number: index + 1 })}</span>
                <textarea rows={2} placeholder={index === 0 ? t('noteOptional') : '—'} value={note} onChange={(event) => setField('notes', values.notes.map((item, position) => position === index ? event.target.value : item) as [string, string, string])} />
              </label>
            ))}
          </div>
        </div>

        {error && <div className="form-error" role="alert"><AlertCircle size={17} /><span>{t(error)}</span></div>}
        <div className="form-footer">
          <div className="required-footnote"><span>*</span> {t('requiredToSave')}</div>
          <div className="form-actions">
            {initialRecord && <button type="button" className="button button-outline" onClick={onCancelEdit}><X size={16} /> {t('cancelEdit')}</button>}
            <button type="submit" className="button button-primary"><Save size={17} /> {initialRecord ? t('saveChanges') : t('saveOperation')}</button>
          </div>
        </div>
      </form>
    </section>
  );
}
