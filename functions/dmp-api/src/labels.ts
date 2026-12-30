import { internalEan13 } from "../../../src/domain/barcode";
import { assertUnique } from "./articles";
import { rowId } from "./price-rights";
import { HttpError, needModule, type Ctx, type Row, type Store } from "./store";

/** Attribue un code-barres interne à un article (ou une variante) qui n'en a pas. Un code existant n'est jamais remplacé. */
export async function assignBarcode(store: Store, ctx: Ctx, b: { productId?: string; variantId?: string }) {
  needModule(ctx, "stock");
  const table = b.variantId ? "article_variants" : "products"; const id = String(b.variantId || b.productId || "");
  const row: Row | null = id ? await store.get(table, id) : null;
  if (!row || row.tenantId !== ctx.tenantId || row.shopId !== ctx.shopId) throw new HttpError(404, "Article introuvable");
  if (row.barcode) return { barcode: String(row.barcode), created: false };
  for (let i = 0; i < 5; i++) {
    const barcode = internalEan13(crypto.getRandomValues(new Uint32Array(2)).reduce((a, x) => a * 4294967296 + x, 0));
    try { await assertUnique(store, ctx, "barcode", barcode); } catch (e) { if (i === 4) throw e; continue; }
    await store.update(table, id, { barcode });
    await store.create("audit_log", crypto.randomUUID().replace(/-/g, "").slice(0, 30), ctx.tenantId, { tenantId: ctx.tenantId, shopId: ctx.shopId, userId: ctx.userId, action: "article.barcode", detail: `Code interne ${barcode} attribué (${id})` });
    return { barcode, created: true };
  }
  throw new HttpError(409, "Code indisponible, réessayez");
}

const WINDOW_DAYS = 30;
const markId = (ctx: Ctx, key: string) => rowId("pl", `${ctx.tenantId}|${ctx.shopId}|${key}`);

/** Étiquettes prix à refaire : prix changé depuis moins de 30 jours et pas imprimé depuis. Clé : article, ou variante. */
export async function pendingLabels(store: Store, ctx: Ctx) {
  needModule(ctx, "stock");
  const since = new Date(Date.now() - WINDOW_DAYS * 86_400_000).toISOString(); const last = new Map<string, string>();
  for (const h of (await store.scan("price_history", { tenantId: ctx.tenantId, shopId: ctx.shopId })).rows) {
    const at = String(h.$createdAt ?? ""); if (h.$id.endsWith("_p0") || at < since || Number(h.oldPrice) === Number(h.newPrice)) continue; // « _p0 » : prix de création, pas un changement
    const key = String(h.variantId || h.productId); if (at > (last.get(key) ?? "")) last.set(key, at);
  }
  const keys: string[] = [];
  for (const [key, at] of last) { const m = await store.get("audit_log", markId(ctx, key)); if (!m || m.tenantId !== ctx.tenantId || String(m.detail) < at) keys.push(key); }
  return { keys };
}
export async function markLabelsPrinted(store: Store, ctx: Ctx, b: { keys?: unknown }) {
  needModule(ctx, "stock");
  const keys = Array.isArray(b.keys) ? [...new Set(b.keys.map(String))].filter((k) => /^[A-Za-z0-9._-]{1,36}$/.test(k)).slice(0, 500) : [];
  const detail = new Date().toISOString();
  for (const key of keys) {
    const row = { tenantId: ctx.tenantId, shopId: ctx.shopId, userId: ctx.userId, action: "labels.printed", detail };
    if (!(await store.create("audit_log", markId(ctx, key), ctx.tenantId, row))) await store.update("audit_log", markId(ctx, key), { detail, userId: ctx.userId });
  }
  return { marked: keys.length };
}
