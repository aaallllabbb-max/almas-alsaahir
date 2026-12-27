import type { Language } from './i18n';

export const todayISO = (): string => {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
};

const localeFor = (language: Language): string => language === 'ar' ? 'ar' : 'tr-TR';

export const formatNumber = (value: number, maximumFractionDigits = 8, language: Language = 'ar'): string =>
  new Intl.NumberFormat(localeFor(language), {
    maximumFractionDigits,
    minimumFractionDigits: 0,
  }).format(Number.isFinite(value) ? value : 0);

export const formatDate = (value: string, language: Language = 'ar'): string => {
  if (!value) return '—';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(localeFor(language), {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
};

export const compactDate = (value: string): string => value.replaceAll('-', '');
