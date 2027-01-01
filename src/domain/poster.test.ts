import { describe, expect, it } from "vitest";
import { markdownPoster, noPosterReason, posterSlot, posterTitle, promoPosters, POSTER_FORMATS } from "./poster";
import type { Promo } from "./promotions";

const P = (o: Partial<Promo> = {}): Promo => ({ id: "p", name: "Promo", kind: "percent", scope: "items", value: 35, itemIds: ["a"], startAt: "2027-01-01T00:00:00Z", endAt: "2027-01-08T00:00:00Z", status: "enabled", usageCount: 0, priority: 0, allowBelowMargin: true, createdAt: "2027-01-01T00:00:00Z", ...o });
const art = { key: "a", productId: "a", name: "Bière", price: 990, barcode: "2000000000015" };
const ctx = { shopId: "s", pro: true, tz: "Africa/Dakar", minMarginPct: 0, now: new Date("2027-01-02T10:00:00Z") };
const title = (o: Partial<Promo>) => promoPosters(P(o), [art], ctx)[0]!.title;

describe("grandes affichettes", () => {
  it("titre : courte, longue, baisse profonde, panier", () => {
    expect(title({})).toBe("FLASH");
    expect(title({ endAt: "2027-01-08T00:01:00Z" })).toBe("PRIX CHOC");
    expect(title({ value: 50, endAt: "2027-03-01T00:00:00Z" })).toBe("COUP SÛR");
    expect(title({ value: 80 })).toBe("COUP SÛR");
    expect(title({ value: 49 })).toBe("FLASH");
    expect(posterTitle({ cart: true, pct: 60 })).toBe("SUPER DEAL");
  });
  it("panier : remise et minimum, plafonds annoncés ; conditions cachées refusées", () => {
    const cart = { family: "cart" as const, value: 20, minCart: 10_000, itemIds: [] };
    expect(promoPosters(P({ ...cart, maxCartDiscount: 2000 }), [art], { ...ctx, maxCartPct: 10 })[0]).toMatchObject({ title: "SUPER DEAL", badge: "-10 %", minCart: 10_000, until: "Jusqu'au 07/01/2027" });
    for (const o of [{ requiresCoupon: true }, { usageLimit: 5 }, { customerRules: { categories: ["vip"], customerIds: [], loyalty: [] } }]) expect(noPosterReason(P({ ...cart, ...o }), "s")).toBeTruthy();
    expect(noPosterReason(P(cart), "s")).toBeNull();
  });
  it("démarque : prix de la Caisse ; quatre A6 ou deux A5 par feuille", () => {
    expect(markdownPoster({ lotId: "l", name: "Yaourt", price: 990, pct: 35, expiresAt: "2027-01-05" })).toMatchObject({ title: "FLASH", price: 643, until: "À consommer avant le 05/01/2027" });
    expect([0, 3, 4].map((n) => posterSlot(n, POSTER_FORMATS[0]))).toMatchObject([{ page: 0, x: 0, y: 0 }, { page: 0, x: 105, y: 148.5 }, { page: 1, x: 0, y: 0 }]);
    expect(posterSlot(2, POSTER_FORMATS[1]).page).toBe(1);
  });
});
