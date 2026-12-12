import { describe, expect, it } from "vitest";
import { allowedNumbers, canonical, numbersIn, unknownNumbers } from "./guard";
import { rejectReason, type ExplainInput } from "./explain";

describe("canonical / numbersIn", () => {
  it("normalises formatting, not value", () => {
    expect(["8.00", "8", "008", "1,036.870", "−20", "+12", "0.00", "-0"].map(canonical)).toEqual(["8", "8", "8", "1036.87", "-20", "+12", "0", "0"]);
  });
  it("finds numbers in text; signs only at the start of a token", () => {
    expect(numbersIn("Haircut 12.00% (now 8%), deploy 1,296.00 USDC; −20% shock")).toEqual(["12", "8", "1296", "-20"]);
    expect(numbersIn("due 2027-04-21, a 35-day window")).toEqual(["2027", "4", "21", "35"]);
    expect(numbersIn("no numbers here")).toEqual([]);
  });
});

describe("unknownNumbers", () => {
  const input = { haircut: "12.00%", liquid: "50.40", scenario: "Local currency −20% (devaluation)", up: "+12%", days: 129, due: "2027-04-21" };

  it("accepts numbers copied from the input in any equivalent formatting", () => {
    expect(unknownNumbers(["Haircut 12% keeps 50.4 USDC liquid for 129 days, first gap April 21, 2027."], input)).toEqual([]);
    expect(unknownNumbers(["A 20% devaluation", "a −20% move", "+12% stronger"], input)).toEqual([]);
  });

  it("rejects any invented or altered number", () => {
    expect(unknownNumbers(["Haircut 12.5%"], input)).toEqual(["12.5"]);
    expect(unknownNumbers(["about 50 USDC"], input)).toEqual(["50"]); // rounded
    expect(unknownNumbers(["roughly 130 days"], input)).toEqual(["130"]);
    expect(unknownNumbers(["−12% weaker"], input)).toEqual(["-12"]); // sign flipped
    expect(unknownNumbers(["descuento de 12,00%"], input)).toEqual(["1200"]); // decimal comma not accepted
  });

  it("checks every text passed (title, explanation, risks)", () => {
    expect(unknownNumbers(["ok 12%", "fine", "risk in 3 months"], input)).toEqual(["3"]);
  });

  it("collects numbers from nested arrays/objects, not keys", () => {
    const s = allowedNumbers({ a: [{ b: "7.50 USDC" }], k2: 3n, "999": null });
    expect([...s].sort()).toEqual(["3", "7.5"]);
  });
});

describe("rejectReason", () => {
  const input = { proposed: { fx_haircut: "12.00%" } } as unknown as ExplainInput;
  const ok = { title: "Safe", explanation: "Sets the haircut to 12%.", risks: ["Currency moves."] };

  it("accepts a valid answer", () => expect(rejectReason(ok, input)).toBeNull());
  it("bad shape", () => {
    expect(rejectReason(null, input)).toBe("bad shape");
    expect(rejectReason({ ...ok, risks: "x" }, input)).toBe("bad shape");
    expect(rejectReason({ ...ok, risks: [1] }, input)).toBe("bad shape");
    expect(rejectReason({ ...ok, title: " " }, input)).toBe("empty text");
  });
  it("length limits", () => {
    expect(rejectReason({ ...ok, explanation: "word ".repeat(81) }, input)).toMatch(/80 words/);
    expect(rejectReason({ ...ok, risks: [] }, input)).toMatch(/risks/);
    expect(rejectReason({ ...ok, risks: ["a", "b", "c", "d"] }, input)).toMatch(/risks/);
  });
  it("number guard on title and risks too", () => {
    expect(rejectReason({ ...ok, title: "Safe 15%" }, input)).toBe("numbers not in the input: 15");
    expect(rejectReason({ ...ok, risks: ["Lose 5 USDC"] }, input)).toBe("numbers not in the input: 5");
  });
});
