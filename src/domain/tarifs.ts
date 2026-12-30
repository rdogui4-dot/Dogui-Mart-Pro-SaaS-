/** Gestion Tarifaire : quand revoir un prix après une réception, quel prix conseiller, et ce qu'un délégué peut changer. */
export const REVIEW_THRESHOLD_PCT = 3;
export const ROUND_STEP = 25;
export const DELEGATE_MAX_PCT = 10;
export const POSTPONE_DAYS = 7;
export const REVIEW_WINDOW_DAYS = 90;

export const roundUp = (n: number): number => Math.ceil(n / ROUND_STEP - 1e-9) * ROUND_STEP;
/** Marge en % du prix de vente ; `null` sans coût connu. */
export const marginPct = (price: number, cost: number): number | null => (price > 0 && cost > 0 ? Math.round(((price - cost) / price) * 1000) / 10 : null);

export type ReviewReason = "loss" | "margin" | "cost_up" | "cost_down";
export function reviewReason(price: number, costBefore: number, costAfter: number, minPct: number): ReviewReason | null {
  if (costAfter <= 0) return null;
  if (price < costAfter) return "loss";
  if (minPct > 0 && (marginPct(price, costAfter) ?? 100) < minPct) return "margin";
  if (costBefore > 0 && Math.abs(costAfter - costBefore) / costBefore * 100 >= REVIEW_THRESHOLD_PCT) return costAfter > costBefore ? "cost_up" : "cost_down";
  return null;
}
/** Garde le rapport prix / coût d'avant la réception, sans descendre sous la marge minimale ni sous le coût. */
export function suggestedPrice(price: number, costBefore: number, costAfter: number, minPct: number): number {
  const floor = costAfter / (1 - Math.min(Math.max(minPct, 0), 90) / 100);
  const keep = costBefore > 0 && price > 0 ? price * (costAfter / costBefore) : price;
  return roundUp(Math.max(keep, floor));
}
/** Motif du refus d'un changement fait par un délégué, ou `null` s'il est permis. */
export function delegateRefusal(oldPrice: number, newPrice: number, cost: number): string | null {
  if (cost > 0 && newPrice < cost) return "Vendre sous le coût demande l'accord du propriétaire ou du gérant.";
  if (oldPrice > 0 && Math.abs(newPrice - oldPrice) * 100 > oldPrice * DELEGATE_MAX_PCT) return `Un délégué peut changer un prix de ${DELEGATE_MAX_PCT} % au plus : demandez au gérant.`;
  return null;
}
