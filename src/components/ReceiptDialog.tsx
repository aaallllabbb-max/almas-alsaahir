import { useRef, useState } from 'react';
import { toBlob } from 'html-to-image';
import {
  ImageDown,
  LoaderCircle,
  MessageCircle,
  Printer,
  Share2,
  X,
} from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { LAPISTA_LOGO_SRC } from '../lib/brand';
import { formatDate, formatNumber } from '../lib/format';
import { translate, type Language } from '../lib/i18n';
import { isDeliveryComplete } from '../lib/records';
import type { CrushingRecord } from '../types';

interface ReceiptDialogProps {
  record: CrushingRecord;
  onClose: () => void;
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ReceiptDialog({ record, onClose }: ReceiptDialogProps) {
  const { language: appLanguage, t } = useLanguage();
  const [receiptLanguage, setReceiptLanguage] = useState<Language>(appLanguage);
  const receiptT = (key: Parameters<typeof translate>[1], values?: Parameters<typeof translate>[2]) => translate(receiptLanguage, key, values);
  const receiptRef = useRef<HTMLElement | null>(null);
  const [isPreparingImage, setIsPreparingImage] = useState(false);
  const [imageNotice, setImageNotice] = useState('');
  const [whatsAppUrl, setWhatsAppUrl] = useState('');
  const [imageError, setImageError] = useState('');
  const weights = record.weights
    .map((weight, index) => ({ weight, index }))
    .filter(({ weight }) => weight > 0);
  const receiptNumber = record.receiptNumber ?? '';
  const receiptNumberText = receiptNumber
    ? receiptT('receiptNumber', { number: receiptNumber })
    : receiptT('receiptNumberUnassigned');
  const imageFilename = `Lapista-receipt-${receiptNumber || record.crushingDate}-${receiptLanguage}.png`;
  const whatsAppMessage = receiptT('whatsAppMessage', { number: receiptNumberText });
  const fallbackWhatsAppUrl = `https://wa.me/?text=${encodeURIComponent(whatsAppMessage)}`;

  const createReceiptImage = async (): Promise<Blob> => {
    if (!receiptRef.current) throw new Error('Receipt element unavailable');
    const blob = await toBlob(receiptRef.current, {
      pixelRatio: 2,
      backgroundColor: '#ffffff',
      cacheBust: true,
    });
    if (!blob) throw new Error('Receipt image unavailable');
    return blob;
  };

  const handleDownloadImage = async () => {
    setImageNotice('');
    setImageError('');
    setWhatsAppUrl('');
    setIsPreparingImage(true);
    try {
      const blob = await createReceiptImage();
      downloadBlob(blob, imageFilename);
      setImageNotice(t('pngDownloaded'));
    } catch {
      setImageError(t('imageDownloadError'));
    } finally {
      setIsPreparingImage(false);
    }
  };

  const handleWhatsAppShare = async () => {
    setImageNotice('');
    setImageError('');
    setWhatsAppUrl('');
    setIsPreparingImage(true);
    try {
      const blob = await createReceiptImage();
      const file = new File([blob], imageFilename, { type: 'image/png' });
      const shareNavigator = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
      };
      const supportsFileShare = typeof navigator.share === 'function'
        && (!shareNavigator.canShare || shareNavigator.canShare({ files: [file] }));

      if (supportsFileShare) {
        try {
          await navigator.share({
            files: [file],
            title: receiptT('shareTitle', { number: receiptNumber }),
            text: receiptT('shareText'),
          });
          setImageNotice(t('shareFinished'));
          return;
        } catch (error) {
          if (error instanceof Error && error.name === 'AbortError') return;
          // Continue to the manual WhatsApp attachment fallback.
        }
      }

      downloadBlob(blob, imageFilename);
      setImageNotice(t('manualWhatsApp'));
      setWhatsAppUrl(fallbackWhatsAppUrl);
    } catch {
      setImageError(t('imageShareError'));
    } finally {
      setIsPreparingImage(false);
    }
  };

  return (
    <div className="receipt-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="receipt-dialog" role="dialog" aria-modal="true" aria-labelledby="receipt-title">
        <div className="receipt-actions">
          <div className="receipt-toolbar-title"><span>{t('receiptPreview')}</span><small>{t('staticPng')}</small></div>
          <div className="receipt-toolbar-buttons">
            <div className="receipt-language-picker" role="group" aria-label={t('language')}>
              <button type="button" className={receiptLanguage === 'ar' ? 'receipt-language-option selected' : 'receipt-language-option'} aria-pressed={receiptLanguage === 'ar'} onClick={() => setReceiptLanguage('ar')}>{t('arabic')}</button>
              <button type="button" className={receiptLanguage === 'tr' ? 'receipt-language-option selected' : 'receipt-language-option'} aria-pressed={receiptLanguage === 'tr'} onClick={() => setReceiptLanguage('tr')}>{t('turkish')}</button>
            </div>
            <button type="button" className="button button-whatsapp" onClick={handleWhatsAppShare} disabled={isPreparingImage}>
              {isPreparingImage ? <LoaderCircle size={16} className="spin-icon" /> : <Share2 size={16} />}
              {isPreparingImage ? t('preparingImage') : t('shareReceipt')}
            </button>
            <button type="button" className="button button-download-image" onClick={handleDownloadImage} disabled={isPreparingImage}><ImageDown size={16} /> {t('downloadPng')}</button>
            <button type="button" className="button button-print" onClick={() => window.print()}><Printer size={16} /> {t('printPdf')}</button>
            <button type="button" className="icon-button close-receipt" onClick={onClose} aria-label={t('close')}><X size={19} /></button>
          </div>
        </div>
        {imageNotice && <div className="receipt-share-feedback" role="status"><span>{imageNotice}</span>{whatsAppUrl && <a href={whatsAppUrl} target="_blank" rel="noreferrer"><MessageCircle size={15} /> WhatsApp</a>}</div>}
        {imageError && <div className="receipt-share-error" role="alert">{imageError}</div>}
        <article className="receipt-paper" ref={receiptRef} dir={receiptLanguage === 'ar' ? 'rtl' : 'ltr'}>
          <header className="receipt-header">
            <div className="receipt-brand"><img src={LAPISTA_LOGO_SRC} alt="Lapista" /><div><span>{receiptT('receiptBrand')}</span></div></div>
            <div className="receipt-stamp"><span>{receiptT('receiptStamp')}</span><strong>{receiptNumberText}</strong></div>
          </header>
          <div className="receipt-title-block"><h1 id="receipt-title">{receiptT('receiptTitle')}</h1><p>{receiptT('receiptConfirmation')}</p></div>
          <div className="receipt-info-grid">
            <div><span>{receiptT('customerName')}</span><strong>{record.customerName}</strong></div>
            <div><span>{receiptT('crushingDate')}</span><strong>{formatDate(record.crushingDate, receiptLanguage)}</strong></div>
            <div><span>{receiptT('crusher')}</span><strong>{record.crusherNumber ? receiptT(`crusher${record.crusherNumber}` as 'crusher1' | 'crusher2' | 'crusher3') : receiptT('unassignedCrusher')}</strong></div>
            <div><span>{receiptT('deliveryStatus')}</span><strong>{isDeliveryComplete(record) ? receiptT('deliveryCompleteStatus') : receiptT('deliveryPendingStatus')}</strong></div>
            <div><span>{receiptT('productType')}</span><strong>{record.type}</strong></div>
            <div><span>{receiptT('quantity')}</span><strong>{formatNumber(record.quantity, 8, receiptLanguage)} {receiptT('quantityUnit')}</strong></div>
            <div><span>{receiptT('deliveryDate')}</span><strong>{record.deliveryDate ? formatDate(record.deliveryDate, receiptLanguage) : '—'}</strong></div>
            <div><span>{receiptT('deliveryTime')}</span><strong>{record.deliveryTime || '—'}</strong></div>
            <div><span>{receiptT('receivedBy')}</span><strong>{record.receivedBy || '—'}</strong></div>
          </div>
          <section className="receipt-weights">
            <div className="receipt-section-heading"><h2>{receiptT('pulpUnits')}</h2><span>{receiptLanguage === 'ar' ? 'بالكيلوغرام' : 'Kilogram cinsinden'} ({receiptT('kg')})</span></div>
            {weights.length ? <div className="receipt-weight-grid">{weights.map(({ weight, index }) => <div key={index}><span>{receiptT('pulpWeight', { number: index + 1 })}</span><strong>{formatNumber(weight, 8, receiptLanguage)}</strong></div>)}</div> : <p className="receipt-no-weights">{receiptT('noWeightEntered')}</p>}
          </section>
          <div className="receipt-totals">
            <div><span>{receiptT('fullWeightLabel')}</span><strong>{formatNumber(record.totalPulpWeight, 8, receiptLanguage)} <small>{receiptT('kg')}</small></strong></div>
            <div><span>{receiptT('wasteLabel')}</span><strong>{formatNumber(record.wasteWeight, 8, receiptLanguage)} <small>{receiptT('kg')}</small></strong></div>
            <div className="receipt-net"><span>{receiptT('netPulpWeight')}</span><strong>{formatNumber(record.netUsableWeight, 8, receiptLanguage)} <small>{receiptT('kg')}</small></strong></div>
          </div>
          {record.notes.some(Boolean) && <section className="receipt-notes"><h2>{receiptT('notes')}</h2>{record.notes.filter(Boolean).map((note, index) => <p key={`${index}-${note}`}>{note}</p>)}</section>}
          <footer className="receipt-signatures"><div><span>{receiptT('receiverSignature')}</span><i /></div><div><span>{receiptT('lapistaSignature')}</span><i /></div></footer>
          <div className="receipt-footer-note">{receiptT('thanks')}</div>
        </article>
      </div>
    </div>
  );
}
