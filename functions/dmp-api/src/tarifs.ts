import { createHash } from "node:crypto";
import { MAX_CATEGORY_MARGINS, POSTPONE_DAYS, REVIEW_WINDOW_DAYS, bulkPrice, marginPct, parseSettings, reviewReason, suggestedPrice } from "../../../src/domain/tarifs";
import { needFeature, saveProduct } from "./articles";
import { PRICE_RIGHT, assertPriceChange, cleanReason, priceRole, priceSettings, reasonId, settingsId, rowId } from "./price-rights";
import { evaluateForSale, loadEnabledPromotions } from "./promotions";
import { bundleGross } from "../../../src/domain/bundles";
import { poTotals } from "../../../src/domain/purchasing-plus";
import { stockSnapshot } from "./stock-snapshot";
import { fromScaled, scaleOf, unitRowId } from "../../../src/domain/quantity";
import { rightsOf } from "./pos-pro";
import { saveVariant } from "./variants";
import { HttpError, roleOf, type Ctx, type Row, type Store } from "./store";

const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 30);
/** Remise qu'une promotion active donnerait sur une unité vendue à ce prix. */
async function promoOff(store: Store, ctx: Ctx, p: Row, v: Row | null, price: number, now: Date): Promise<number> {
  const cost = Number((v ?? p).cost ?? 0);
  const r = await evaluateForSale(store, ctx, [{ index: 0, productId: p.$id, keys: [...(v ? [v.$id] : []), ...(p.sku ? [`sku:${p.sku}`] : [])], category: p.category ? String(p.category) : undefined, qty: 1, baseAmount: price, unitCost: cost || undefined, eligible: true }], { now });
  return r.lines[0]?.discount ?? 0;
}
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
    const discount = await promoOff(store, ctx, p, v, next, new Date()); const before = discount > 0 ? price - (await promoOff(store, ctx, p, v, price, new Date())) : 0;
    items.push({ productId: p.$id, variantId: v?.$id ?? "", name: v ? `${p.name} — ${v.label}` : String(p.name), price, next, cost, margin: marginPct(next, cost), belowCost: cost > 0 && next < cost, promo: discount > 0, ...(discount > 0 ? { promoBefore: before, promoAfter: next - discount } : {}), special });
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

// ---------------------------------------------------------------- à surveiller (lecture seule : promotions, bundles et tarifs gardent leurs modules)
export type Watch = { kind: "loss" | "promo" | "tariff" | "bundle"; name: string; text: string; to: string; /** vendu sous son coût */ below?: boolean };
const fcfa = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} FCFA`;
export async function listPriceWatch(store: Store, ctx: Ctx) {
  await gate(store, ctx);
  const items = await watchItems(store, ctx);
  return { items: items.slice(0, 50), total: items.length };
}

/** Résumé pour l'Accueil et MASTER (lecture seule) : un article vu par deux sources n'est compté qu'une fois. */
export async function priceSummary(store: Store, ctx: Ctx) {
  await needFeature(store, ctx, "articles");
  if ((await priceRole(store, ctx)) === "none") return { allowed: false as const };
  const reviews = (await listPriceReviews(store, ctx)).items; const watch = await watchItems(store, ctx);
  const below = new Set<string>([...watch.filter((w) => w.below).map((w) => w.name), ...reviews.filter((r) => r.reason === "loss").map((r) => String(r.name))]);
  const review = new Set(reviews.map((r) => String(r.name)).filter((n) => !below.has(n)));
  const other = new Set(watch.map((w) => w.name).filter((n) => !below.has(n) && !review.has(n)));
  const due = (await listScheduled(store, ctx)).items.filter((i) => i.due).length;
  return { allowed: true as const, below: below.size, review: review.size, due, watch: other.size };
}

async function watchItems(store: Store, ctx: Ctx): Promise<Watch[]> {
  const products = (await store.scan("products", scope(ctx))).rows.filter((p) => !p.archived);
  const variants = (await store.scan("article_variants", scope(ctx))).rows.filter((v) => !v.archived);
  const byId = new Map(products.map((p) => [p.$id, p])); const variantById = new Map(variants.map((v) => [v.$id, v]));
  const targets = products.filter((p) => p.kind !== "bundle").flatMap((p) => (p.hasVariants ? variants.filter((v) => v.productId === p.$id) : [null]).map((v) => ({ p, v, t: (v ?? p) as Row, name: v ? `${p.name} — ${v.label}` : String(p.name) })));
  const items: Watch[] = [];
  for (const { t, name } of targets) if (Number(t.cost ?? 0) > 0 && Number(t.price) < Number(t.cost)) items.push({ kind: "loss", below: true, name, text: `Vendu ${fcfa(Number(t.price))} pour un coût de ${fcfa(Number(t.cost))}.`, to: "/articles" });
  const promos = await loadEnabledPromotions(store, ctx);
  if (promos.length) {
    const hit = targets.filter(({ p, v }) => promos.some((x) => (x.category && x.category === p.category) || x.itemIds.some((k) => k === p.$id || k === v?.$id || k === `sku:${p.sku}`))).slice(0, 100);
    for (const { p, v, t, name } of hit) {
      const price = Number(t.price), cost = Number(t.cost ?? 0);
      const fixed = promos.find((x) => x.kind === "price" && (x.family ?? "simple") === "simple" && Date.parse(x.startAt) <= Date.now() && Date.parse(x.endAt) > Date.now() && x.value >= price && x.itemIds.some((k) => k === p.$id || k === v?.$id || k === `sku:${p.sku}`));
      if (fixed) { items.push({ kind: "promo", name, text: `La promotion « ${fixed.name} » (${fcfa(fixed.value)}) ne réduit plus le prix normal de ${fcfa(price)}.`, to: "/promotions" }); continue; }
      const off = await promoOff(store, ctx, p, v, price, new Date());
      if (off > 0 && cost > 0 && price >= cost && price - off < cost) items.push({ kind: "promo", below: true, name, text: `Après promotion : ${fcfa(price - off)}, sous le coût de ${fcfa(cost)}.`, to: "/promotions" });
    }
  }
  const rules = (await store.scan("article_price_rules", scope(ctx))).rows.filter((r) => r.active !== false && (!r.endsAt || Date.parse(String(r.endsAt)) > Date.now()));
  for (const r of rules) {
    const p = byId.get(String(r.productId)); if (!p) continue; const v = r.variantId ? variantById.get(String(r.variantId)) : null; if (r.variantId && !v) continue;
    const unit = r.unit ? await store.get("article_units", unitRowId(p.$id, String(r.unit))) : null;
    const normal = Number((v ?? p).price) * Number(unit?.factor ?? 1);
    if (Number(r.price) >= normal) items.push({ kind: "tariff", name: v ? `${p.name} — ${v.label}` : String(p.name), text: `Tarif spécial à ${fcfa(Number(r.price))}, pas moins cher que le prix normal (${fcfa(normal)}).`, to: "/articles" });
  }
  for (const b of products.filter((p) => p.kind === "bundle")) {
    const parts = (await store.list("article_components", { ...scope(ctx), bundleId: b.$id }, 50)).flatMap((c) => {
      const p = byId.get(String(c.componentId)); const t = c.variantId ? variantById.get(String(c.variantId)) : p; if (!p || !t) return [];
      return [{ unitPrice: Number(t.price), cost: Number(t.cost ?? 0), qty: fromScaled(Number(c.qty), scaleOf(p)) }];
    });
    if (!parts.length) continue;
    const price = Number(b.price), cost = Math.round(parts.reduce((s, l) => s + l.cost * l.qty, 0)), separate = bundleGross(parts);
    if (cost > 0 && price < cost) items.push({ kind: "bundle", below: true, name: String(b.name), text: `Bundle vendu ${fcfa(price)} pour un coût de ${fcfa(cost)}.`, to: "/bundles" });
    else if (price > separate) items.push({ kind: "bundle", name: String(b.name), text: `Bundle à ${fcfa(price)}, plus cher que ses articles séparés (${fcfa(separate)}).`, to: "/bundles" });
  }
  return items;
}

// ---------------------------------------------------------------- prix programmés (jamais appliqués seuls : une confirmation à la date prévue)
const today = () => new Date().toISOString().slice(0, 10);
const scheduleId = (ctx: Ctx, productId: string, variantId: string) => rowId("ps", `${ctx.tenantId}|${ctx.shopId}|${productId}|${variantId}`);
type Planned = { productId: string; variantId: string; price: number; date: string; reason: string };
const planned = (row: Row | null): Planned | null => { if (!row || row.action !== "price.schedule") return null; try { return JSON.parse(String(row.detail)) as Planned; } catch { return null; } };
async function target(store: Store, ctx: Ctx, productId: string, variantId: string) {
  const p = await store.get("products", productId); const v = variantId ? await store.get("article_variants", variantId) : null;
  if (!p || p.tenantId !== ctx.tenantId || p.shopId !== ctx.shopId || p.archived || (variantId && (!v || v.productId !== p.$id || v.shopId !== ctx.shopId || v.archived))) throw new HttpError(404, "Article introuvable");
  if (p.kind === "bundle") throw new HttpError(400, "Le prix d'un bundle se change dans Bundles");
  if (p.hasVariants && !v) throw new HttpError(400, "Choisissez la variante");
  return { p, v, t: (v ?? p) as Row, name: v ? `${p.name} — ${v.label}` : String(p.name) };
}

export async function schedulePrice(store: Store, ctx: Ctx, b: { productId?: string; variantId?: string; price?: unknown; date?: unknown; reason?: unknown }) {
  await gate(store, ctx);
  const { t } = await target(store, ctx, String(b.productId ?? ""), String(b.variantId ?? ""));
  const price = Number(b.price); if (!Number.isInteger(price) || price <= 0) throw new HttpError(400, "Prix invalide");
  const date = String(b.date ?? ""); const max = new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || date < today() || date > max) throw new HttpError(400, "Choisissez une date entre aujourd'hui et dans un an");
  const reason = cleanReason(b.reason); if (!reason) throw new HttpError(400, "Indiquez le motif");
  await assertPriceChange(store, ctx, Number(t.price), price, Number(t.cost ?? 0));
  const id = scheduleId(ctx, String(b.productId), String(b.variantId ?? ""));
  const row = { ...scope(ctx), userId: ctx.userId, action: "price.schedule", detail: JSON.stringify({ productId: b.productId, variantId: b.variantId ?? "", price, date, reason }) };
  if (!(await store.create("audit_log", id, ctx.tenantId, row))) await store.update("audit_log", id, { action: row.action, detail: row.detail, userId: ctx.userId });
  return { id, date };
}

export async function listScheduled(store: Store, ctx: Ctx) {
  await gate(store, ctx);
  const rows = (await store.scan("audit_log", { ...scope(ctx), action: "price.schedule" })).rows; const items = [];
  for (const row of rows) {
    const s = planned(row); if (!s) continue;
    let x: Awaited<ReturnType<typeof target>>;
    try { x = await target(store, ctx, s.productId, s.variantId); } catch { continue; } // article archivé ou supprimé
    const promo = (await promoOff(store, ctx, x.p, x.v, s.price, new Date(`${s.date}T12:00:00Z`))) > 0;
    items.push({ id: row.$id, ...s, name: x.name, current: Number(x.t.price), due: s.date <= today(), promo });
  }
  items.sort((a, z) => a.date.localeCompare(z.date) || a.name.localeCompare(z.name, "fr"));
  return { items };
}

export async function decideScheduled(store: Store, ctx: Ctx, b: { id?: string; decision?: string; expected?: unknown }) {
  await gate(store, ctx);
  const row = await store.get("audit_log", String(b.id ?? "")); const s = row && row.tenantId === ctx.tenantId && row.shopId === ctx.shopId ? planned(row) : null;
  if (!row || !s) throw new HttpError(404, "Programmation introuvable");
  if (b.decision === "apply") {
    if (s.date > today()) throw new HttpError(409, "La date prévue n'est pas encore arrivée.");
    const { t } = await target(store, ctx, s.productId, s.variantId);
    if (Number(t.price) !== Number(b.expected)) throw new HttpError(409, "Le prix a changé depuis l'affichage : vérifiez avant d'appliquer.");
    if (s.variantId) await saveVariant(store, ctx, { productId: s.productId, id: s.variantId, price: s.price, reason: s.reason });
    else await saveProduct(store, ctx, { id: s.productId, data: { price: s.price }, reason: s.reason });
  } else if (b.decision === "cancel") { if ((await priceRole(store, ctx)) !== "full" && row.userId !== ctx.userId) throw new HttpError(403, "Seuls le propriétaire, le gérant ou son auteur annulent une programmation"); }
  else throw new HttpError(400, "Décision inconnue");
  await store.update("audit_log", row.$id, { action: `price.schedule.${b.decision}`, userId: ctx.userId });
  return { id: row.$id, decision: b.decision };
}

// ---------------------------------------------------------------- rapport : signalements pour le comptable (lecture seule, aucune écriture)
const jsonOr = <T>(raw: unknown, or: T): T => { try { return JSON.parse(String(raw)) as T; } catch { return or; } };
type SoldLine = { productId?: string; variantId?: string; unitPrice?: number; qty?: number; unit?: string };

export async function priceReport(store: Store, ctx: Ctx, b: { days?: unknown }) {
  await gate(store, ctx); if ((await priceRole(store, ctx)) !== "full") throw new HttpError(403, "Rapport réservé au propriétaire ou au gérant");
  const days = Number(b.days) === 90 ? 90 : 30; const since = new Date(Date.now() - days * 86_400_000).toISOString(); const where = scope(ctx);
  const products = new Map((await store.scan("products", where)).rows.map((p) => [p.$id, p]));
  const variants = new Map((await store.scan("article_variants", where)).rows.map((v) => [v.$id, v]));
  const nameOf = (productId: string, variantId: string) => { const p = products.get(productId); const v = variantId ? variants.get(variantId) : null; return v ? `${p?.name ?? "?"} — ${v.label}` : String(p?.name ?? "Article supprimé"); };

  // 1. changements de prix de la période
  const history = (await store.scan("price_history", where)).rows.filter((h) => !h.$id.endsWith("_p0") && Number(h.oldPrice) !== Number(h.newPrice))
    .sort((a, z) => String(a.$createdAt ?? "").localeCompare(String(z.$createdAt ?? "")));
  const staff = new Map((await store.list("staff", { tenantId: ctx.tenantId }, 500)).map((x) => [x.$id, String(x.name)]));
  const changes = [];
  for (const h of history.filter((h) => String(h.$createdAt ?? "") >= since)) {
    const why = await store.get("audit_log", reasonId(h.$id));
    changes.push({ at: String(h.$createdAt ?? ""), name: nameOf(String(h.productId), String(h.variantId ?? "")), oldPrice: Number(h.oldPrice), newPrice: Number(h.newPrice), by: staff.get(String(h.userId)) ?? "Propriétaire", reason: why ? String(why.detail) : "" });
  }

  // 2. stock dont le prix de vente est sous le coût moyen : perte de valeur à signaler
  const snap = await stockSnapshot(store, where);
  const losses = snap.items.flatMap((i) => {
    const t = i.variantId ? variants.get(i.variantId) : products.get(i.productId); const price = Number(t?.price ?? 0), cost = Number(t?.cost ?? 0);
    return t && i.qty > 0 && cost > 0 && price < cost ? [{ name: i.name, qty: i.qty, cost, price, loss: Math.round((cost - price) * i.qty) }] : [];
  }).sort((a, z) => z.loss - a.loss);

  // 3. commandes facturées plus qu'elles ne valent (les factures fournisseur sont saisies en total, pas ligne par ligne)
  const invoiced = new Map<string, number>();
  for (const i of (await store.scan("invoices", { ...where, kind: "supplier" })).rows) if (i.poId && i.status !== "cancelled" && i.provisional !== true && String(i.$createdAt ?? i.issuedOn ?? "9") >= since) invoiced.set(String(i.poId), 0);
  for (const i of (await store.scan("invoices", { ...where, kind: "supplier" })).rows) if (invoiced.has(String(i.poId)) && i.status !== "cancelled" && i.provisional !== true) invoiced.set(String(i.poId), invoiced.get(String(i.poId))! + Number(i.total));
  const gaps = [];
  for (const [poId, total] of invoiced) {
    const po = await store.get("purchase_orders", poId); if (!po || po.tenantId !== ctx.tenantId) continue;
    const ordered = poTotals(jsonOr(po.lines, []), Number(po.transportFee ?? 0), Number(po.otherFees ?? 0), Number(po.taxRatePct ?? 0)).totalTtc;
    if (total > ordered) { const sup = await store.get("suppliers", String(po.supplierId)); gaps.push({ number: String(po.number), supplier: String(sup?.name ?? ""), ordered, invoiced: total, gap: total - ordered }); }
  }

  // 4. supplément réellement encaissé depuis les hausses appliquées à partir d'une alerte de réception
  const applied: { key: string; price: number; at: string }[] = [];
  for (const e of (await store.scan("article_cost_events", where)).rows.filter((e) => e.kind === "receipt")) {
    const row = await store.get("audit_log", decisionId(e.$id)); if (!row) continue; const d = jsonOr<{ decision?: string; price?: number }>(row.detail, {});
    if (d.decision !== "apply" || !d.price) continue; const key = `${e.productId}|${e.variantId ?? ""}`;
    const h = history.filter((h) => `${h.productId}|${h.variantId ?? ""}` === key && Number(h.newPrice) === d.price && String(h.$createdAt ?? "") >= String(e.$createdAt ?? "")).at(0);
    if (h) applied.push({ key, price: d.price, at: String(h.$createdAt ?? "") });
  }
  const sales = applied.length ? (await store.scan("sales", where)).rows.filter((x) => x.status !== "cancelled" && x.status !== "refunded") : [];
  const gains = [];
  for (const a of applied) {
    const h = history.find((h) => `${h.productId}|${h.variantId ?? ""}` === a.key && String(h.$createdAt ?? "") === a.at && Number(h.newPrice) === a.price)!;
    const up = a.price - Number(h.oldPrice); if (up <= 0) continue;
    const until = history.find((x) => `${x.productId}|${x.variantId ?? ""}` === a.key && String(x.$createdAt ?? "") > a.at)?.$createdAt ?? "9999";
    const from = a.at > since ? a.at : since; let qty = 0;
    for (const sale of sales) { const at = String(sale.soldAt ?? sale.$createdAt ?? ""); if (at < from || at >= String(until)) continue;
      for (const l of jsonOr<SoldLine[]>(sale.lines, [])) if (`${l.productId}|${l.variantId ?? ""}` === a.key && !l.unit && Number(l.unitPrice) === a.price) qty += Number(l.qty ?? 0); }
    const [productId = "", variantId = ""] = a.key.split("|");
    if (qty > 0) gains.push({ name: nameOf(productId, variantId), oldPrice: Number(h.oldPrice), newPrice: a.price, qty, extra: Math.round(up * qty) });
  }

  return { days, changes: changes.reverse().slice(0, 500), up: changes.filter((c) => c.newPrice > c.oldPrice).length, down: changes.filter((c) => c.newPrice < c.oldPrice).length,
    losses: losses.slice(0, 200), lossTotal: losses.reduce((s, l) => s + l.loss, 0), gaps, gapTotal: gaps.reduce((s, g) => s + g.gap, 0), gains, gainTotal: gains.reduce((s, g) => s + g.extra, 0) };
}
