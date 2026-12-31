import { encodeBarcode } from "./barcode";
import { plainMoney } from "./documents";

/** Mise en page des étiquettes (millimètres), commune à l'aperçu à l'écran et au PDF. */
export const LABEL_FORMATS = [
  { id: "a4", label: "Planche A4 — 24 étiquettes de 70 × 37 mm", w: 70, h: 37, page: [210, 297] as const, cols: 3, rows: 8, color: true },
  { id: "r50", label: "Rouleau 50 × 30 mm", w: 50, h: 30, page: null, cols: 1, rows: 1, color: false },
  { id: "r40", label: "Rouleau 40 × 30 mm", w: 40, h: 30, page: null, cols: 1, rows: 1, color: false },
] as const;
export type LabelFormat = (typeof LABEL_FORMATS)[number];
export type LabelKind = "price" | "product" | "markdown" | "promo";
export type LabelItem = { key: string; name: string; price: number; unit?: string; sku?: string; barcode?: string; lot?: string; expiresAt?: string; oldPrice?: number; pct?: number; badge?: string; validity?: string };
export type Shape =
  | { t: "rect"; x: number; y: number; w: number; h: number }
  | { t: "tag"; x: number; y: number; w: number; h: number; color: "orange" | "black" }
  | { t: "text"; x: number; y: number; text: string; size: number; bold?: boolean; color?: "white" };
export const MAX_LABELS = 2000;
/** Largeur minimale d'une barre lisible de façon fiable. */
export const MIN_MODULE_MM = 0.19;

const fit = (s: string, width: number, size: number) => { const max = Math.floor(width / (size * 0.52)); return s.length <= max ? s : `${s.slice(0, Math.max(1, max - 1))}…`; };
/** Nom sur deux lignes au plus. */
function wrap(s: string, width: number, size: number): string[] {
  const max = Math.floor(width / (size * 0.52)); if (s.length <= max) return [s];
  const cut = s.lastIndexOf(" ", max); const at = cut > max / 2 ? cut : max;
  return [s.slice(0, at), fit(s.slice(at).trim(), width, size)];
}
const dateFr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
/** Étiquette prix au style étiquette ; rend le bas du dessin. */
function priceTag(out: Shape[], item: LabelItem, f: LabelFormat, y: number, max: number): number {
  const x = 2, width = f.w - 4; const text = `${plainMoney(item.price)}${item.unit && item.unit !== "piece" ? ` / ${item.unit}` : ""}`;
  const size = Math.min(max, (width - 6) / (text.length * 0.6)); const h = size * 1.35;
  out.push({ t: "tag", x, y: y + 1.2, w: Math.min(width, text.length * size * 0.6 + 6), h, color: f.color ? "orange" : "black" });
  out.push({ t: "text", x: x + 4.5, y: y + 1.2 + h / 2 + size * 0.35, text, size, bold: true, color: "white" });
  return y + 1.2 + h;
}

/** Largeur d'un module dans ce format ; `null` sans code ou code non imprimable. */
export function moduleWidth(code: string | undefined, f: LabelFormat): number | null {
  const b = code ? encodeBarcode(code) : null; return b ? Math.min(0.4, (f.w - 3) / (b.modules.length + b.quietLeft + b.quietRight)) : null;
}

export function layoutLabel(item: LabelItem, kind: LabelKind, f: LabelFormat): Shape[] {
  const out: Shape[] = []; const x = 2, width = f.w - 4;
  const nameSize = f.w >= 50 ? 3.2 : 2.8; let y = 1.5;
  // démarque : une seule ligne de nom, la place va aux deux prix, à la date et au code-barres
  for (const line of kind === "markdown" || kind === "promo" ? [fit(item.name, width, nameSize)] : wrap(item.name, width, nameSize)) { y += nameSize; out.push({ t: "text", x, y, text: line, size: nameSize, bold: true }); }
  if (kind === "price") y = priceTag(out, item, f, y, f.w >= 50 ? 7 : 6);
  else if (kind === "markdown" || kind === "promo") {
    const size = 2.8; const old = plainMoney(item.oldPrice ?? item.price); y += 3.3;
    out.push({ t: "text", x, y, text: old, size });
    out.push({ t: "rect", x, y: y - size * 0.34, w: old.length * size * 0.54, h: 0.3 });
    out.push({ t: "text", x: Math.max(x + old.length * size * 0.54 + 2, f.w - 2 - 12), y, text: item.badge ?? `-${item.pct} %`, size: 3.4, bold: true });
    y = priceTag(out, item, f, y - 0.4, f.w >= 50 ? 6 : 5);
    const until = item.validity ?? (item.expiresAt ? `À consommer avant le ${dateFr(item.expiresAt)}` : "");
    if (until) { y += 2.8; out.push({ t: "text", x, y, text: fit(until, width, 2.2), size: 2.2 }); }
  } else {
    const info = [item.sku ? `Réf. ${item.sku}` : "", item.lot ? `Lot ${item.lot}` : "", item.expiresAt ? `Exp. ${dateFr(item.expiresAt)}` : ""].filter(Boolean).join(" · ");
    if (info) { y += 3.2; out.push({ t: "text", x, y, text: fit(info, width, 2.3), size: 2.3 }); }
  }
  const mod = moduleWidth(item.barcode, f); const code = item.barcode ? encodeBarcode(item.barcode) : null;
  if (code && mod && mod >= MIN_MODULE_MM) {
    const top = y + 1.2; const height = Math.max(5, f.h - top - 4.2); const total = (code.modules.length + code.quietLeft + code.quietRight) * mod;
    let at = (f.w - total) / 2 + code.quietLeft * mod;
    for (const run of code.modules.match(/1+|0+/g)!) { if (run[0] === "1") out.push({ t: "rect", x: at, y: top, w: run.length * mod, h: height }); at += run.length * mod; }
    out.push({ t: "text", x: Math.max(1, f.w / 2 - item.barcode!.length * 0.7), y: top + height + 2.8, text: item.barcode!, size: 2.5 });
  }
  return out;
}

/** Position de la n-ième étiquette : page et coin haut gauche. */
export function labelSlot(n: number, f: LabelFormat): { page: number; x: number; y: number } {
  if (!f.page) return { page: n, x: 0, y: 0 };
  const per = f.cols * f.rows; const i = n % per; const top = (f.page[1] - f.rows * f.h) / 2;
  return { page: Math.floor(n / per), x: (i % f.cols) * f.w, y: top + Math.floor(i / f.cols) * f.h };
}
