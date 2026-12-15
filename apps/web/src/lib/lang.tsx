"use client";
// Language context for client components (Day 11 feature 1). Source of truth: the `lang` cookie,
// which server pages read too (server/lang.ts). Static landings pass their language in and sync it.
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { isLang, LANG_COOKIE, makeT, type Lang, type T } from "./i18n";

interface LangCtx {
  lang: Lang;
  t: T;
  setLang: (l: Lang) => void;
}

const Ctx = createContext<LangCtx>({ lang: "en", t: makeT("en"), setLang: () => {} });

function readCookie(): Lang | null {
  const m = document.cookie.match(new RegExp(`(?:^|; )${LANG_COOKIE}=([^;]*)`));
  return m && isLang(m[1]) ? m[1] : null;
}

export function writeLangCookie(l: Lang): void {
  document.cookie = `${LANG_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`;
  document.documentElement.lang = l;
}

export function LangProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [lang, setState] = useState<Lang>("en");
  useEffect(() => {
    // After hydration (the server rendered the default). setState in an effect is the documented way
    // to sync with an external store read once on mount.
    const c = readCookie();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (c) setState(c);
    if (c) document.documentElement.lang = c;
  }, []);
  const setLang = useCallback(
    (l: Lang) => {
      writeLangCookie(l);
      setState(l);
      router.refresh(); // server pages (receipt, record, landlord) re-read the cookie
    },
    [router],
  );
  const value = useMemo(() => ({ lang, t: makeT(lang), setLang }), [lang, setLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useLang = () => useContext(Ctx);

/** Rendered by /es and /tr: remembers the language the visitor chose by URL. */
export function LangSync({ lang }: { lang: Lang }) {
  const { lang: current, setLang } = useLang();
  useEffect(() => {
    if (current !== lang) {
      writeLangCookie(lang);
      setLang(lang);
    }
  }, [lang, current, setLang]);
  return null;
}
