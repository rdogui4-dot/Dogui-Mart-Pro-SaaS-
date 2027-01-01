/** Grandes affichettes : titre choisi automatiquement (règles validées par le commerçant) et contenu, sans dessin. */
import { endText, noLabelReason, promoLabels, type PromoArticle, type PromoContext } from "./promo-labels";
import { plainMoney } from "./documents";
import { familyOf, utcToZoned, type Promo } from "./promotions";
import { reducedPrice } from "./markdown";

export const SHORT_DAYS = 7, DEEP_PCT = 50;
export type PosterTitle = "SUPER DEAL" | "COUP SÛR" | "FLASH" | "PRIX CHOC";
export type Poster =
  | { key: string; kind: "item"; title: PosterTitle; badge: string; name: string; oldPrice: number; price: number; per: string; until: string; barcode?: string }
  | { key: string; kind: "cart"; title: "SUPER DEAL"; badge: string; minCart: number; notes: string[]; until: string };

export function posterTitle(x: { cart?: boolean; pct: number; days?: number }): PosterTitle {
  if (x.cart) return "SUPER DEAL";
  if (x.pct >= DEEP_PCT) return "COUP SÛR";
  return x.days === undefined || x.days <= SHORT_DAYS ? "FLASH" : "PRIX CHOC";
}
const daysOf = (p: Pick<Promo, "startAt" | "endAt">) => (Date.parse(p.endAt) - Date.parse(p.startAt)) / 86_400_000;
const dayFr = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const untilOf = (p: Promo, c: PromoContext) => {
  const now = (c.now ?? new Date()).getTime();
  return Date.parse(p.startAt) > now ? `Du ${dayFr(utcToZoned(p.startAt, c.tz))} au ${endText(p.endAt, c.tz)}` : `Jusqu'au ${endText(p.endAt, c.tz)}`;
};

/** Raison pour laquelle cette offre ne peut pas être affichée ; `null` si l'affichette est fiable. */
export function noPosterReason(p: Promo, shopId: string): string | null {
  if (familyOf(p) !== "cart") return noLabelReason(p, shopId);
  // le panier minimum est écrit sur l'affichette : les autres conditions restent éliminatoires
  const { minCart, ...rest } = p;
  if (p.kind === "price" || !minCart) return "l'offre n'a pas de panier minimum à annoncer";
  return noLabelReason({ ...rest, family: "simple" }, shopId);
}

export function promoPosters(p: Promo, articles: PromoArticle[], c: PromoContext & { maxCartPct?: number | null }): Poster[] {
  if (noPosterReason(p, c.shopId)) return [];
  const until = untilOf(p, c);
  if (familyOf(p) === "cart") {
    const value = p.storeOverrides?.[c.shopId]?.value ?? p.value;
    const pct = p.kind === "percent" ? Math.min(value, c.maxCartPct ?? 100) : 0;
    const notes = [p.maxCartDiscount !== undefined ? `Remise limitée à ${plainMoney(p.maxCartDiscount)}` : "", p.excludeIds?.length ? "Hors articles exclus de l'offre" : "", p.stackable ? "" : "Non cumulable avec une autre remise"].filter(Boolean);
    return [{ key: p.id, kind: "cart", title: "SUPER DEAL", badge: p.kind === "percent" ? `-${pct} %` : `-${plainMoney(value).replace(/\s?FCFA$/, "")} F`, minCart: p.minCart!, notes, until }];
  }
  return promoLabels(p, articles, c).map((l) => {
    const pct = ((l.oldPrice! - l.price) * 100) / l.oldPrice!;
    return { key: l.key, kind: "item" as const, title: posterTitle({ pct, days: daysOf(p) }), badge: `-${Math.max(1, Math.round(pct))} %`, name: l.name, oldPrice: l.oldPrice!, price: l.price, per: perOf(l.unit), until, barcode: l.barcode };
  });
}
const perOf = (unit?: string) => (unit && unit !== "piece" ? ` / ${unit}` : "");

export function markdownPoster(x: { lotId: string; name: string; price: number; pct: number; unit?: string; barcode?: string; expiresAt: string }): Poster {
  return { key: x.lotId, kind: "item", title: posterTitle({ pct: x.pct }), badge: `-${x.pct} %`, name: x.name, oldPrice: x.price, price: reducedPrice(x.price, x.pct), per: perOf(x.unit), until: `À consommer avant le ${dayFr(x.expiresAt)}`, barcode: x.barcode || undefined };
}

/** A6 : 4 par feuille A4 ; A5 : 2 par feuille A4 couchée. Millimètres. */
export const POSTER_FORMATS = [
  { id: "a6", label: "A6 — 105 × 148 mm (4 par feuille A4)", w: 105, h: 148.5, page: [210, 297] as const, cols: 2, rows: 2 },
  { id: "a5", label: "A5 — 148 × 210 mm (2 par feuille A4)", w: 148.5, h: 210, page: [297, 210] as const, cols: 2, rows: 1 },
] as const;
export type PosterFormat = (typeof POSTER_FORMATS)[number];
export const MAX_POSTERS = 200;
export function posterSlot(n: number, f: PosterFormat): { page: number; x: number; y: number } {
  const per = f.cols * f.rows; const i = n % per;
  return { page: Math.floor(n / per), x: (i % f.cols) * f.w, y: Math.floor(i / f.cols) * f.h };
}
