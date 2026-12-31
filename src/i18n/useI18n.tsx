import React, { createContext, useContext, useState } from 'react';
import type { BilingualText, Language } from '../songs/types';
import { TRANSLATIONS, type TranslationKey } from './translations';

interface I18nContextValue {
  lang: Language;
  setLang: (lang: Language) => void;
  toggleLang: () => void;
  t: (key: TranslationKey) => string;
  pick: (text: BilingualText) => string;
}

const LANG_STORAGE_KEY = 'piano-studio.lang.v1';

function detectInitialLanguage(): Language {
  if (typeof window === 'undefined') return 'en';
  const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
  if (saved === 'en' || saved === 'sv') return saved;
  return navigator.language?.toLowerCase().startsWith('sv') ? 'sv' : 'en';
}

const I18nContext = createContext<I18nContextValue | null>(null);

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [lang, setLangState] = useState<Language>(detectInitialLanguage);

  const setLang = (next: Language) => {
    setLangState(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LANG_STORAGE_KEY, next);
    }
  };

  const toggleLang = () => setLang(lang === 'en' ? 'sv' : 'en');

  const t = (key: TranslationKey): string => TRANSLATIONS[lang][key];

  const pick = (text: BilingualText): string => text[lang];

  return (
    <I18nContext.Provider value={{ lang, setLang, toggleLang, t, pick }}>
      {children}
    </I18nContext.Provider>
  );
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within I18nProvider');
  }
  return ctx;
}
