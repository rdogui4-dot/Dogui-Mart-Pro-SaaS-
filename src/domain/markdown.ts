/** Démarque de péremption : paliers conseillés (à confirmer) et remise sur la part d'une ligne servie par des lots démarqués. */
export type Palier = { days: number; pct: number };
export const DEFAULT_PALIERS: Palier[] = [{ days: 30, pct: 20 }, { days: 15, pct: 35 }, { days: 7, pct: 50 }];
export const MAX_MARKDOWN = 90;
export function validPaliers(x: unknown): Palier[] | null {
  if (!Array.isArray(x) || !x.length || x.length > 5) return null;
  const out = x.map((p) => ({ days: Number((p as Palier)?.days), pct: Number((p as Palier)?.pct) }));
  if (out.some((p) => !Number.isInteger(p.days) || p.days < 1 || p.days > 365 || !Number.isInteger(p.pct) || p.pct < 1 || p.pct > MAX_MARKDOWN)) return null;
  return new Set(out.map((p) => p.days)).size === out.length ? out.sort((a, b) => b.days - a.days) : null;
}
/** Palier le plus proche atteint ; `null` hors de la période d'alerte. */
export const suggestedPct = (daysLeft: number, paliers: Palier[]): number | null => [...paliers].sort((a, b) => a.days - b.days).find((p) => daysLeft <= p.days)?.pct ?? null;
/** Prix d'une unité démarquée, avec le même arrondi que la Caisse (écran et étiquette). */
export const reducedPrice = (price: number, pct: number): number => price - markdownDiscount(price, 1, [{ qty: 1, pct }]);
/** `lots` : dans l'ordre de sortie (celui qui expire en premier d'abord), quantités dans la même unité que `qty`. */
export function markdownDiscount(amount: number, qty: number, lots: { qty: number; pct: number }[]): number {
  let left = qty, discount = 0;
  for (const l of lots) { if (left <= 0) break; const take = Math.min(l.qty, left); if (take <= 0) continue; left -= take; discount += (amount * take * l.pct) / qty / 100; }
  return Math.round(discount);
}
