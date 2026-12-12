import "server-only";
// LLM explanation of an agent proposal (docs/03 §4 step 4). Provider from env:
//   LLM_PROVIDER=anthropic (default) | none   LLM_MODEL (default claude-opus-5-5)   LLM_API_KEY
// The model only writes words around numbers the engine already computed; any answer that fails
// rejectReason() (shape, length, number guard) is replaced by the template. Never throws.
import Anthropic from "@anthropic-ai/sdk";
import {
  LANGUAGE_NAME,
  MAX_RISKS,
  MAX_WORDS,
  rejectReason,
  templateExplanation,
  type ExplainInput,
  type Explanation,
  type Lang,
} from "@/lib/agent/explain";

const DEFAULT_MODEL = "claude-opus-5-5";

export interface LlmInfo {
  provider: "anthropic" | "none";
  model: string | null;
  /** False when no key is configured: every explanation is the template. */
  enabled: boolean;
}

export function llmInfo(): LlmInfo {
  const provider = (process.env.LLM_PROVIDER || "anthropic").toLowerCase();
  if (provider !== "anthropic") return { provider: "none", model: null, enabled: false };
  const key = process.env.LLM_API_KEY || process.env.ANTHROPIC_API_KEY;
  return { provider: "anthropic", model: process.env.LLM_MODEL || DEFAULT_MODEL, enabled: Boolean(key) };
}

const SYSTEM = `You explain a cash-reserve proposal for a rent vault to the tenant who owns it.
The user message is JSON computed by a deterministic engine. Rules:
- Use only numbers that appear in the JSON, copied exactly (same digits; "." as decimal separator in every language). Never compute, round, convert, estimate or invent a number, percentage or date.
- If contract_check is "blocked", say plainly that the smart contract will reject it and name revert_reason; nothing changes.
- Plain words, no jargon beyond "haircut", "reserve", "yield pool". No advice beyond the proposal.
- title: at most 8 words. explanation: at most ${MAX_WORDS} words. risks: 1 to ${MAX_RISKS} short items.
- Reply with only one JSON object {"title": string, "explanation": string, "risks": string[]}: no markdown, no other text.`;

const SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string" },
    explanation: { type: "string" },
    risks: { type: "array", items: { type: "string" } },
  },
  required: ["title", "explanation", "risks"],
  additionalProperties: false,
};

let client: Anthropic | null = null;
const cache = new Map<string, Promise<Explanation>>();
const CACHE_MAX = 100;

/** One explanation per (model, language, input); the same vault state is explained once per process. */
export function explain(input: ExplainInput, lang: Lang): Promise<Explanation> {
  const info = llmInfo();
  if (!info.enabled) {
    return Promise.resolve(templateExplanation(input, lang, info.provider === "none" ? "LLM disabled" : "no LLM key configured"));
  }
  const key = `${info.model}|${lang}|${JSON.stringify(input)}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = callLlm(info.model!, input, lang);
    cache.set(key, hit);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
    // Do not keep fallbacks caused by transient errors.
    void hit.then((e) => {
      if (e.source === "template" && e.note?.startsWith("LLM error")) cache.delete(key);
    });
  }
  return hit;
}

async function callLlm(model: string, input: ExplainInput, lang: Lang): Promise<Explanation> {
  try {
    client ??= new Anthropic({
      ...(process.env.LLM_API_KEY ? { apiKey: process.env.LLM_API_KEY } : {}),
      timeout: 30_000,
      maxRetries: 1,
    });
    const res = await client.messages.create({
      model,
      max_tokens: 8000,
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content: `Write in ${LANGUAGE_NAME[lang]}.\n\n${JSON.stringify(input, null, 2)}` }],
    });
    if (res.stop_reason !== "end_turn") return templateExplanation(input, lang, `LLM stopped: ${res.stop_reason}`);
    const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    let parsed: unknown;
    try {
      parsed = parseJsonObject(text);
    } catch {
      const kinds = res.content.map((b) => b.type).join(",");
      const host = new URL(client.baseURL).host;
      console.warn(
        `[agent] LLM answer not JSON (host ${host}, model ${res.model}, stop ${res.stop_reason}, blocks ${kinds}): ${JSON.stringify(text.slice(0, 160))}`,
      );
      return templateExplanation(input, lang, "LLM answer was not JSON");
    }
    const reason = rejectReason(parsed, input);
    if (reason) {
      console.warn(`[agent] LLM explanation rejected (${reason}); using template`);
      return templateExplanation(input, lang, `guard: ${reason}`);
    }
    const o = parsed as { title: string; explanation: string; risks: string[] };
    return { title: o.title.trim(), explanation: o.explanation.trim(), risks: o.risks.map((r) => r.trim()), source: "llm", model: res.model };
  } catch (e) {
    const status = e instanceof Anthropic.APIError ? ` ${e.status ?? ""}`.trimEnd() : "";
    console.warn(`[agent] LLM call failed${status}: ${(e as Error).message}`);
    return templateExplanation(input, lang, `LLM error${status}`);
  }
}

/**
 * The JSON object in the answer. With output_config.format the whole text is JSON; some relays drop
 * that field and the model may wrap the object in a code fence, so take the outermost {...}.
 * Whatever comes out still goes through rejectReason().
 */
export function parseJsonObject(text: string): unknown {
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b < a) throw new SyntaxError("no JSON object");
  return JSON.parse(text.slice(a, b + 1));
}
