import { createHash } from "node:crypto";
import { internalEan13 } from "../../../src/domain/barcode";
import { fromScaled, qtyFor, scaleOf, scaledInt } from "../../../src/domain/quantity";
import { trackingOf } from "../../../src/domain/tracking";
import { assertUnique, needFeature } from "./articles";
import { stockScaled, stockScaledVariant } from "./checkout";
import { lossRole } from "./losses";
import { HttpError, needModule, type Ctx, type Row, type Store } from "./store";

/** Articles abîmés vendus à prix réduit : une fiche par mise en rayon, avec son code-barres. Le stock reste celui de l'article. */
const scope = (ctx: Ctx) => ({ tenantId: ctx.tenantId, shopId: ctx.shopId });
const key = (prefix: string, v: string) => `${prefix}${createHash("sha1").update(v).digest("hex").slice(0, 30)}`;
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 30);
const json = <T>(raw: unknown, or: T): T => { try { return JSON.parse(String(raw)) as T; } catch { return or; } };
export type Damaged = { productId: string; variantId: string; qty: number; price: number; code: string; note: string; name: string; at: string; closedAt?: string };
export const soldId = (saleId: string, recordId: string) => key("ds", `${saleId}|${recordId}`);

export async function damagedRecord(store: Store, ctx: Ctx, id: string): Promise<(Damaged & { $id: string }) | null> {
  const row = await store.get("audit_log", id);
  if (!row || row.tenantId !== ctx.tenantId || row.shopId !== ctx.shopId || !["damaged.open", "damaged.closed"].includes(String(row.action))) return null;
  const d = json<Damaged | null>(row.detail, null); return d ? { ...d, $id: row.$id } : null;
}
const soldRows = async (store: Store, ctx: Ctx) => (await store.scan("audit_log", { ...scope(ctx), action: "damaged.sold" })).rows.map((r) => json<{ id: string; qty: number }>(r.detail, { id: "", qty: 0 }));
export async function damagedLeft(store: Store, ctx: Ctx, d: Damaged & { $id: string }, sold?: { id: string; qty: number }[]): Promise<number> {
  return Math.max(0, Math.round((d.qty - (sold ?? (await soldRows(store, ctx))).filter((s) => s.id === d.$id).reduce((a, s) => a + s.qty, 0)) * 1000) / 1000);
}
async function openRecords(store: Store, ctx: Ctx) {
  const rows = (await store.scan("audit_log", { ...scope(ctx), action: "damaged.open" })).rows; const sold = await soldRows(store, ctx);
  const out = [];
  for (const r of rows) { const d = json<Damaged | null>(r.detail, null); if (d) out.push({ ...d, id: r.$id, left: await damagedLeft(store, ctx, { ...d, $id: r.$id }, sold) }); }
  return out.filter((d) => d.left > 0).sort((a, z) => z.at.localeCompare(a.at));
}
async function validator(store: Store, ctx: Ctx) {
  if (await lossRole(store, ctx) === "none") throw new HttpError(403, "Réservé au propriétaire, au gérant ou au délégué aux pertes");
  await needFeature(store, ctx, "articles");
}

export async function damagedList(store: Store, ctx: Ctx) { await validator(store, ctx); return { items: await openRecords(store, ctx) }; }
/** Ce que la caisse garde en cache pour vendre un article abîmé, même hors ligne. */
export async function damagedTill(store: Store, ctx: Ctx) {
  needModule(ctx, "pos"); await needFeature(store, ctx, "articles");
  return { items: (await openRecords(store, ctx)).map((d) => ({ id: d.id, productId: d.productId, variantId: d.variantId, name: d.name, price: d.price, code: d.code, left: d.left })) };
}

export async function damagedCreate(store: Store, ctx: Ctx, b: { requestId?: string; productId?: string; variantId?: string; qty?: unknown; price?: unknown; note?: unknown }) {
  await validator(store, ctx);
  const rid = String(b.requestId ?? "").replace(/[^A-Za-z0-9]/g, ""); if (rid.length < 8) throw new HttpError(400, "Demande invalide");
  const id = key("dm", `${ctx.tenantId}|${ctx.shopId}|${rid}`); const prior = await damagedRecord(store, ctx, id); if (prior) return { id, code: prior.code, duplicate: true };
  const mine = (r: Row | null): r is Row => !!r && r.tenantId === ctx.tenantId && r.shopId === ctx.shopId;
  const p = await store.get("products", String(b.productId ?? "")); if (!mine(p)) throw new HttpError(404, "Article introuvable");
  if (p.kind === "bundle" || ["lot", "serial"].includes(String(trackingOf(p)))) throw new HttpError(400, "Prix abîmé impossible pour un bundle ou un article suivi par lot ou numéro de série");
  let v: Row | null = null;
  if (p.hasVariants) { v = b.variantId ? await store.get("article_variants", String(b.variantId)) : null; if (!mine(v) || v.productId !== p.$id) throw new HttpError(400, "Choisissez la variante"); }
  const scale = scaleOf(p); let scaled: number; try { scaled = scaledInt(qtyFor(b.qty as string, scale), scale); } catch (e) { throw new HttpError(400, `Quantité : ${(e as Error).message}`); }
  if (!(scaled > 0)) throw new HttpError(400, "Quantité invalide");
  const variantId = v?.$id ?? ""; const already = (await openRecords(store, ctx)).filter((d) => d.productId === p.$id && d.variantId === variantId).reduce((a, d) => a + scaledInt(d.left, scale), 0);
  const stock = v ? await stockScaledVariant(store, v.$id) : await stockScaled(store, p.$id);
  if (scaled + already > stock) throw new HttpError(409, `Stock insuffisant : ${fromScaled(Math.max(0, stock - already), scale)} disponible(s)`);
  const price = Number(b.price); const normal = Number((v ?? p).price);
  if (!Number.isInteger(price) || price <= 0 || price >= normal) throw new HttpError(400, `Prix réduit : un montant entier inférieur à ${normal} FCFA`);
  let code = "";
  for (let i = 0; i < 5 && !code; i++) { const c = internalEan13(crypto.getRandomValues(new Uint32Array(2)).reduce((a, x) => a * 4294967296 + x, 0)); try { await assertUnique(store, ctx, "barcode", c); code = c; } catch { /* code pris : un autre */ } }
  if (!code) throw new HttpError(409, "Code indisponible, réessayez");
  const d: Damaged = { productId: p.$id, variantId, qty: fromScaled(scaled, scale), price, code, note: String(b.note ?? "").trim().slice(0, 200), name: v ? `${p.name} — ${v.label}` : String(p.name), at: new Date().toISOString() };
  await store.create("audit_log", id, ctx.tenantId, { ...scope(ctx), userId: ctx.userId, action: "damaged.open", detail: JSON.stringify(d) });
  return { id, code, duplicate: false };
}

/** Retirer de la vente à prix réduit (vendu ailleurs, retour fournisseur, destruction) : la fiche reste dans l'historique. */
export async function damagedClose(store: Store, ctx: Ctx, b: { id?: string }) {
  await validator(store, ctx);
  const d = await damagedRecord(store, ctx, String(b.id ?? "")); if (!d) throw new HttpError(404, "Fiche introuvable");
  if (!d.closedAt) { const { $id, ...rest } = d; await store.update("audit_log", $id, { action: "damaged.closed", detail: JSON.stringify({ ...rest, closedAt: new Date().toISOString() }) }); await store.create("audit_log", newId(), ctx.tenantId, { ...scope(ctx), userId: ctx.userId, action: "damaged.close", detail: d.name }); }
  return { id: d.$id };
}

/** Réceptions validées contenant l'article : le retour fournisseur s'y rattache (réclamation et avoir en attente, pas une perte). */
export async function damagedReceipts(store: Store, ctx: Ctx, b: { productId?: string; variantId?: string }) {
  await validator(store, ctx);
  const sup = new Map((await store.scan("suppliers", { tenantId: ctx.tenantId })).rows.map((r) => [r.$id, String(r.name)]));
  const items = (await store.scan("purchase_receipts", scope(ctx))).rows.filter((r) => r.status === "validated").flatMap((r) => {
    const l = json<{ productId: string; variantId?: string; accepted: number }[]>(r.lines, []).find((x) => x.productId === b.productId && (x.variantId ?? "") === (b.variantId ?? ""));
    return l && l.accepted > 0 ? [{ id: r.$id, number: String(r.number), supplier: sup.get(String(r.supplierId)) ?? "", accepted: l.accepted, at: String(r.$createdAt ?? "") }] : [];
  });
  return { items: items.sort((a, z) => z.at.localeCompare(a.at)).slice(0, 20) };
}
