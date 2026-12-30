import { createHash } from "node:crypto";
import { POSTPONE_DAYS, REVIEW_WINDOW_DAYS, marginPct, reviewReason, suggestedPrice } from "../../../src/domain/tarifs";
import { needFeature, saveProduct } from "./articles";
import { PRICE_RIGHT, cleanReason, priceRole } from "./price-rights";
import { rightsOf } from "./pos-pro";
import { saveVariant } from "./variants";
import { HttpError, roleOf, type Ctx, type Row, type Store } from "./store";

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
  const shop = await store.get("shops", ctx.shopId.slice(0, 36)); const minPct = Number(shop?.minMarginPct ?? 0);
  const since = new Date(Date.now() - REVIEW_WINDOW_DAYS * 86_400_000).toISOString();
  const events = (await store.scan("article_cost_events", scope(ctx))).rows.filter((e) => e.kind === "receipt" && String(e.$createdAt ?? "9") >= since)
    .sort((a, b) => String(b.$createdAt ?? "").localeCompare(String(a.$createdAt ?? "")));
  const seen = new Set<string>(); const items: Record<string, unknown>[] = [];
  for (const e of events) {
    const key = `${e.productId}|${e.variantId ?? ""}`; if (seen.has(key)) continue; seen.add(key);
    const p = await store.get("products", String(e.productId)); const v = e.variantId ? await store.get("article_variants", String(e.variantId)) : null;
    if (!p || p.archived || (e.variantId && (!v || v.archived))) continue;
    const target: Row = v ?? p; const price = Number(target.price), costBefore = Number(e.costBefore ?? 0), costAfter = Number(target.cost ?? e.costAfter ?? 0);
    const reason = reviewReason(price, costBefore, costAfter, minPct); if (!reason || closed(await decisionOf(store, e.$id))) continue;
    const suggested = suggestedPrice(price, costBefore, costAfter, minPct); if (suggested === price) continue;
    items.push({ eventId: e.$id, productId: p.$id, variantId: v?.$id ?? "", name: v ? `${p.name} — ${v.label}` : String(p.name), ref: String(e.ref ?? ""), at: String(e.$createdAt ?? ""), reason, price, costBefore, costAfter, suggested, marginNow: marginPct(price, costAfter), marginSuggested: marginPct(suggested, costAfter) });
  }
  return { items, minMarginPct: minPct };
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
