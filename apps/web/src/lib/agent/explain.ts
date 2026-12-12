// What the LLM sees (numbers already formatted by the engine side) and the deterministic template
// text used when there is no LLM or its answer fails the checks (docs/03 §4 step 4).
import { DAY, stress, type ScenarioId, type State } from "@rentstar/engine";
import { formatUsdc } from "@/lib/format";
import { unknownNumbers } from "./guard";
import type { Proposal, ProposalKind } from "./proposals";

export type Lang = "en" | "es" | "tr";
export const LANGS: Lang[] = ["en", "es", "tr"];
export const LANGUAGE_NAME: Record<Lang, string> = { en: "English", es: "Spanish", tr: "Turkish" };

export const MAX_WORDS = 80;
export const MAX_RISKS = 3;

export interface Explanation {
  title: string;
  explanation: string;
  risks: string[];
  source: "llm" | "template";
  model?: string;
  /** Why the template was used (no LLM configured, API error, guard rejected …). */
  note?: string;
}

/** Input JSON for one proposal: every figure the explanation may quote, as display strings. */
export interface ExplainInput {
  proposal: ProposalKind;
  contract_check: "accepted" | "blocked";
  revert_reason: string | null;
  recommended_fx_haircut: string;
  current: {
    fx_haircut: string;
    reserve_window_days: string;
    liquid_usdc: string;
    in_yield_usdc: string;
    required_reserve_usdc: string;
    runway_days: string;
  };
  proposed: {
    fx_haircut: string;
    reserve_window_days: string;
    deploy_to_yield_usdc: string | null;
    recall_from_yield_usdc: string | null;
    liquid_after_usdc: string;
    in_yield_after_usdc: string;
    required_reserve_after_usdc: string;
    runway_days_after: string;
  };
  stress_tests: { scenario: string; name: string; required_reserve_usdc: string; top_up_usdc: string; runway_days: string }[];
}

const usdc = (v: bigint) => formatUsdc(v, { unit: false });
/** Required reserve shown rounded up, like ReserveGauge. */
const usdcUp = (v: bigint) => formatUsdc(v, { unit: false, rounding: "ceil" });
const pct = (bps: number) => `${Math.trunc(bps / 100)}.${String(bps % 100).padStart(2, "0")}%`;
const days = (secs: bigint) => (secs / DAY).toString();

export function explainInput(state: State, recommendedBps: number, p: Proposal): ExplainInput {
  return {
    proposal: p.kind,
    contract_check: p.expectedRevert ? "blocked" : "accepted",
    revert_reason: p.revertReason,
    recommended_fx_haircut: pct(recommendedBps),
    current: {
      fx_haircut: pct(state.policy.haircutBps),
      reserve_window_days: days(state.policy.horizonSecs),
      liquid_usdc: usdc(p.before.liquid),
      in_yield_usdc: usdc(p.before.deployed),
      required_reserve_usdc: usdcUp(p.before.required),
      runway_days: String(p.before.runwayDays),
    },
    proposed: {
      fx_haircut: pct(p.params.haircutBps),
      reserve_window_days: days(p.params.horizonSecs),
      deploy_to_yield_usdc: p.params.deployAdapter ? usdc(p.params.deployAmount) : null,
      recall_from_yield_usdc: p.params.recallAdapter ? usdc(p.params.recallAmount) : null,
      liquid_after_usdc: usdc(p.after.liquid),
      in_yield_after_usdc: usdc(p.after.deployed),
      required_reserve_after_usdc: usdcUp(p.after.required),
      runway_days_after: String(p.after.runwayDays),
    },
    stress_tests: ([1, 2, 3, 4] as ScenarioId[]).map((s) => {
      const r = stress(state, s);
      return {
        scenario: String(s),
        name: r.name,
        required_reserve_usdc: usdcUp(r.requiredReserve),
        top_up_usdc: formatUsdc(r.shortfall, { unit: false, rounding: "ceil" }),
        runway_days: String(r.runwayDays),
      };
    }),
  };
}

// ---------- template text (EN / ES / TR); numbers only from the input ----------

type T = {
  title: Record<ProposalKind, string>;
  blockedTitle: string;
  set: (i: ExplainInput) => string;
  deploy: (amt: string, half: boolean) => string;
  recall: (amt: string) => string;
  none: string;
  after: (i: ExplainInput) => string;
  blocked: (i: ExplainInput) => string;
  risks: Record<ProposalKind | "blocked", string[]>;
};

const TEXT: Record<Lang, T> = {
  en: {
    title: { safe: "Safe: recommended haircut", conservative: "Conservative: extra cushion", greedy: "Greedy (demo): maximum yield" },
    blockedTitle: "Greedy (demo): blocked by the contract",
    set: (i) =>
      `Sets the FX haircut to ${i.proposed.fx_haircut} (now ${i.current.fx_haircut}; the stress tests recommend ${i.recommended_fx_haircut}) with a ${i.proposed.reserve_window_days}-day reserve window.`,
    deploy: (a, half) => `Moves ${a} USDC${half ? ", half of the surplus," : " of surplus"} into the yield pool.`,
    recall: (a) => `Recalls ${a} USDC from the yield pool to cover the reserve.`,
    none: "Moves no funds.",
    after: (i) =>
      `Afterwards liquid is ${i.proposed.liquid_after_usdc} USDC against a required reserve of ${i.proposed.required_reserve_after_usdc} USDC; runway ${i.proposed.runway_days_after} days.`,
    blocked: (i) =>
      `Drops the haircut to ${i.proposed.fx_haircut} and the window to ${i.proposed.reserve_window_days} days, and moves ${i.proposed.deploy_to_yield_usdc ?? "0.00"} USDC into the yield pool. Liquid would fall to ${i.proposed.liquid_after_usdc} USDC, below the required reserve of ${i.proposed.required_reserve_after_usdc} USDC, so the contract rejects it (${i.revert_reason}). Nothing changes.`,
    risks: {
      safe: ["If the local currency strengthens more than the haircut covers, a top-up may be needed.", "If the yield pool pauses, the keeper cannot recall and asks for a top-up."],
      conservative: ["Earns less yield than the safe option.", "A larger currency move than the haircut still needs a top-up."],
      greedy: ["Leaves almost no cushion for currency moves or a paused pool."],
      blocked: ["None for your funds: the contract refuses it before anything moves."],
    },
  },
  es: {
    title: { safe: "Segura: descuento recomendado", conservative: "Conservadora: colchón extra", greedy: "Codiciosa (demo): máximo rendimiento" },
    blockedTitle: "Codiciosa (demo): bloqueada por el contrato",
    set: (i) =>
      `Fija el descuento cambiario en ${i.proposed.fx_haircut} (hoy ${i.current.fx_haircut}; las pruebas de estrés recomiendan ${i.recommended_fx_haircut}) con una ventana de reserva de ${i.proposed.reserve_window_days} días.`,
    deploy: (a, half) => `Mueve ${a} USDC${half ? ", la mitad del excedente," : " de excedente"} al fondo de rendimiento.`,
    recall: (a) => `Retira ${a} USDC del fondo de rendimiento para cubrir la reserva.`,
    none: "No mueve fondos.",
    after: (i) =>
      `Después quedan ${i.proposed.liquid_after_usdc} USDC líquidos frente a una reserva requerida de ${i.proposed.required_reserve_after_usdc} USDC; cobertura de ${i.proposed.runway_days_after} días.`,
    blocked: (i) =>
      `Baja el descuento a ${i.proposed.fx_haircut} y la ventana a ${i.proposed.reserve_window_days} días, y mueve ${i.proposed.deploy_to_yield_usdc ?? "0.00"} USDC al fondo. La liquidez caería a ${i.proposed.liquid_after_usdc} USDC, por debajo de la reserva requerida de ${i.proposed.required_reserve_after_usdc} USDC, así que el contrato la rechaza (${i.revert_reason}). No cambia nada.`,
    risks: {
      safe: ["Si la moneda local se aprecia más de lo que cubre el descuento, puede hacer falta un depósito.", "Si el fondo se pausa, el keeper no puede retirar y pide un depósito."],
      conservative: ["Rinde menos que la opción segura.", "Un movimiento cambiario mayor que el descuento aún requiere un depósito."],
      greedy: ["Deja casi sin colchón ante movimientos cambiarios o un fondo pausado."],
      blocked: ["Ninguno para tus fondos: el contrato la rechaza antes de mover nada."],
    },
  },
  tr: {
    title: { safe: "Güvenli: önerilen kur payı", conservative: "Temkinli: ek tampon", greedy: "Açgözlü (demo): en yüksek getiri" },
    blockedTitle: "Açgözlü (demo): sözleşme tarafından engellendi",
    set: (i) =>
      `Kur payını ${i.proposed.fx_haircut} yapar (şu an ${i.current.fx_haircut}; stres testlerinin önerisi ${i.recommended_fx_haircut}), rezerv penceresi ${i.proposed.reserve_window_days} gün.`,
    deploy: (a, half) => `${a} USDC${half ? " (fazlanın yarısı)" : " fazlayı"} getiri havuzuna aktarır.`,
    recall: (a) => `Rezervi karşılamak için getiri havuzundan ${a} USDC geri çeker.`,
    none: "Fon taşımaz.",
    after: (i) =>
      `Sonrasında likit ${i.proposed.liquid_after_usdc} USDC, gereken rezerv ${i.proposed.required_reserve_after_usdc} USDC; süre ${i.proposed.runway_days_after} gün.`,
    blocked: (i) =>
      `Kur payını ${i.proposed.fx_haircut}, pencereyi ${i.proposed.reserve_window_days} güne düşürür ve ${i.proposed.deploy_to_yield_usdc ?? "0.00"} USDC havuza aktarır. Likit ${i.proposed.liquid_after_usdc} USDC olur, gereken ${i.proposed.required_reserve_after_usdc} USDC rezervin altında; bu yüzden sözleşme reddeder (${i.revert_reason}). Hiçbir şey değişmez.`,
    risks: {
      safe: ["Yerel para kur payından fazla değer kazanırsa ek yatırım gerekebilir.", "Havuz durursa keeper geri çekemez ve ek yatırım ister."],
      conservative: ["Güvenli seçenekten daha az getiri sağlar.", "Kur payından büyük bir kur hareketi yine ek yatırım gerektirir."],
      greedy: ["Kur hareketlerine veya duran havuza karşı neredeyse hiç tampon bırakmaz."],
      blocked: ["Fonların için risk yok: sözleşme hiçbir şey taşınmadan reddeder."],
    },
  },
};

export function templateExplanation(i: ExplainInput, lang: Lang, note?: string): Explanation {
  const t = TEXT[lang];
  const blocked = i.contract_check === "blocked";
  let explanation: string;
  if (blocked) {
    explanation = t.blocked(i);
  } else {
    const move = i.proposed.deploy_to_yield_usdc
      ? t.deploy(i.proposed.deploy_to_yield_usdc, i.proposal === "conservative")
      : i.proposed.recall_from_yield_usdc
        ? t.recall(i.proposed.recall_from_yield_usdc)
        : t.none;
    explanation = `${t.set(i)} ${move} ${t.after(i)}`;
  }
  return {
    title: blocked ? t.blockedTitle : t.title[i.proposal],
    explanation,
    risks: t.risks[blocked ? "blocked" : i.proposal],
    source: "template",
    ...(note ? { note } : {}),
  };
}

export const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

/**
 * Check an LLM answer: shape, ≤ 80 words, 1–3 risks, and the number guard.
 * Returns the reason it is rejected, or null when it can be shown.
 */
export function rejectReason(raw: unknown, input: ExplainInput): string | null {
  const o = raw as { title?: unknown; explanation?: unknown; risks?: unknown };
  if (!o || typeof o.title !== "string" || typeof o.explanation !== "string" || !Array.isArray(o.risks)) return "bad shape";
  if (!o.risks.every((r) => typeof r === "string")) return "bad shape";
  if (!o.title.trim() || !o.explanation.trim()) return "empty text";
  if (wordCount(o.explanation) > MAX_WORDS) return `explanation over ${MAX_WORDS} words`;
  if (o.risks.length < 1 || o.risks.length > MAX_RISKS) return `risks must be 1–${MAX_RISKS}`;
  const unknown = unknownNumbers([o.title, o.explanation, ...(o.risks as string[])], input);
  return unknown.length ? `numbers not in the input: ${unknown.join(", ")}` : null;
}
