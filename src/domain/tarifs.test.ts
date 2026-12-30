import { describe, expect, it } from "vitest";
import { delegateRefusal, reviewReason, roundUp, suggestedPrice } from "./tarifs";

describe("gestion tarifaire", () => {
  it("arrondi au multiple de 25 supérieur", () => { expect(roundUp(1201)).toBe(1225); expect(roundUp(1200)).toBe(1200); });
  it("motif de revue", () => {
    expect(reviewReason(1000, 700, 710, 0)).toBeNull(); expect(reviewReason(1000, 700, 750, 0)).toBe("cost_up"); expect(reviewReason(1000, 700, 600, 0)).toBe("cost_down");
    expect(reviewReason(1000, 700, 1100, 0)).toBe("loss"); expect(reviewReason(1000, 890, 900, 15)).toBe("margin"); expect(reviewReason(1000, 700, 0, 15)).toBeNull();
  });
  it("prix conseillé : marge gardée, plancher respecté", () => { expect(suggestedPrice(1000, 700, 800, 0)).toBe(1150); expect(suggestedPrice(1000, 990, 1000, 20)).toBe(1250); });
  it("limites du délégué", () => { expect(delegateRefusal(1000, 1100, 700)).toBeNull(); expect(delegateRefusal(1000, 1101, 700)).toContain("10 %"); expect(delegateRefusal(1000, 950, 960)).toContain("coût"); });
});
