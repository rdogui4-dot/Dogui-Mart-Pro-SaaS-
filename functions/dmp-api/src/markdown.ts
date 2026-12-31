import { DEFAULT_PALIERS, MAX_MARKDOWN, suggestedPct, validPaliers, type Palier } from "../../../src/domain/markdown";
import { fromScaled, scaleOf } from "../../../src/domain/quantity";
import { allocateFefo, daysUntil, trackingOf } from "../../../src/domain/tracking";
import { createHash } from "node:crypto";
import { needFeature } from "./articles";
import { lossRole } from "./losses";
import { expiredPolicyOf, lotsWithStock } from "./tracking";
import { HttpError, needModule, roleOf, type Ctx, type Store } from "./store";

const scope = (ctx: Ctx) => ({ tenantId: ctx.tenantId, shopId: ctx.shopId });
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 30);
const paliersId = (ctx: Ctx) => `mp${createHash("sha1").update(`${ctx.tenantId}|${ctx.shopId}`).digest("hex").slice(0, 30)}`;
const json = <T>(raw: unknown, or: T): T => { try { return JSON.parse(String(raw)) as T; } catch { return or; } };
// la date est écrite dans le détail : elle ne dépend pas de l'horodatage de la base
type Change = { lotId: string; productId: string; variantId: string; pct: number; at: string };
const today = () => new Date().toISOString().slice(0, 10);

/** Historique des démarques de la boutique, du plus ancien au plus récent : on ne modifie jamais une ligne, on en ajoute. */
export async function markdownHistory(store: Store, ctx: Ctx): Promise<Change[]> {
  return (await store.scan("audit_log", { ...scope(ctx), action: "lot.markdown" })).rows
    .flatMap((r) => { const d = json<Change | null>(r.detail, null); return d?.at ? [d] : []; })
    .sort((a, z) => a.at.localeCompare(z.at));
}
export const pctAt = (history: Change[], lotId: string, at: string): number => history.filter((c) => c.lotId === lotId && c.at <= at).at(-1)?.pct ?? 0;
/** Plus forte démarque qu'une caisse a pu afficher pour cet article dans les 7 jours précédant la vente (caisse hors ligne). */
export function recentMaxPct(history: Change[], productId: string, variantId: string, soldAt: string): number {
  const from = new Date(Date.parse(soldAt) - 7 * 86_400_000).toISOString();
  const mine = history.filter((c) => c.productId === productId && c.variantId === variantId && c.at <= soldAt);
  return Math.max(0, ...mine.filter((c) => c.at > from).map((c) => c.pct), ...[...new Set(mine.map((c) => c.lotId))].map((id) => pctAt(mine, id, from)));
}
export async function paliersOf(store: Store, ctx: Ctx): Promise<Palier[]> {
  const row = await store.get("audit_log", paliersId(ctx));
  return (row && row.tenantId === ctx.tenantId ? validPaliers(json(row.detail, null)) : null) ?? DEFAULT_PALIERS;
}
async function validator(store: Store, ctx: Ctx) {
  if (await lossRole(store, ctx) === "none") throw new HttpError(403, "Réservé au propriétaire, au gérant ou au délégué aux pertes");
  await needFeature(store, ctx, "lots");
}

/** Lots périmés ou proches de la péremption, encore en stock, avec la démarque conseillée et celle en cours. */
export async function markdownBoard(store: Store, ctx: Ctx) {
  await validator(store, ctx);
  const paliers = await paliersOf(store, ctx); const horizon = paliers[0]!.days; const day = today();
  const history = await markdownHistory(store, ctx); const now = new Date().toISOString();
  const lots = (await store.scan("article_lots", scope(ctx))).rows.filter((l) => l.expiresAt && daysUntil(String(l.expiresAt), day) <= horizon);
  const bundles = new Map<string, string[]>();
  const products = new Map((await store.scan("products", scope(ctx))).rows.map((p) => [p.$id, p]));
  const variants = new Map((await store.scan("article_variants", scope(ctx))).rows.map((v) => [v.$id, v]));
  for (const c of (await store.scan("article_components", scope(ctx))).rows) { const b = products.get(String(c.bundleId)); if (b && !b.archived) bundles.set(String(c.componentId), [...(bundles.get(String(c.componentId)) ?? []), String(b.name)]); }
  const items = [];
  for (const l of lots) {
    const p = products.get(String(l.productId)); if (!p || p.archived || trackingOf(p) !== "lot") continue;
    const variantId = String(l.variantId ?? "");
    const qty = (await lotsWithStock(store, ctx, p.$id, variantId)).find((x) => x.id === l.$id)?.qty ?? 0; if (qty <= 0) continue;
    const v = variantId ? variants.get(variantId) : undefined; const days = daysUntil(String(l.expiresAt), day);
    items.push({ lotId: l.$id, productId: p.$id, variantId, name: v ? `${p.name} — ${v.label}` : String(p.name), lotNo: String(l.lotNo), expiresAt: String(l.expiresAt).slice(0, 10), days, qty: fromScaled(qty, scaleOf(p)), price: Number((v ?? p).price), barcode: String((v ?? p).barcode ?? ""), unit: String(p.unit ?? ""), cost: Number(l.unitCost || (v ?? p).cost || 0), pct: pctAt(history, l.$id, now), suggested: days < 0 ? null : suggestedPct(days, paliers), bundles: bundles.get(p.$id) ?? [] });
  }
  return { items: items.sort((a, z) => a.days - z.days), paliers };
}

export async function setMarkdown(store: Store, ctx: Ctx, b: { lotId?: string; pct?: unknown }) {
  await validator(store, ctx);
  const lot = await store.get("article_lots", String(b.lotId ?? ""));
  if (!lot || lot.tenantId !== ctx.tenantId || lot.shopId !== ctx.shopId) throw new HttpError(404, "Lot introuvable");
  const pct = Number(b.pct);
  if (b.pct === "" || !Number.isInteger(pct) || pct < 0 || pct > MAX_MARKDOWN) throw new HttpError(400, `Démarque invalide : de 0 à ${MAX_MARKDOWN} %`);
  if (pct && lot.expiresAt && daysUntil(String(lot.expiresAt), today()) < 0) throw new HttpError(409, "Lot périmé : il ne se vend plus, déclarez la perte");
  await store.create("audit_log", newId(), ctx.tenantId, { ...scope(ctx), userId: ctx.userId, action: "lot.markdown", detail: JSON.stringify({ lotId: lot.$id, productId: String(lot.productId), variantId: String(lot.variantId ?? ""), pct, at: new Date().toISOString() }) });
  return { lotId: lot.$id, pct };
}

export async function savePaliers(store: Store, ctx: Ctx, b: { paliers?: unknown }) {
  if (roleOf(ctx.roles) !== "owner") throw new HttpError(403, "Réservé au propriétaire"); await needFeature(store, ctx, "lots");
  const paliers = validPaliers(b.paliers); if (!paliers) throw new HttpError(400, `Paliers invalides : jours de 1 à 365 différents, démarque de 1 à ${MAX_MARKDOWN} %`);
  const row = { ...scope(ctx), userId: ctx.userId, action: "markdown.paliers", detail: JSON.stringify(paliers) };
  if (!(await store.create("audit_log", paliersId(ctx), ctx.tenantId, row))) await store.update("audit_log", paliersId(ctx), { detail: row.detail, userId: ctx.userId });
  return { paliers };
}

/** Ce que la caisse doit connaître pour afficher le bon prix, y compris hors ligne : les lots vendables des articles démarqués, dans l'ordre de sortie. */
export async function markdownTill(store: Store, ctx: Ctx) {
  needModule(ctx, "pos"); await needFeature(store, ctx, "lots");
  const history = await markdownHistory(store, ctx); const now = new Date().toISOString();
  const keys = new Map<string, Change>(); for (const c of history) if (pctAt(history, c.lotId, now) > 0) keys.set(`${c.productId}|${c.variantId}`, c);
  const policy = await expiredPolicyOf(store, ctx); const items = [];
  for (const [key, c] of keys) {
    const stocks = (await lotsWithStock(store, ctx, c.productId, c.variantId)).map((x) => ({ id: x.id, qty: x.qty, expiresAt: x.row.expiresAt ? String(x.row.expiresAt) : null, receivedAt: x.row.receivedAt ? String(x.row.receivedAt) : "", status: String(x.row.status ?? "active") }));
    const total = stocks.reduce((a, x) => a + Math.max(0, x.qty), 0);
    items.push({ key, lots: allocateFefo(stocks, total, today(), policy).allocations.map((a) => ({ qty: a.qty, pct: pctAt(history, a.lotId, now) })) });
  }
  return { items };
}
