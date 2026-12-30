'use client';

import { useEffect, useState } from 'react';

export type AppLang = 'en' | 'ta';

const LANG_KEY = 'supro_lang';
const LANG_EVENT = 'supro:langchange';

export function getStoredAppLang(): AppLang {
  if (typeof window === 'undefined') return 'en';
  try {
    return window.localStorage.getItem(LANG_KEY) === 'ta' ? 'ta' : 'en';
  } catch {
    return 'en';
  }
}

export function setStoredAppLang(next: AppLang): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LANG_KEY, next);
    document.documentElement.setAttribute('lang', next === 'ta' ? 'ta' : 'en');
    document.documentElement.setAttribute('data-lang', next);
    window.dispatchEvent(new CustomEvent(LANG_EVENT, { detail: { lang: next } }));
  } catch {
    // ignore storage errors in restricted webviews
  }
}

export function useAppLang() {
  const [lang, setLangState] = useState<AppLang>('en');

  useEffect(() => {
    const sync = () => setLangState(getStoredAppLang());
    sync();

    const onCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<{ lang?: string }>).detail;
      if (detail?.lang === 'ta' || detail?.lang === 'en') {
        setLangState(detail.lang);
      } else {
        sync();
      }
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === LANG_KEY) sync();
    };

    window.addEventListener(LANG_EVENT, onCustom);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(LANG_EVENT, onCustom);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const toggleLang = () => {
    const next: AppLang = lang === 'ta' ? 'en' : 'ta';
    setStoredAppLang(next);
    setLangState(next);
  };

  return { lang, isTa: lang === 'ta', toggleLang, setLang: setStoredAppLang };
}
