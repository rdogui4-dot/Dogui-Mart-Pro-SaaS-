import { describe, expect, it } from "vitest";
import { endText, noLabelReason, promoLabels, type PromoArticle } from "./promo-labels";
import type { Promo } from "./promotions";
import { LABEL_FORMATS, layoutLabel } from "./labels";

const P = (o: Partial<Promo> = {}): Promo => ({ id: "p", name: "Promo", kind: "percent", scope: "items", value: 35, itemIds: ["a"], startAt: "2027-01-01T00:00:00Z", endAt: "2027-01-11T00:00:00Z", status: "enabled", usageCount: 0, priority: 0, allowBelowMargin: true, createdAt: "2027-01-01T00:00:00Z", ...o });
const a: PromoArticle = { key: "a", productId: "a", name: "Bière Jade Bio 25cl", price: 990, barcode: "2000000000015" };
const ctx = { shopId: "s", pro: false, tz: "Africa/Dakar", minMarginPct: 0, now: new Date("2027-01-02T10:00:00Z") };

describe("étiquettes de promotion", () => {
  it("prix et date comme à la Caisse ; programmée : début et fin", () => {
    expect(promoLabels(P(), [a, { ...a, key: "b", productId: "b" }], ctx)).toMatchObject([{ key: "a", price: 643, oldPrice: 990, badge: "-35 %", validity: "Jusqu'au 10/01/2027" }]);
    expect(promoLabels(P({ kind: "price", value: 800, startAt: "2027-01-05T00:00:00Z" }), [a], ctx)[0]).toMatchObject({ price: 800, badge: "PROMO", validity: "Du 05/01 au 10/01/2027" });
    expect(endText("2027-01-10T18:00:00Z", "Africa/Dakar")).toBe("10/01/2027 18:00");
    expect(endText("2027-01-10T23:59:00Z", "Africa/Dakar")).toBe("10/01/2027");
  });
  it("aucun prix affiché quand la Caisse pourrait le refuser", () => {
    for (const o of [{ family: "cart" as const }, { requiresCoupon: true }, { minQty: 2 }, { minCart: 5000 }, { usageLimit: 10 }, { customerRules: { categories: ["vip"], customerIds: [], loyalty: [] } }, { storeScope: "some" as const, shopIds: ["autre"] }]) {
      expect(noLabelReason(P(o), "s")).toBeTruthy(); expect(promoLabels(P(o), [a], ctx)).toEqual([]);
    }
    // sous la marge minimale de la boutique : la Caisse refuse, pas d'étiquette
    expect(promoLabels(P({ allowBelowMargin: false }), [{ ...a, cost: 900 }], ctx)).toEqual([]);
  });
  it("tient dans les trois formats", () => {
    const item = promoLabels(P({ startAt: "2027-01-05T00:00:00Z", endAt: "2027-01-10T18:00:00Z" }), [a], ctx)[0]!;
    for (const f of LABEL_FORMATS) {
      const shapes = layoutLabel(item, "promo", f); const texts = shapes.flatMap((s) => (s.t === "text" ? [s.text] : [])).join("|");
      expect(texts).toContain("Du 05/01 au 10/01/2027 18:00"); expect(Math.max(...shapes.map((s) => s.y + ("h" in s ? s.h : 0)))).toBeLessThanOrEqual(f.h);
    }
  });
});
