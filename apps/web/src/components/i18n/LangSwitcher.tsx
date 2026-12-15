"use client";
// Header language picker. On a landing page it goes to that language's static landing (/, /es, /tr);
// elsewhere it sets the cookie and refreshes, so server pages re-render in the new language.
import { useRouter } from "next/navigation";
import { LANDING, LANG_NAMES, LANGS, isLang, type Lang } from "@/lib/i18n";
import { useLang, writeLangCookie } from "@/lib/lang";

const LANDINGS = new Set(Object.values(LANDING));

export function LangSwitcher() {
  const { lang, t, setLang } = useLang();
  const router = useRouter();
  return (
    <label className="flex items-center gap-1 text-xs text-slate-300">
      <span className="sr-only">{t("lang.label")}</span>
      <select
        value={lang}
        onChange={(e) => {
          const l = e.target.value;
          if (!isLang(l)) return;
          // Read on click, not via usePathname(): that hook needs a Suspense boundary under cacheComponents.
          if (LANDINGS.has(window.location.pathname)) {
            writeLangCookie(l);
            router.push(LANDING[l as Lang]); // that landing's LangSync updates the context
          } else setLang(l);
        }}
        className="rounded-full border border-navy-600 bg-navy-900 px-2 py-0.5 text-xs text-slate-100 focus:border-gold-400 focus:outline-none"
      >
        {LANGS.map((l) => (
          <option key={l} value={l}>
            {LANG_NAMES[l]}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Header nav labels in the current language. */
export function NavLabel({ k }: { k: "nav.dashboard" | "nav.obligations" | "nav.deposit" | "nav.verify" | "nav.testnet" }) {
  return <>{useLang().t(k)}</>;
}
