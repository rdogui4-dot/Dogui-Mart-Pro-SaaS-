import { motifLabel } from "../../../src/domain/losses";
import { fromScaled, scaleOf } from "../../../src/domain/quantity";
import { needFeature } from "./articles";
import { cancelledLossMoves, lossCost, lossCostId, lossRole } from "./losses";
import { HttpError, type Ctx, type Store } from "./store";

const json = <T>(raw: unknown, or: T): T => { try { return JSON.parse(String(raw)) as T; } catch { return or; } };
const DAY = 86_400_000;
/** Part des sorties perdue à partir de laquelle un article est signalé « commander moins ». */
export const ORDER_LESS_PCT = 10;
type Line = { productId: string; variantId?: string; qty: number; unit?: string; amount?: number; unitPrice: number; markdown?: number; damaged?: string };

export async function lossReport(store: Store, ctx: Ctx, b: { days?: unknown }) {
  if (await lossRole(store, ctx) === "none") throw new HttpError(403, "Réservé au propriétaire, au gérant ou au délégué aux pertes");
  await needFeature(store, ctx, "articles");
  const days = [30, 90, 365].includes(Number(b.days)) ? Number(b.days) : 30;
  const since = new Date(Date.now() - days * DAY).toISOString(); const scope = { tenantId: ctx.tenantId, shopId: ctx.shopId };
  const products = new Map((await store.scan("products", scope)).rows.map((p) => [p.$id, p]));
  const variants = new Map((await store.scan("article_variants", scope)).rows.map((v) => [v.$id, v]));
  const nameOf = (productId: string, variantId: string) => { const p = String(products.get(productId)?.name ?? "Article archivé"); const v = variants.get(variantId); return v ? `${p} — ${v.label}` : p; };

  // pertes : tous les mouvements « perte » (saisies de cet écran, lots retirés, retours abîmés), sauf les annulés
  const loss = await store.scan("stock_moves", { ...scope, kind: "loss" }, { maxRows: 20_000 });
  const cancelled = await cancelledLossMoves(store, ctx);
  const byMotif = new Map<string, { count: number; value: number }>(); const byArticle = new Map<string, { name: string; qty: number; value: number; productId: string; variantId: string }>();
  let estimated = 0;
  for (const m of loss.rows) {
    if (cancelled.has(m.$id) || String(m.$createdAt ?? "9999") < since) continue;
    const productId = String(m.productId), variantId = String(m.variantId ?? ""); const p = products.get(productId);
    const qty = fromScaled(Math.abs(Number(m.qty)), scaleOf(p));
    const frozen = lossCost(await store.get("audit_log", lossCostId(m.$id)), ctx); if (!frozen) estimated++;
    const value = Math.round(qty * (frozen?.unitCost ?? Number(variants.get(variantId)?.cost || p?.cost || 0)));
    const motif = String(m.refId ?? "").startsWith("rebut:") ? motifLabel(String(m.refId).slice(6)) === "Perte" ? String(m.refId).slice(6) || "Autre" : motifLabel(String(m.refId).slice(6)) : "Autre";
    const g = byMotif.get(motif) ?? { count: 0, value: 0 }; g.count++; g.value += value; byMotif.set(motif, g);
    const key = `${productId}|${variantId}`; const a = byArticle.get(key) ?? { name: nameOf(productId, variantId), qty: 0, value: 0, productId, variantId }; a.qty = Math.round((a.qty + qty) * 1000) / 1000; a.value += value; byArticle.set(key, a);
  }

  // récupéré : ce que les ventes à prix réduit (démarque et abîmés) ont encaissé au lieu d'une perte
  const sales = (await store.scan("sales", scope, { maxRows: 50_000 }));
  const sold = new Map<string, number>(); const recovered = { expiry: { lines: 0, amount: 0, given: 0 }, damaged: { lines: 0, amount: 0, given: 0 } };
  for (const s of sales.rows) {
    if (s.status === "cancelled" || s.status === "refunded" || String(s.soldAt ?? s.$createdAt ?? "") < since) continue;
    for (const l of json<Line[]>(s.lines, [])) {
      const key = `${l.productId}|${l.variantId ?? ""}`; sold.set(key, (sold.get(key) ?? 0) + Number(l.qty ?? 0));
      if (!l.markdown && !l.damaged) continue;
      const r = l.damaged ? recovered.damaged : recovered.expiry; r.lines++; r.amount += Number(l.amount ?? Math.round(l.unitPrice * l.qty)); r.given += Number(l.markdown ?? 0);
    }
  }

  const articles = [...byArticle.values()].sort((a, z) => z.value - a.value);
  const orderLess = articles.map((a) => { const out = sold.get(`${a.productId}|${a.variantId}`) ?? 0; return { name: a.name, lost: a.qty, sold: Math.round(out * 1000) / 1000, pct: Math.round((a.qty / (a.qty + out)) * 100) }; })
    .filter((a) => a.pct >= ORDER_LESS_PCT).sort((a, z) => z.pct - a.pct).slice(0, 30);
  return {
    days, total: articles.reduce((t, a) => t + a.value, 0),
    motifs: [...byMotif].map(([motif, g]) => ({ motif, ...g })).sort((a, z) => z.value - a.value),
    articles: articles.slice(0, 100).map(({ name, qty, value }) => ({ name, qty, value })), recovered, orderLess, estimated, partial: loss.truncated || sales.truncated,
  };
}
