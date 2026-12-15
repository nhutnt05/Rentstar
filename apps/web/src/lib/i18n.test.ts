import { describe, expect, it } from "vitest";
import { DICTS, isLang, LANGS, translate, type Key } from "./i18n";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("i18n", () => {
  const keys = Object.keys(DICTS.en) as Key[];

  it("every language has every key, non-empty, with the same placeholders as English", () => {
    for (const lang of LANGS) {
      for (const k of keys) {
        const s = DICTS[lang][k];
        expect(s, `${lang}.${k}`).toBeTruthy();
        expect(placeholders(s), `${lang}.${k}`).toEqual(placeholders(DICTS.en[k]));
      }
      expect(Object.keys(DICTS[lang]).sort()).toEqual([...keys].sort());
    }
  });

  it("landing month labels keep six entries", () => {
    for (const lang of LANGS) expect(DICTS[lang]["fig.months"].split("|")).toHaveLength(6);
  });

  it("interpolates and keeps unknown placeholders", () => {
    expect(translate("en", "calc.lease", { n: 12 })).toBe("Whole lease, 12 months");
    expect(translate("es", "calc.lease", { n: 12 })).toBe("Contrato completo, 12 meses");
    expect(translate("tr", "calc.lease", { n: 12 })).toBe("Tüm sözleşme, 12 ay");
    expect(translate("en", "calc.lease")).toBe("Whole lease, {n} months");
  });

  it("isLang", () => {
    expect(isLang("es")).toBe(true);
    expect(isLang("de")).toBe(false);
    expect(isLang(undefined)).toBe(false);
  });
});
