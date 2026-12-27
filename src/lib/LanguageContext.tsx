import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { translate, type Language, type MessageKey, type MessageValues } from './i18n';

interface LanguageContextValue {
  language: Language;
  setLanguage: (language: Language) => void;
  direction: 'rtl' | 'ltr';
  t: (key: MessageKey, values?: MessageValues) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);
const LANGUAGE_KEY = 'lapista:language:v1';

function initialLanguage(): Language {
  try {
    return localStorage.getItem(LANGUAGE_KEY) === 'tr' ? 'tr' : 'ar';
  } catch {
    return 'ar';
  }
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<Language>(initialLanguage);
  const direction = language === 'ar' ? 'rtl' : 'ltr';

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = direction;
    document.title = language === 'ar'
      ? 'Lapista | نظام متابعة عمليات التكسير واستلام اللب'
      : 'Lapista | Kırma ve Posa Takip Sistemi';
    try {
      localStorage.setItem(LANGUAGE_KEY, language);
    } catch {
      // The language still applies for this session if browser storage is unavailable.
    }
  }, [language, direction]);

  const value = useMemo<LanguageContextValue>(() => ({
    language,
    setLanguage,
    direction,
    t: (key, values) => translate(language, key, values),
  }), [language, direction]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('useLanguage must be used inside LanguageProvider');
  return context;
}
