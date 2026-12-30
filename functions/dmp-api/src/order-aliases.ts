import { createHash } from "node:crypto";
import { phraseKey } from "../../../src/domain/order-text";
import { needFeature } from "./articles";
import { HttpError, needModule, roleOf, type Ctx, type Store } from "./store";

/** Surnoms d'articles d'une boutique (« le petit riz »), appris quand le commerçant corrige une ligne. Rangés sans nouvelle table. */
export const MAX_ALIASES = 500;
const scope = (ctx: Ctx) => ({ tenantId: ctx.tenantId, shopId: ctx.shopId });
const aliasId = (ctx: Ctx, phrase: string) => `oa${createHash("sha1").update(`${ctx.tenantId}|${ctx.shopId}|${phrase}`).digest("hex").slice(0, 30)}`;
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 30);
type Alias = { phrase: string; key: string };
async function gate(store: Store, ctx: Ctx) { needModule(ctx, "pos"); await needFeature(store, ctx, "smartPos"); }
const all = async (store: Store, ctx: Ctx) => (await store.scan("audit_log", { ...scope(ctx), action: "order.alias" })).rows
  .flatMap((r) => { try { const d = JSON.parse(String(r.detail)) as Alias; return d.phrase && d.key ? [{ id: r.$id, phrase: d.phrase, key: d.key }] : []; } catch { return []; } });

export async function aliasList(store: Store, ctx: Ctx) { await gate(store, ctx); return { items: (await all(store, ctx)).sort((a, z) => a.phrase.localeCompare(z.phrase, "fr")) }; }

export async function aliasSave(store: Store, ctx: Ctx, b: { phrase?: unknown; key?: unknown }) {
  await gate(store, ctx);
  const phrase = phraseKey(String(b.phrase ?? "").slice(0, 80)); if (phrase.length < 2 || phrase.length > 60) throw new HttpError(400, "Surnom invalide");
  const key = String(b.key ?? "").slice(0, 36);
  const row = (await store.get("products", key)) ?? (await store.get("article_variants", key));
  if (!row || row.tenantId !== ctx.tenantId || row.shopId !== ctx.shopId) throw new HttpError(404, "Article introuvable");
  const id = aliasId(ctx, phrase); const prior = await store.get("audit_log", id);
  if (!prior && (await all(store, ctx)).length >= MAX_ALIASES) throw new HttpError(409, `Déjà ${MAX_ALIASES} surnoms : effacez-en`);
  const data = { ...scope(ctx), userId: ctx.userId, action: "order.alias", detail: JSON.stringify({ phrase, key }) };
  if (!(await store.create("audit_log", id, ctx.tenantId, data))) await store.update("audit_log", id, { action: data.action, detail: data.detail, userId: ctx.userId });
  return { id, phrase, key };
}

export async function aliasRemove(store: Store, ctx: Ctx, b: { id?: unknown }) {
  await gate(store, ctx); if (!["owner", "manager"].includes(roleOf(ctx.roles))) throw new HttpError(403, "Effacer un surnom : propriétaire ou gérant");
  const row = await store.get("audit_log", String(b.id ?? ""));
  if (!row || row.tenantId !== ctx.tenantId || row.shopId !== ctx.shopId || row.action !== "order.alias") throw new HttpError(404, "Surnom introuvable");
  await store.update("audit_log", row.$id, { action: "order.alias.removed" });
  await store.create("audit_log", newId(), ctx.tenantId, { ...scope(ctx), userId: ctx.userId, action: "order.alias.remove", detail: String(row.detail) });
  return { id: row.$id };
}
