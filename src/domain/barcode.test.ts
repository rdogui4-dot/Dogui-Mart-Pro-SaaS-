import { describe, expect, it } from "vitest";
import { code128, ean13, ean13Check, encodeBarcode, internalEan13, isEan13 } from "./barcode";
import { LABEL_FORMATS, labelSlot, layoutLabel, moduleWidth } from "./labels";

describe("codes-barres", () => {
  it("clé EAN-13", () => { expect(ean13Check("400638133393")).toBe(1); expect(isEan13("4006381333931")).toBe(true); expect(isEan13("4006381333932")).toBe(false); });
  it("code interne : préfixe 20, valide, 13 chiffres", () => { for (const n of [0, 7, 1e12 + 5]) { const c = internalEan13(n); expect(c).toMatch(/^20\d{11}$/); expect(isEan13(c)).toBe(true); } });
  it("EAN-13 : 95 modules", () => { expect(ean13("4006381333931")!.modules).toHaveLength(95); });
  it("Code 128 : départ, données, clé, arrêt", () => { expect(code128("AB")!.modules).toHaveLength(4 * 11 + 13); });
  it("refuse le texte non imprimable", () => { expect(code128("é")).toBeNull(); expect(code128("")).toBeNull(); });
  it("choisit EAN-13 si possible", () => { expect(encodeBarcode("4006381333931")!.symbology).toBe("ean13"); expect(encodeBarcode("PIL0")!.symbology).toBe("code128"); });
});
describe("étiquettes", () => {
  const item = { key: "a", name: "Riz parfumé 5 kg", price: 4500, barcode: "2000000000015", sku: "DMP-000001-26" };
  it("tout tient dans l'étiquette", () => {
    for (const f of LABEL_FORMATS) for (const kind of ["price", "product"] as const) for (const s of layoutLabel(item, kind, f)) {
      expect(s.x).toBeGreaterThanOrEqual(0); expect(s.y).toBeGreaterThanOrEqual(0); expect(s.x).toBeLessThan(f.w); expect(s.y).toBeLessThanOrEqual(f.h);
      if (s.t !== "text") { expect(s.x + s.w).toBeLessThanOrEqual(f.w); expect(s.y + s.h).toBeLessThanOrEqual(f.h); }
    }
  });
  it("un code interne reste lisible sur le plus petit rouleau", () => { expect(moduleWidth(item.barcode, LABEL_FORMATS[2])!).toBeGreaterThanOrEqual(0.19); });
  it("planche A4 : 24 par page", () => { expect(labelSlot(23, LABEL_FORMATS[0]).page).toBe(0); expect(labelSlot(24, LABEL_FORMATS[0])).toMatchObject({ page: 1, x: 0 }); });
});
