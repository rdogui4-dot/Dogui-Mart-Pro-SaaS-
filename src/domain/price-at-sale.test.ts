import { describe, expect, it } from "vitest";
import { priceAt, salePrice } from "./price-at-sale";

const day = (d: number) => `2026-12-${String(d).padStart(2, "0")}T10:00:00.000Z`;
const changes = [{ at: day(10), oldPrice: 1000, newPrice: 1200 }, { at: day(20), oldPrice: 1200, newPrice: 800 }];
describe("prix au moment de la vente", () => {
  it("prix en vigueur selon la date", () => { expect(priceAt(800, changes, day(5))).toBe(1000); expect(priceAt(800, changes, day(15))).toBe(1200); expect(priceAt(800, changes, day(25))).toBe(800); });
  it("sans historique : prix actuel", () => { expect(salePrice(500, [], day(5))).toBe(500); });
  it("catalogue pas à jour depuis peu : prix affiché retenu", () => { expect(salePrice(800, changes, day(12), 1000)).toBe(1000); });
  it("prix affiché trop ancien ou inventé : refusé", () => { expect(salePrice(800, changes, day(28), 1000)).toBe(800); expect(salePrice(800, changes, day(12), 1)).toBe(1200); });
  it("un prix futur n'est pas accepté", () => { expect(salePrice(800, changes, day(8), 1200)).toBe(1000); });
});
