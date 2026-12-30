import { createHash } from "node:crypto";
import { DEFAULT_OWNER_THRESHOLD, isMotif, motifLabel } from "../../../src/domain/losses";
import { fromScaled, qtyFor, scaleOf, scaledInt } from "../../../src/domain/quantity";
import { trackingOf } from "../../../src/domain/tracking";
import { imageKind, MAX_IMAGE_BYTES, needFeature } from "./articles";
import { readRoles } from "./permissions";
import { stockScaled, stockScaledVariant } from "./checkout";
import { rightsOf } from "./pos-pro";
import { lotsWithStock } from "./tracking";
import { HttpError, roleOf, type Ctx, type Row, type Store } from "./store";

/** Droit délégué, rangé avec les droits de caisse de l'employé (`staff.posRights`). */
export const LOSS_RIGHT = "loss";
const key = (prefix: string, v: string) => `${prefix}${createHash("sha1").update(v).digest("hex").slice(0, 30)}`;
/** Coût figé d'une perte validée (pour ICompta), ou `null` pour les pertes d'une autre origine. */
export const lossCost = (row: Row | null, ctx: Ctx): { unitCost: number; cancelled?: boolean } | null => (row && row.tenantId === ctx.tenantId && row.action === "loss.cost" ? json(row.detail, null) : null);
/** Mouvements de perte annulés par écriture inverse : les totaux de pertes ne les comptent plus. */
export async function cancelledLossMoves(store: Store, ctx: Ctx): Promise<Set<string>> {
  const rows = (await store.scan("stock_moves", { tenantId: ctx.tenantId, kind: "adjust" }, { maxRows: 200_000 })).rows;
  return new Set(rows.flatMap((m) => { const ref = String(m.refId ?? ""); if (!ref.startsWith("annulation-perte:")) return []; const id = ref.slice("annulation-perte:".length); return [key("ls", id), m.$id]; }));
}
export const lossCostId = (moveId: string) => key("lc", moveId);
const thresholdId = (ctx: Ctx) => key("lt", `${ctx.tenantId}|${ctx.shopId}`);
const scope = (ctx: Ctx) => ({ tenantId: ctx.tenantId, shopId: ctx.shopId });
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 30);
const json = <T>(raw: unknown, or: T): T => { try { return JSON.parse(String(raw)) as T; } catch { return or; } };
const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
const STATES = ["loss.report", "loss.report.done", "loss.report.refused", "loss.report.cancelled"] as const;
type Report = { productId: string; variantId: string; lotId: string; qty: number; motif: string; note: string; name: string; by: string; photo?: string; unitCost?: number; value?: number; reason?: string };
type Role = "owner" | "manager" | "delegate" | "none";

async function gate(store: Store, ctx: Ctx) {
  if (roleOf(ctx.roles) !== "owner" && !ctx.modules?.includes("pos") && !ctx.modules?.includes("stock")) throw new HttpError(403, "Accès Caisse ou Stock requis");
  await needFeature(store, ctx, "articles");
}
export async function lossRole(store: Store, ctx: Ctx): Promise<Role> {
  const role = roleOf(ctx.roles); if (role === "owner" || role === "manager") return role;
  const staff = await store.get("staff", ctx.userId);
  if (!staff || staff.tenantId !== ctx.tenantId) return "none";
  return json<string[]>(staff.posRights || "[]", []).includes(LOSS_RIGHT) ? "delegate" : "none";
}
export async function ownerThreshold(store: Store, ctx: Ctx): Promise<number> {
  const row = await store.get("audit_log", thresholdId(ctx)); const n = Number(row && row.tenantId === ctx.tenantId ? row.detail : NaN);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_OWNER_THRESHOLD;
}
/** Article, variante et lot visés : tout est relu en base, dans la boutique de l'appelant. */
async function target(store: Store, ctx: Ctx, productId: string, variantId: string, lotId: string) {
  const mine = (r: Row | null): r is Row => !!r && r.tenantId === ctx.tenantId && r.shopId === ctx.shopId;
  const p = await store.get("products", productId); if (!mine(p)) throw new HttpError(404, "Article introuvable");
  if (p.kind === "bundle" && p.bundleMode !== "kit") throw new HttpError(400, "Un bundle n'a pas de stock : déclarez la perte sur ses articles");
  if (trackingOf(p) === "serial") throw new HttpError(400, "Article suivi par numéro de série : changez l'état du numéro dans Séries");
  let v: Row | null = null;
  if (p.hasVariants) { v = variantId ? await store.get("article_variants", variantId) : null; if (!mine(v) || v.productId !== p.$id) throw new HttpError(400, "Choisissez la variante"); }
  let lot: Row | null = null;
  if (trackingOf(p) === "lot") { lot = lotId ? await store.get("article_lots", lotId) : null; if (!mine(lot) || lot.productId !== p.$id || String(lot.variantId ?? "") !== (v?.$id ?? "")) throw new HttpError(400, "Choisissez le lot concerné"); }
  const stock = lot ? (await lotsWithStock(store, ctx, p.$id, v?.$id ?? "")).find((x) => x.id === lot!.$id)?.qty ?? 0 : v ? await stockScaledVariant(store, v.$id) : await stockScaled(store, p.$id);
  return { p, v, lot, scale: scaleOf(p), stock, name: v ? `${p.name} — ${v.label}` : String(p.name), unitCost: Number(lot?.unitCost || (v ?? p).cost || p.cost || 0) };
}

/** Validation : sortie de stock, coût figé au moment de la perte. Rejouable sans double sortie. */
async function approve(store: Store, ctx: Ctx, row: Row, d: Report, role: Role) {
  const t = await target(store, ctx, d.productId, d.variantId, d.lotId); const scaled = scaledInt(d.qty, t.scale); const value = Math.round(d.qty * t.unitCost);
  if (role !== "owner" && value > (await ownerThreshold(store, ctx))) throw new HttpError(403, "Perte au-delà du seuil : l'accord du propriétaire est nécessaire");
  const moveId = key("ls", row.$id);
  if (!(await store.get("stock_moves", moveId))) {
    if (scaled > t.stock) throw new HttpError(409, `Stock insuffisant : ${fromScaled(t.stock, t.scale)} disponible(s)`);
    await store.create("stock_moves", moveId, ctx.tenantId, { ...scope(ctx), productId: t.p.$id, ...(t.v ? { variantId: t.v.$id } : {}), ...(t.lot ? { lotId: t.lot.$id } : {}), qty: scaled, kind: "loss", refId: `rebut:${motifLabel(d.motif)}`, userId: ctx.userId });
  }
  await store.create("audit_log", lossCostId(moveId), ctx.tenantId, { ...scope(ctx), userId: ctx.userId, action: "loss.cost", detail: JSON.stringify({ unitCost: t.unitCost, name: t.name }) });
  await store.update("audit_log", row.$id, { action: "loss.report.done", detail: JSON.stringify({ ...d, unitCost: t.unitCost, value }) });
  await store.create("audit_log", newId(), ctx.tenantId, { ...scope(ctx), userId: ctx.userId, action: "loss.validate", detail: `${d.name} −${d.qty} (${motifLabel(d.motif)})` });
}

/** Même contrôle que les photos d'articles : le contenu fait foi, taille limitée, lisible dans la boutique seulement. */
async function savePhoto(store: Store, ctx: Ctx, product: Row, reportId: string, data: unknown): Promise<string> {
  if (typeof data !== "string" || !/^[A-Za-z0-9+/]+=*$/.test(data)) throw new HttpError(400, "Photo invalide");
  const bytes = new Uint8Array(Buffer.from(data, "base64"));
  if (bytes.length < 100 || bytes.length > MAX_IMAGE_BYTES) throw new HttpError(413, "Photo trop lourde (450 Ko maximum)");
  const kind = imageKind(bytes); if (!kind) throw new HttpError(400, "Format de photo non pris en charge (JPEG, PNG ou WebP)");
  const fileId = newId();
  await store.putFile(fileId, bytes, `${reportId}.${kind.ext}`, kind.mime, readRoles("products", ctx.tenantId, product as Record<string, unknown>, product.$id));
  return fileId;
}

export async function declareLoss(store: Store, ctx: Ctx, b: { requestId?: string; productId?: string; variantId?: string; lotId?: string; qty?: unknown; motif?: unknown; note?: unknown; photo?: unknown }) {
  await gate(store, ctx);
  const rid = String(b.requestId ?? "").replace(/[^A-Za-z0-9]/g, ""); if (rid.length < 8) throw new HttpError(400, "Demande invalide");
  if (!isMotif(b.motif)) throw new HttpError(400, "Choisissez le motif");
  const id = key("lr", `${ctx.tenantId}|${ctx.shopId}|${rid}`); const prior = await store.get("audit_log", id);
  if (prior) return { id, status: prior.action === "loss.report.done" ? "done" : "pending", duplicate: true };
  const t = await target(store, ctx, String(b.productId ?? ""), String(b.variantId ?? ""), String(b.lotId ?? ""));
  let scaled: number; try { scaled = scaledInt(qtyFor(b.qty as string, t.scale), t.scale); } catch (e) { throw new HttpError(400, `Quantité : ${(e as Error).message}`); }
  if (!(scaled > 0)) throw new HttpError(400, "Quantité invalide");
  if (scaled > t.stock) throw new HttpError(409, `Stock insuffisant : ${fromScaled(t.stock, t.scale)} disponible(s)`);
  const photo = b.photo ? await savePhoto(store, ctx, t.p, id, b.photo) : "";
  const who = await store.get("staff", ctx.userId);
  const d: Report = { productId: t.p.$id, variantId: t.v?.$id ?? "", lotId: t.lot?.$id ?? "", qty: fromScaled(scaled, t.scale), motif: b.motif, note: clean(b.note), name: t.name, by: who && who.tenantId === ctx.tenantId ? String(who.name) : "Propriétaire", ...(photo ? { photo } : {}) };
  const data = { ...scope(ctx), userId: ctx.userId, action: "loss.report", detail: JSON.stringify(d) };
  await store.create("audit_log", id, ctx.tenantId, data);
  const role = await lossRole(store, ctx);
  if (role === "none" || (role !== "owner" && Math.round(d.qty * t.unitCost) > (await ownerThreshold(store, ctx)))) return { id, status: "pending" };
  await approve(store, ctx, { $id: id, ...data }, d, role);
  return { id, status: "done" };
}

export async function decideLoss(store: Store, ctx: Ctx, b: { id?: string; decision?: string; reason?: unknown }) {
  await gate(store, ctx);
  const role = await lossRole(store, ctx); if (role === "none") throw new HttpError(403, "Réservé au propriétaire, au gérant ou au délégué aux pertes");
  const row = await store.get("audit_log", String(b.id ?? ""));
  if (!row || row.tenantId !== ctx.tenantId || row.shopId !== ctx.shopId || !(STATES as readonly string[]).includes(String(row.action))) throw new HttpError(404, "Signalement introuvable");
  const d = json<Report | null>(row.detail, null); if (!d) throw new HttpError(404, "Signalement illisible");
  const reason = clean(b.reason);
  if (b.decision === "approve" || b.decision === "refuse") {
    if (row.action !== "loss.report") throw new HttpError(409, "Ce signalement a déjà été traité");
    if (b.decision === "approve") await approve(store, ctx, row, d, role);
    else { if (!reason) throw new HttpError(400, "Indiquez le motif du refus"); await store.update("audit_log", row.$id, { action: "loss.report.refused", detail: JSON.stringify({ ...d, reason }) }); }
  } else if (b.decision === "cancel") {
    if (row.action !== "loss.report.done") throw new HttpError(409, "Seule une perte validée s'annule");
    if (!reason) throw new HttpError(400, "Indiquez le motif de l'annulation");
    if (role !== "owner" && Number(d.value ?? 0) > (await ownerThreshold(store, ctx))) throw new HttpError(403, "Annulation au-delà du seuil : réservée au propriétaire");
    const moveId = key("ls", row.$id); const move = await store.get("stock_moves", moveId); if (!move) throw new HttpError(409, "Mouvement introuvable");
    // écriture inverse : l'historique reste entier
    await store.create("stock_moves", key("la", row.$id), ctx.tenantId, { ...scope(ctx), productId: String(move.productId), ...(move.variantId ? { variantId: String(move.variantId) } : {}), ...(move.lotId ? { lotId: String(move.lotId) } : {}), qty: Math.abs(Number(move.qty)), kind: "adjust", refId: `annulation-perte:${row.$id}`, userId: ctx.userId });
    await store.update("audit_log", lossCostId(moveId), { detail: JSON.stringify({ unitCost: d.unitCost, name: d.name, cancelled: true }) });
    await store.update("audit_log", row.$id, { action: "loss.report.cancelled", detail: JSON.stringify({ ...d, reason }) });
    await store.create("audit_log", newId(), ctx.tenantId, { ...scope(ctx), userId: ctx.userId, action: "loss.cancel", detail: `${d.name} +${d.qty} : ${reason}` });
  } else throw new HttpError(400, "Décision inconnue");
  return { id: row.$id, decision: b.decision };
}

/** Les coûts ne sont montrés qu'à ceux qui valident ; les autres voient leurs propres signalements. */
export async function listLosses(store: Store, ctx: Ctx) {
  await gate(store, ctx);
  const role = await lossRole(store, ctx); const can = role !== "none";
  const rows = (await Promise.all(STATES.map((action) => store.scan("audit_log", { ...scope(ctx), action })))).flatMap((x) => x.rows);
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString();
  const items = rows.flatMap((r) => {
    const d = json<Report | null>(r.detail, null); const at = String(r.$createdAt ?? ""); if (!d || (at && at < since && r.action !== "loss.report") || (!can && r.userId !== ctx.userId)) return [];
    const status = r.action === "loss.report" ? "pending" : String(r.action).slice("loss.report.".length);
    return [{ id: r.$id, status, at, name: d.name, qty: d.qty, motif: motifLabel(d.motif), note: d.note, by: d.by, reason: d.reason ?? "", photo: d.photo ?? "", ...(can && d.value !== undefined ? { value: d.value } : {}) }];
  }).sort((a, z) => z.at.localeCompare(a.at));
  return { items: items.slice(0, 200), canValidate: can, threshold: can ? await ownerThreshold(store, ctx) : null };
}

export async function saveLossThreshold(store: Store, ctx: Ctx, b: { threshold?: unknown }) {
  await gate(store, ctx); if (roleOf(ctx.roles) !== "owner") throw new HttpError(403, "Réservé au propriétaire");
  const n = Number(b.threshold); if (b.threshold === "" || !Number.isInteger(n) || n < 0 || n > 100_000_000) throw new HttpError(400, "Seuil invalide : montant entier en FCFA");
  const row = { ...scope(ctx), userId: ctx.userId, action: "loss.threshold", detail: String(n) };
  if (!(await store.create("audit_log", thresholdId(ctx), ctx.tenantId, row))) await store.update("audit_log", thresholdId(ctx), { detail: row.detail, userId: ctx.userId });
  await store.create("audit_log", newId(), ctx.tenantId, { ...scope(ctx), userId: ctx.userId, action: "loss.threshold.change", detail: String(n) });
  return { threshold: n };
}

export async function listLossDelegates(store: Store, ctx: Ctx) {
  await gate(store, ctx); if (roleOf(ctx.roles) !== "owner") throw new HttpError(403, "Réservé au propriétaire");
  const staff = (await store.list("staff", { tenantId: ctx.tenantId }, 200)).filter((s) => s.active !== false && !["owner", "manager", "viewer"].includes(String(s.role)));
  return { staff: staff.map((s) => ({ userId: s.$id, name: String(s.name), delegate: json<string[]>(s.posRights || "[]", []).includes(LOSS_RIGHT) })) };
}
export async function setLossDelegate(store: Store, ctx: Ctx, b: { userId?: string; on?: boolean }) {
  await gate(store, ctx); if (roleOf(ctx.roles) !== "owner") throw new HttpError(403, "Réservé au propriétaire");
  const st = await store.get("staff", String(b.userId ?? "")); if (!st || st.tenantId !== ctx.tenantId) throw new HttpError(404, "Employé introuvable");
  if (["owner", "viewer"].includes(String(st.role))) throw new HttpError(400, "Ce rôle ne peut pas être délégué");
  const current = await rightsOf(store, { ...ctx, userId: st.$id, roles: [String(st.role)] });
  await store.update("staff", st.$id, { posRights: JSON.stringify([...current.filter((x) => x !== LOSS_RIGHT), ...(b.on ? [LOSS_RIGHT] : [])]) });
  await store.create("audit_log", newId(), ctx.tenantId, { ...scope(ctx), userId: ctx.userId, action: "loss.delegate", detail: `${st.name} : ${b.on ? "désigné" : "retiré"}` });
  return { userId: st.$id, delegate: !!b.on };
}
