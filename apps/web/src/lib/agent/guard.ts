// Number guard (docs/03 §4 step 4): every number in LLM text must appear in the input JSON the LLM
// was given, else the caller falls back to template text. Strict on purpose: a false reject only
// costs the nicer wording; a false accept could put an invented financial figure on screen.
//
// Matching is on canonical numbers: thousands commas removed, trailing fraction zeros dropped,
// leading zeros dropped ("8.00%" ≡ "8%", "1,036.87" ≡ "1036.87", "04" ≡ "4"). A sign counts only
// right before the digits at the start of a token: text "-20" needs "-20" in the input; text "20" is
// accepted if "20" or "±20" is in the input. Locale formats like "8,00" (decimal comma) do not
// match "8.00" — the prompt asks for numbers exactly as given.

/** Number tokens: optional sign (not after a letter/digit/dot), digits with , or . groups. */
const NUM = /(?<![\w.])[-−+]?\d+(?:[.,]\d+)*/g;

/** "1,036.870" -> "1036.87"; "−20" -> "-20"; "007" -> "7"; "8.00" -> "8". */
export function canonical(token: string): string {
  let t = token.replace(/−/g, "-");
  let sign = "";
  if (t[0] === "-" || t[0] === "+") {
    sign = t[0] === "-" ? "-" : "+";
    t = t.slice(1);
  }
  t = t.replace(/,/g, "");
  let [int = "0", frac = ""] = t.split(".", 2);
  int = int.replace(/^0+(?=\d)/, "");
  frac = frac.replace(/0+$/, "");
  const n = frac ? `${int}.${frac}` : int;
  return n === "0" ? "0" : `${sign}${n}`;
}

export function numbersIn(text: string): string[] {
  return (text.match(NUM) ?? []).map(canonical);
}

/** Every number appearing in the JSON value (strings scanned, numbers/bigints as written; keys ignored). */
export function allowedNumbers(input: unknown): Set<string> {
  const out = new Set<string>();
  const add = (n: string) => {
    out.add(n);
    if (n[0] === "-" || n[0] === "+") out.add(n.slice(1)); // unsigned mention of a signed input is fine
  };
  const walk = (v: unknown): void => {
    if (typeof v === "string") numbersIn(v).forEach(add);
    else if (typeof v === "number" || typeof v === "bigint") numbersIn(v.toString()).forEach(add);
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(input);
  return out;
}

/** Numbers in `texts` that are not in `input` (empty = passes). */
export function unknownNumbers(texts: string[], input: unknown): string[] {
  const allowed = allowedNumbers(input);
  return [...new Set(texts.flatMap(numbersIn))].filter((n) => !allowed.has(n));
}
