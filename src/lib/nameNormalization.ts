const ARABIC_TATWEEL = /\u0640/g;
const INVISIBLE_FORMATTING = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/** Normalize only for comparison; callers must retain the original display value. */
export function normalizeName(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(ARABIC_TATWEEL, '')
    .replace(INVISIBLE_FORMATTING, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ı/g, 'i')
    .toLocaleLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function sameName(left: unknown, right: unknown): boolean {
  const normalizedLeft = normalizeName(left);
  return Boolean(normalizedLeft) && normalizedLeft === normalizeName(right);
}

export function nameIncludes(value: unknown, query: unknown): boolean {
  const normalizedQuery = normalizeName(query);
  return !normalizedQuery || normalizeName(value).includes(normalizedQuery);
}
