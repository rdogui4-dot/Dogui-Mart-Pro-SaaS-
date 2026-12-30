import { createHash } from "node:crypto";
import { MAX_CATEGORY_MARGINS, POSTPONE_DAYS, REVIEW_WINDOW_DAYS, bulkPrice, marginPct, parseSettings, reviewReason, suggestedPrice } from "../../../src/domain/tarifs";
import { needFeature, saveProduct } from "./articles";
import { PRICE_RIGHT, assertPriceChange, cleanReason, priceRole, priceSettings, reasonId, settingsId } from "./price-rights";
import { evaluateForSale } from "./promotions";
import { rightsOf } from "./pos-pro";
import { saveVariant } from "./variants";
import { HttpError, roleOf, type Ctx, type Row, type Store } from "./store";

const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 30);
const decisionId = (eventId: string) => `pr${createHash("sha1").update(eventId).digest("hex").slice(0, 30)}`;
const scope = (ctx: Ctx) => ({ tenantId: ctx.tenantId, shopId: ctx.shopId });
async function gate(store: Store, ctx: Ctx) {
  await needFeature(store, ctx, "articles");
  if ((await priceRole(store, ctx)) === "none") throw new HttpError(403, "Réservé au propriétaire, au gérant ou à un délégué aux prix.");
}
const decisionOf = async (store: Store, eventId: string): Promise<{ decision: string; until?: string } | null> => {
  const row = await store.get("audit_log", decisionId(eventId)); if (!row) return null;
  try { return JSON.parse(String(row.detail)); } catch { return null; }
};
const closed = (d: { decision: string; until?: string } | null) => !!d && (d.decision !== "postpone" || String(d.until) > new Date().toISOString());

/** Prix à revoir : dernière réception de chaque article dont le coût a changé la donne, et pas encore traitée. */
export async function listPriceReviews(store: Store, ctx: Ctx) {
  await gate(store, ctx);
  const shop = await store.get("shops", ctx.shopId.slice(0, 36)); const shopMin = Number(shop?.minMarginPct ?? 0); const cfg = await priceSettings(store, ctx);
  const since = new Date(Date.now() - REVIEW_WINDOW_DAYS * 86_400_000).toISOString();
  const events = (await store.scan("article_cost_events", scope(ctx))).rows.filter((e) => e.kind === "receipt" && String(e.$createdAt ?? "9") >= since)
    .sort((a, b) => String(b.$createdAt ?? "").localeCompare(String(a.$createdAt ?? "")));
  const seen = new Set<string>(); const items: Record<string, unknown>[] = [];
  for (const e of events) {
    const key = `${e.productId}|${e.variantId ?? ""}`; if (seen.has(key)) continue; seen.add(key);
    const p = await store.get("products", String(e.productId)); const v = e.variantId ? await store.get("article_variants", String(e.variantId)) : null;
    if (!p || p.archived || (e.variantId && (!v || v.archived))) continue;
    const target: Row = v ?? p; const price = Number(target.price), costBefore = Number(e.costBefore ?? 0), costAfter = Number(target.cost ?? e.costAfter ?? 0);
    const minPct = cfg.categoryMargins[String(p.category ?? "")] ?? shopMin;
    const reason = reviewReason(price, costBefore, costAfter, minPct, cfg.thresholdPct); if (!reason || closed(await decisionOf(store, e.$id))) continue;
    const suggested = suggestedPrice(price, costBefore, costAfter, minPct, cfg.roundStep); if (suggested === price) continue;
    items.push({ eventId: e.$id, productId: p.$id, variantId: v?.$id ?? "", name: v ? `${p.name} — ${v.label}` : String(p.name), ref: String(e.ref ?? ""), at: String(e.$createdAt ?? ""), reason, price, costBefore, costAfter, suggested, marginNow: marginPct(price, costAfter), marginSuggested: marginPct(suggested, costAfter) });
  }
  return { items, minMarginPct: shopMin };
}

export async function decidePriceReview(store: Store, ctx: Ctx, b: { eventId?: string; decision?: string; price?: unknown; reason?: unknown }) {
  await gate(store, ctx);
  const e = await store.get("article_cost_events", String(b.eventId ?? ""));
  if (!e || e.tenantId !== ctx.tenantId || e.shopId !== ctx.shopId) throw new HttpError(404, "Réception introuvable");
  const decision = String(b.decision ?? ""); const reason = cleanReason(b.reason);
  if (!["apply", "ignore", "postpone"].includes(decision)) throw new HttpError(400, "Décision inconnue");
  if (closed(await decisionOf(store, e.$id))) throw new HttpError(409, "Ce prix a déjà été traité.");
  if (decision !== "postpone" && !reason) throw new HttpError(400, "Indiquez le motif");
  if (decision === "apply") {
    const price = Number(b.price); if (!Number.isInteger(price) || price <= 0) throw new HttpError(400, "Prix invalide");
    if (e.variantId) await saveVariant(store, ctx, { productId: String(e.productId), id: String(e.variantId), price, reason });
    else await saveProduct(store, ctx, { id: String(e.productId), data: { price }, reason });
  }
  const detail = JSON.stringify({ decision, reason, ...(decision === "apply" ? { price: Number(b.price) } : {}), ...(decision === "postpone" ? { until: new Date(Date.now() + POSTPONE_DAYS * 86_400_000).toISOString() } : {}), productId: e.productId, variantId: e.variantId ?? "" });
  const row = { ...scope(ctx), userId: ctx.userId, action: "price.review", detail };
  if (!(await store.create("audit_log", decisionId(e.$id), ctx.tenantId, row))) await store.update("audit_log", decisionId(e.$id), { detail, userId: ctx.userId });
  return { eventId: e.$id, decision };
}

/** Délégués aux prix : liste et désignation réservées au propriétaire. */
export async function listPriceDelegates(store: Store, ctx: Ctx) {
  await needFeature(store, ctx, "articles"); if (roleOf(ctx.roles) !== "owner") throw new HttpError(403, "Réservé au propriétaire");
  const staff = (await store.list("staff", { tenantId: ctx.tenantId }, 200)).filter((s) => s.active !== false && !["owner", "manager", "viewer"].includes(String(s.role)));
  return { staff: staff.map((s) => { let on = false; try { on = (JSON.parse(String(s.posRights || "[]")) as string[]).includes(PRICE_RIGHT); } catch { /* fiche illisible : aucun droit */ } return { userId: s.$id, name: String(s.name), role: String(s.role), delegate: on }; }) };
}
export async function setPriceDelegate(store: Store, ctx: Ctx, b: { userId?: string; on?: boolean }) {
  await needFeature(store, ctx, "articles"); if (roleOf(ctx.roles) !== "owner") throw new HttpError(403, "Réservé au propriétaire");
  const st = await store.get("staff", String(b.userId ?? "")); if (!st || st.tenantId !== ctx.tenantId) throw new HttpError(404, "Employé introuvable");
  if (["owner", "viewer"].includes(String(st.role))) throw new HttpError(400, "Ce rôle ne peut pas être délégué aux prix");
  // les droits de caisse actuels (fixés ou ceux du rôle) sont conservés : seul le droit « prix » change
  const current = await rightsOf(store, { ...ctx, userId: st.$id, roles: [String(st.role)] });
  const rights = [...current.filter((r) => r !== PRICE_RIGHT), ...(b.on ? [PRICE_RIGHT] : [])];
  await store.update("staff", st.$id, { posRights: JSON.stringify(rights) });
  await store.create("audit_log", crypto.randomUUID().replace(/-/g, "").slice(0, 30), ctx.tenantId, { ...scope(ctx), userId: ctx.userId, action: "price.delegate", detail: `${st.name} : ${b.on ? "désigné" : "retiré"}` });
  return { userId: st.$id, delegate: !!b.on };
}

// ---------------------------------------------------------------- réglages
export async function getPriceSettings(store: Store, ctx: Ctx) {
  await gate(store, ctx); const shop = await store.get("shops", ctx.shopId.slice(0, 36));
  return { ...(await priceSettings(store, ctx)), minMarginPct: Number(shop?.minMarginPct ?? 0), canEdit: (await priceRole(store, ctx)) === "full" };
}
export async function savePriceSettings(store: Store, ctx: Ctx, b: { thresholdPct?: unknown; roundStep?: unknown; delegateMaxPct?: unknown; minMarginPct?: unknown; categoryMargins?: unknown }) {
  await gate(store, ctx); if ((await priceRole(store, ctx)) !== "full") throw new HttpError(403, "Réservé au propriétaire ou au gérant");
  const current = await priceSettings(store, ctx); const next = parseSettings({ ...current, ...b });
  for (const k of ["thresholdPct", "roundStep", "delegateMaxPct"] as const) if (b[k] !== undefined && next[k] !== b[k]) throw new HttpError(400, "Réglage hors limites");
  if (b.categoryMargins !== undefined && Object.keys(next.categoryMargins).length !== Object.keys(b.categoryMargins as object).length) throw new HttpError(400, `Marges par catégorie : entiers de 0 à 90 %, ${MAX_CATEGORY_MARGINS} catégories au plus`);
  if (next.delegateMaxPct !== current.delegateMaxPct && roleOf(ctx.roles) !== "owner") throw new HttpError(403, "La limite des délégués est réservée au propriétaire");
  const detail = JSON.stringify(next); if (detail.length > 1000) throw new HttpError(400, "Trop de catégories");
  if (b.minMarginPct !== undefined) {
    const m = Number(b.minMarginPct); if (!Number.isInteger(m) || m < 0 || m > 90) throw new HttpError(400, "Marge minimale invalide (entier de 0 à 90 %)");
    await store.update("shops", ctx.shopId.slice(0, 36), { minMarginPct: m });
  }
  const row = { ...scope(ctx), userId: ctx.userId, action: "price.settings", detail };
  if (!(await store.create("audit_log", settingsId(ctx), ctx.tenantId, row))) await store.update("audit_log", settingsId(ctx), { detail, userId: ctx.userId });
  await store.create("audit_log", newId(), ctx.tenantId, { ...scope(ctx), userId: ctx.userId, action: "price.settings.change", detail: `${detail}${b.minMarginPct !== undefined ? ` marge ${b.minMarginPct}` : ""}`.slice(0, 1000) });
  return next;
}

// ---------------------------------------------------------------- modification groupée
export const BULK_MAX = 200;
/** Aperçu : rien n'est écrit. Les bundles gardent leur prix (module Bundles) ; promotions et tarifs spéciaux sont signalés. */
export async function previewBulk(store: Store, ctx: Ctx, b: { category?: string; supplierId?: string; mode?: string; value?: unknown }) {
  await gate(store, ctx);
  const mode = b.mode === "margin" ? "margin" : "percent"; const value = Number(b.value);
  if (!Number.isFinite(value) || (mode === "margin" ? value < 0 || value > 90 : value < -50 || value > 100)) throw new HttpError(400, mode === "margin" ? "Marge visée : de 0 à 90 %" : "Variation : de -50 à 100 %");
  const cfg = await priceSettings(store, ctx);
  const products = (await store.scan("products", scope(ctx))).rows.filter((p) => !p.archived && p.kind !== "bundle" && (!b.category || p.category === b.category) && (!b.supplierId || p.supplierId === b.supplierId));
  const variants = (await store.scan("article_variants", scope(ctx))).rows.filter((v) => !v.archived);
  const rules = (await store.scan("article_price_rules", scope(ctx))).rows.filter((r) => r.active !== false && (!r.endsAt || Date.parse(String(r.endsAt)) > Date.now()));
  const items: Record<string, unknown>[] = []; let skipped = 0;
  for (const p of products) for (const v of p.hasVariants ? variants.filter((x) => x.productId === p.$id) : [null]) {
    const t: Row = v ?? p; const price = Number(t.price), cost = Number(t.cost ?? 0);
    const next = bulkPrice(price, cost, mode, value, cfg.roundStep); if (next === null) { skipped++; continue; } if (next === price) continue;
    const special = rules.some((r) => r.productId === p.$id && String(r.variantId ?? "") === (v?.$id ?? ""));
    const promo = await evaluateForSale(store, ctx, [{ index: 0, productId: p.$id, keys: [...(v ? [v.$id] : []), ...(p.sku ? [`sku:${p.sku}`] : [])], category: p.category ? String(p.category) : undefined, qty: 1, baseAmount: next, unitCost: cost || undefined, eligible: true }], { now: new Date() });
    items.push({ productId: p.$id, variantId: v?.$id ?? "", name: v ? `${p.name} — ${v.label}` : String(p.name), price, next, cost, margin: marginPct(next, cost), belowCost: cost > 0 && next < cost, promo: (promo.lines[0]?.discount ?? 0) > 0, special });
  }
  items.sort((a, z) => String(a.name).localeCompare(String(z.name), "fr"));
  return { items: items.slice(0, BULK_MAX), total: items.length, skipped };
}

/** Applique exactement la liste vue à l'aperçu. Tout est vérifié avant la première écriture. */
export async function applyBulk(store: Store, ctx: Ctx, b: { items?: { productId: string; variantId?: string; price: number; expected: number }[]; reason?: unknown }) {
  await gate(store, ctx); const reason = cleanReason(b.reason); if (!reason) throw new HttpError(400, "Indiquez le motif");
  const items = Array.isArray(b.items) ? b.items : []; if (!items.length || items.length > BULK_MAX) throw new HttpError(400, `De 1 à ${BULK_MAX} prix à la fois`);
  for (const i of items) {
    const t = await store.get(i.variantId ? "article_variants" : "products", String(i.variantId || i.productId));
    if (!t || t.tenantId !== ctx.tenantId || t.shopId !== ctx.shopId) throw new HttpError(404, "Article introuvable");
    if (t.kind === "bundle") throw new HttpError(400, "Le prix d'un bundle se change dans Bundles");
    if (Number(t.price) !== i.expected) throw new HttpError(409, "Un prix a changé depuis l'aperçu : refaites l'aperçu.");
    if (!Number.isInteger(i.price) || i.price <= 0) throw new HttpError(400, "Prix invalide");
    await assertPriceChange(store, ctx, Number(t.price), i.price, Number(t.cost ?? 0));
  }
  for (const i of items) {
    if (i.variantId) await saveVariant(store, ctx, { productId: i.productId, id: i.variantId, price: i.price, reason });
    else await saveProduct(store, ctx, { id: i.productId, data: { price: i.price }, reason });
  }
  return { changed: items.length };
}

// ---------------------------------------------------------------- historique
export async function listPriceHistory(store: Store, ctx: Ctx) {
  await gate(store, ctx);
  const rows = (await store.scan("price_history", scope(ctx))).rows.filter((h) => !h.$id.endsWith("_p0") && Number(h.oldPrice) !== Number(h.newPrice))
    .sort((a, z) => String(z.$createdAt ?? "").localeCompare(String(a.$createdAt ?? ""))).slice(0, 50);
  const items = []; const latest = new Map<string, string>(); // seul le dernier changement d'un article peut être annulé ; à date égale, le prix actuel départage
  for (const h of rows) {
    const key = `${h.productId}|${h.variantId ?? ""}`; const at = String(h.$createdAt ?? ""); if (!latest.has(key)) latest.set(key, at); const last = latest.get(key) === at;
    const p = await store.get("products", String(h.productId)); const v = h.variantId ? await store.get("article_variants", String(h.variantId)) : null;
    const who = await store.get("staff", String(h.userId)); const why = await store.get("audit_log", reasonId(h.$id)); const t = v ?? p;
    items.push({ id: h.$id, name: v ? `${p?.name ?? "?"} — ${v.label}` : String(p?.name ?? "Article supprimé"), oldPrice: Number(h.oldPrice), newPrice: Number(h.newPrice), at: String(h.$createdAt ?? ""), by: who && who.tenantId === ctx.tenantId ? String(who.name) : "Propriétaire", reason: why ? String(why.detail) : "", revertible: last && !!t && !t.archived && Number(t.price) === Number(h.newPrice) });
  }
  return { items };
}
/** Retour à l'ancien prix : seulement si le prix n'a pas changé depuis, avec les mêmes droits qu'un changement ordinaire. */
export async function revertPrice(store: Store, ctx: Ctx, b: { id?: string }) {
  await gate(store, ctx);
  const h = await store.get("price_history", String(b.id ?? "")); if (!h || h.tenantId !== ctx.tenantId || h.shopId !== ctx.shopId) throw new HttpError(404, "Changement introuvable");
  const t = await store.get(h.variantId ? "article_variants" : "products", String(h.variantId || h.productId));
  if (!t || Number(t.price) !== Number(h.newPrice)) throw new HttpError(409, "Le prix a changé depuis : retour impossible.");
  const reason = "Retour à l'ancien prix"; const price = Number(h.oldPrice);
  if (h.variantId) await saveVariant(store, ctx, { productId: String(h.productId), id: String(h.variantId), price, reason });
  else await saveProduct(store, ctx, { id: String(h.productId), data: { price }, reason });
  return { price };
}
