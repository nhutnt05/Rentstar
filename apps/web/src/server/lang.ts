// Server pages read the visitor's language from the `lang` cookie (set by the switcher or /es, /tr).
import "server-only";
import { cookies } from "next/headers";
import { isLang, LANG_COOKIE, makeT, type Lang, type T } from "@/lib/i18n";

export async function getLang(): Promise<{ lang: Lang; t: T }> {
  const v = (await cookies()).get(LANG_COOKIE)?.value;
  const lang: Lang = isLang(v) ? v : "en";
  return { lang, t: makeT(lang) };
}
