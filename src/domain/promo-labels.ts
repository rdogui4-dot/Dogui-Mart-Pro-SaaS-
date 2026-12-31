/** Étiquettes de rayon d'une promotion : seulement quand le prix vaut pour tout client dès une unité, calculé par le moteur de la Caisse. */
import type { LabelItem } from "./labels";
import { evaluatePromotions, familyOf, utcToZoned, type Promo } from "./promotions";

export type PromoArticle = { key: string; productId: string; variantId?: string; name: string; category?: string; sku?: string; productSku?: string; barcode?: string; unit?: string; price: number; cost?: number };
export type PromoContext = { shopId: string; pro: boolean; tz: string; minMarginPct: number; maxLinePct?: number | null; now?: Date };

/** Raison pour laquelle aucun prix ne peut être affiché ; `null` si l'étiquette est fiable. */
export function noLabelReason(p: Promo, shopId: string): string | null {
  const cr = p.customerRules;
  if (familyOf(p) !== "simple") return "l'offre dépend du contenu du panier";
  if (p.requiresCoupon) return "un coupon est exigé";
  if (cr && (cr.categories.length || cr.customerIds.length || cr.loyalty.length || cr.newDays)) return "elle est réservée à certains clients";
  if ((p.minQty ?? 1) > 1) return "une quantité minimale est exigée";
  if (p.minCart !== undefined) return "un montant minimal de panier est exigé";
  if (p.usageLimit !== undefined || p.perCustomerLimit !== undefined || p.budget !== undefined || p.storeOverrides?.[shopId]?.budget !== undefined) return "son nombre d'utilisations ou son budget est limité";
  if ((p.storeScope === "some" && !(p.shopIds ?? []).includes(shopId)) || p.storeOverrides?.[shopId]?.enabled === false) return "elle ne s'applique pas dans ce magasin";
  return null;
}

const dayFr = (local: string) => local.slice(0, 10).split("-").reverse().join("/");
/** Fin lisible : minuit désigne la veille ; l'heure n'est écrite que si l'offre s'arrête en journée. */
export function endText(endAt: string, tz: string): string {
  const local = utcToZoned(endAt, tz); const time = local.slice(11);
  if (time === "00:00") return dayFr(utcToZoned(new Date(Date.parse(endAt) - 60_000).toISOString(), tz));
  return time >= "23:00" ? dayFr(local) : `${dayFr(local)} ${time}`;
}

export function promoLabels(p: Promo, articles: PromoArticle[], c: PromoContext): LabelItem[] {
  if (noLabelReason(p, c.shopId)) return [];
  const now = c.now ?? new Date(); const at = new Date(Math.max(now.getTime(), Date.parse(p.startAt)));
  const validity = Date.parse(p.startAt) > now.getTime() ? `Du ${dayFr(utcToZoned(p.startAt, c.tz)).slice(0, 5)} au ${endText(p.endAt, c.tz)}` : `Jusqu'au ${endText(p.endAt, c.tz)}`;
  return articles.flatMap((a) => {
    const r = evaluatePromotions([p], [{ index: 0, productId: a.productId, keys: [...(a.variantId ? [a.variantId] : []), ...(a.productSku ? [`sku:${a.productSku}`] : [])], category: a.category, qty: 1, baseAmount: a.price, unitCost: a.cost, eligible: true }],
      { now: at, shopId: c.shopId, pro: c.pro, minMarginPct: c.minMarginPct, ...(c.pro && c.maxLinePct != null ? { maxLinePct: c.maxLinePct } : {}) });
    const off = r.lines[0]?.discount ?? 0; if (off <= 0) return [];
    const pct = Math.round((off * 100) / a.price);
    return [{ key: a.key, name: a.name, sku: a.sku, barcode: a.barcode, unit: a.unit, price: a.price - off, oldPrice: a.price, badge: p.kind === "percent" && pct >= 1 ? `-${pct} %` : "PROMO", validity }];
  });
}
