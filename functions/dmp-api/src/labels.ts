import { internalEan13 } from "../../../src/domain/barcode";
import { assertUnique } from "./articles";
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
