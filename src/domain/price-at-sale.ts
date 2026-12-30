/** Prix de vente d'une vente envoyée après coup (hors ligne) : celui qui avait cours au moment de la vente, pas celui du jour de la synchronisation. */
export type PriceChange = { at: string; oldPrice: number; newPrice: number };
/** Ancienneté maximale d'un catalogue resté hors ligne dont le prix affiché reste accepté. */
export const STALE_CATALOG_DAYS = 7;

/** Prix en vigueur à l'instant `at` : l'ancien prix du premier changement postérieur, sinon le prix actuel. */
export function priceAt(current: number, changes: PriceChange[], at: string): number {
  const later = changes.filter((c) => c.at > at).sort((a, b) => a.at.localeCompare(b.at))[0];
  return later ? later.oldPrice : current;
}

/** `seen` = prix affiché à la caisse : retenu seulement s'il a réellement eu cours dans les jours précédant la vente (jamais un prix inventé). */
export function salePrice(current: number, changes: PriceChange[], soldAt: string, seen?: number): number {
  const at = priceAt(current, changes, soldAt);
  if (seen === undefined || seen === at) return at;
  const from = new Date(Date.parse(soldAt) - STALE_CATALOG_DAYS * 86_400_000).toISOString();
  const inWindow = [priceAt(current, changes, from), ...changes.filter((c) => c.at > from && c.at <= soldAt).map((c) => c.newPrice)];
  return inWindow.includes(seen) ? seen : at;
}
