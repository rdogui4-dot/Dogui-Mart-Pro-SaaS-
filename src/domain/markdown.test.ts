import { describe, expect, it } from "vitest";
import { markdownDiscount, reducedPrice } from "./markdown";
import { LABEL_FORMATS, layoutLabel } from "./labels";

describe("étiquette de démarque", () => {
  it("prix affiché = prix encaissé à la Caisse, même sur un demi-franc", () => {
    expect(reducedPrice(990, 35)).toBe(643);
    for (const [price, pct] of [[990, 35], [1000, 50], [125, 20], [7, 50]] as const) expect(reducedPrice(price, pct)).toBe(price - markdownDiscount(price, 1, [{ qty: 1, pct }]));
  });
  it("deux prix, date et code-barres tiennent dans les trois formats", () => {
    for (const f of LABEL_FORMATS) {
      const shapes = layoutLabel({ key: "k", name: "Bière Jade Bio au nom vraiment très long 25cl", price: 643, oldPrice: 990, pct: 35, barcode: "2000000000015", expiresAt: "2027-01-05" }, "markdown", f);
      const texts = shapes.flatMap((s) => (s.t === "text" ? [s.text] : []));
      expect(texts.join("|")).toMatch(/990.*-35 %.*643.*05\/01\/2027.*2000000000015/);
      expect(Math.max(...shapes.map((s) => s.y + ("h" in s ? s.h : 0)))).toBeLessThanOrEqual(f.h);
    }
  });
});
