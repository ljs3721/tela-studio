import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

export type Lang = 'zh' | 'en';

const LANG_STORAGE_KEY = 'tela-studio-lang';

interface I18nContextValue {
  lang: Lang;
  isEn: boolean;
  setLang: (lang: Lang) => void;
  toggleLang: () => void;
  tr: (zh: string, en: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'zh',
  isEn: false,
  setLang: () => undefined,
  toggleLang: () => undefined,
  tr: (zh: string) => zh,
});

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    try {
      return window.localStorage.getItem(LANG_STORAGE_KEY) === 'en' ? 'en' : 'zh';
    } catch {
      return 'zh';
    }
  });

  useEffect(() => {
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // ignore
    }
  }, [lang]);

  const setLang = useCallback((next: Lang) => setLangState(next), []);
  const toggleLang = useCallback(() => setLangState(prev => (prev === 'zh' ? 'en' : 'zh')), []);
  const tr = useCallback((zh: string, en: string) => (lang === 'en' ? en : zh), [lang]);

  return (
    <I18nContext.Provider value={{ lang, isEn: lang === 'en', setLang, toggleLang, tr }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
