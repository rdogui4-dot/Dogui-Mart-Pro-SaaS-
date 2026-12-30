/** Gestion Tarifaire : quand revoir un prix après une réception, quel prix conseiller, et ce qu'un délégué peut changer. */
export const REVIEW_THRESHOLD_PCT = 3;
export const ROUND_STEP = 25;
export const DELEGATE_MAX_PCT = 10;
export const POSTPONE_DAYS = 7;
export const REVIEW_WINDOW_DAYS = 90;

export const roundUp = (n: number, step: number = ROUND_STEP): number => Math.ceil(n / step - 1e-9) * step;
export const ROUND_STEPS = [1, 5, 25, 50, 100] as const;
export type PriceSettings = { thresholdPct: number; roundStep: number; delegateMaxPct: number; categoryMargins: Record<string, number> };
export const DEFAULT_SETTINGS: PriceSettings = { thresholdPct: REVIEW_THRESHOLD_PCT, roundStep: ROUND_STEP, delegateMaxPct: DELEGATE_MAX_PCT, categoryMargins: {} };
export const MAX_CATEGORY_MARGINS = 20;
/** Réglages lus tels qu'enregistrés ; toute valeur absente ou hors limites reprend la valeur par défaut. */
export function parseSettings(raw: unknown): PriceSettings {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const int = (v: unknown, min: number, max: number, d: number) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : d);
  const cats = Object.entries((o.categoryMargins && typeof o.categoryMargins === "object" ? o.categoryMargins : {}) as Record<string, unknown>).filter(([k, v]) => k && Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 90).slice(0, MAX_CATEGORY_MARGINS);
  return { thresholdPct: int(o.thresholdPct, 1, 50, DEFAULT_SETTINGS.thresholdPct), roundStep: (ROUND_STEPS as readonly unknown[]).includes(o.roundStep) ? (o.roundStep as number) : DEFAULT_SETTINGS.roundStep, delegateMaxPct: int(o.delegateMaxPct, 1, 50, DEFAULT_SETTINGS.delegateMaxPct), categoryMargins: Object.fromEntries(cats) as Record<string, number> };
}
/** Prix d'une modification groupée : variation en %, ou marge visée (null sans coût). */
export function bulkPrice(price: number, cost: number, mode: "percent" | "margin", value: number, step: number): number | null {
  if (mode === "margin") return cost > 0 ? roundUp(cost / (1 - value / 100), step) : null;
  return price > 0 ? roundUp(price * (1 + value / 100), step) : null;
}
/** Marge en % du prix de vente ; `null` sans coût connu. */
export const marginPct = (price: number, cost: number): number | null => (price > 0 && cost > 0 ? Math.round(((price - cost) / price) * 1000) / 10 : null);

export type ReviewReason = "loss" | "margin" | "cost_up" | "cost_down";
export function reviewReason(price: number, costBefore: number, costAfter: number, minPct: number, thresholdPct: number = REVIEW_THRESHOLD_PCT): ReviewReason | null {
  if (costAfter <= 0) return null;
  if (price < costAfter) return "loss";
  if (minPct > 0 && (marginPct(price, costAfter) ?? 100) < minPct) return "margin";
  if (costBefore > 0 && Math.abs(costAfter - costBefore) / costBefore * 100 >= thresholdPct) return costAfter > costBefore ? "cost_up" : "cost_down";
  return null;
}
/** Garde le rapport prix / coût d'avant la réception, sans descendre sous la marge minimale ni sous le coût. */
export function suggestedPrice(price: number, costBefore: number, costAfter: number, minPct: number, step: number = ROUND_STEP): number {
  const floor = costAfter / (1 - Math.min(Math.max(minPct, 0), 90) / 100);
  const keep = costBefore > 0 && price > 0 ? price * (costAfter / costBefore) : price;
  return roundUp(Math.max(keep, floor), step);
}
/** Motif du refus d'un changement fait par un délégué, ou `null` s'il est permis. */
export function delegateRefusal(oldPrice: number, newPrice: number, cost: number, maxPct: number = DELEGATE_MAX_PCT): string | null {
  if (cost > 0 && newPrice < cost) return "Vendre sous le coût demande l'accord du propriétaire ou du gérant.";
  if (oldPrice > 0 && Math.abs(newPrice - oldPrice) * 100 > oldPrice * maxPct) return `Un délégué peut changer un prix de ${maxPct} % au plus : demandez au gérant.`;
  return null;
}
