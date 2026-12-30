import { createHash } from "node:crypto";
import { damagedLeft, damagedRecord, soldId } from "./damaged";
import { markdownDiscount } from "../../../src/domain/markdown";
import { markdownHistory, pctAt, recentMaxPct } from "./markdown";
import { salePrice } from "../../../src/domain/price-at-sale";
import { cartTotal, isQrMethod, lineTotal, settle, toFcfa, type CartLine, type Payment, type PaymentMethod } from "../../../src/domain/money";
import { canExtendCredit } from "../../../src/domain/credit";
import { earnedPoints, redeemablePoints, tierFor } from "../../../src/domain/loyalty";
import { loyaltyRulesOf } from "./loyalty-rules";
import { saleJournal } from "../../../src/domain/accounting";
import { stockOf, type StockMove } from "../../../src/domain/stock";
import { convertQty, fromScaled, qtyFor, scaleOf, scaledInt, unitRowId } from "../../../src/domain/quantity";
import { planAllows } from "../../../src/domain/features";
import { entitlementOf } from "./subscriptions";
import { resolvePrice } from "../../../src/domain/pricing";
import { loadRules } from "./pricing";
import { allocateFefo, parseSerials, serialRemaining, serialSeq, takeFromSerials, trackingOf, warrantyEnd } from "../../../src/domain/tracking";
import { expiredPolicyOf, lotsWithStock, serialRowId } from "./tracking";
import { isVirtualBundle } from "../../../src/domain/bundles";
import { loadComponents } from "./bundles";
import { assertSessionForSale, openSessionOf } from "./cashier";
import { MAX_BATCH, type BatchOp } from "./store";
import { evaluateForSale, recordUsage, releaseUsage, useCoupon, releaseCoupon, logInvalidCoupon, type CouponCheck } from "./promotions";
import { approvalNeeded, assertRefFree, claimApproval, hasRight, ledgerOp, receiptCode, refClaimOp, voucherByCode, voucherUseOp, type ApprovalKind } from "./pos-pro";
import type { Decision, EvalResult, Promo } from "../../../src/domain/promotions";
import { HttpError, need, type Ctx, type Row, type Store, needModule } from "./store";

type PromoPart = { id: string; name: string; code?: string; kind: string; value: number; family?: string; discount: number };
type PromoSnap = PromoPart;
export type CheckoutInput = {
  clientId: string; soldAt?: string; customerId?: string; redeemPoints?: number;
  lines: { productId: string; variantId?: string; qty: number | string; unit?: string; discountPct?: number; serials?: unknown; serialQtys?: unknown; /** prix de base affiché à la caisse au moment de la vente */ seenPrice?: number; /** remise de démarque affichée à la caisse (FCFA) */ seenMarkdown?: number; /** fiche d'article abîmé vendu à prix réduit */ damaged?: string }[];
  payments: (Payment & { linkId?: string; reference?: string })[];
  /** Aperçu : calcule prix, promotions et total comme une vraie vente, sans rien écrire. */ dryRun?: boolean; /** Coupon saisi à la caisse (Pro). */ couponCode?: string; /** Approbations hiérarchiques accordées (Pro) : remise manuelle, marge sous le seuil. */ approvals?: { discount?: string; margin?: string };
};
const moveId = (saleId: string, ...parts: number[]): string => `m${createHash("sha1").update(`${saleId}|${parts.join("|")}`).digest("hex").slice(0, 30)}`; // identifiant déterministe ≤ 36 caractères
const MAX_FUTURE_MS = 10 * 60_000, MAX_AGE_MS = 45 * 86_400_000;
const newIdLocal = () => crypto.randomUUID().replace(/-/g, "").slice(0, 30);
const safeId = (s: string) => s.replace(/[^a-zA-Z0-9_.-]/g, "").slice(0, 36);

/** Somme brute des mouvements : entiers à l'échelle de l'article (sous-unités). */
export async function stockScaled(store: Store, productId: string): Promise<number> {
  const { rows: moves } = await store.scan("stock_moves", { productId }, { maxRows: 200_000 }); // lecture paginée : jamais tronquée en silence
  return stockOf(moves.map((m) => ({ productId, qty: Number(m.qty), kind: m.kind as StockMove["kind"] })));
}
/** Stock brut d'UNE variante (entiers de sous-unités). */
export async function stockScaledVariant(store: Store, variantId: string): Promise<number> {
  const { rows } = await store.scan("stock_moves", { variantId }, { maxRows: 200_000 });
  return stockOf(rows.map((m) => ({ productId: variantId, qty: Number(m.qty), kind: m.kind as StockMove["kind"] })));
}
/** Stock lisible (décimal) d'un article. `scale` évite une lecture si l'appelant a déjà la fiche. */
export async function stockFor(store: Store, productId: string, scale?: number): Promise<number> {
  const sc = scale ?? scaleOf(await store.get("products", productId));
  return fromScaled(await stockScaled(store, productId), sc);
}

/** Vente atomique côté serveur : prix et stock lus en base, jamais fournis par le client. */
export async function checkout(store: Store, ctx: Ctx, input: CheckoutInput) {
  needModule(ctx, "pos");
  if (!input.lines?.length) throw new HttpError(400, "Panier vide");
  if (input.dryRun) input = { ...input, clientId: `dry${crypto.randomUUID().replace(/-/g, "")}`.slice(0, 36), payments: [] };
  if (!input.clientId) throw new HttpError(400, "Panier vide");
  const saleId = safeId(input.clientId);
  if (saleId.length < 8) throw new HttpError(400, "clientId invalide");

  const existing = await store.get("sales", saleId);
  if (existing && (existing.tenantId !== ctx.tenantId || existing.shopId !== ctx.shopId)) throw new HttpError(409, "Identifiant déjà utilisé"); // d'abord l'appartenance : jamais de numéro ni d'existence révélés à un autre commerce
  if (existing && existing.status === "paid") return { saleId, number: existing.number, duplicate: true };

  // La date vient du téléphone (vente faite hors ligne) : on la borne pour qu'elle ne puisse fausser ni les rapports ni la comptabilité.
  const nowMs = Date.now();
  let soldAt = existing?.soldAt ? new Date(String(existing.soldAt)).toISOString() : new Date(nowMs).toISOString(); // reprise : on garde la date d'origine (les tarifs en dépendent)
  if (input.soldAt && !existing) {
    const ms = Date.parse(input.soldAt);
    if (Number.isNaN(ms) || ms > nowMs + MAX_FUTURE_MS || ms < nowMs - MAX_AGE_MS) throw new HttpError(400, "Date de vente invalide (ni dans le futur, ni de plus de 45 jours)");
    soldAt = new Date(ms).toISOString();
  }
  if (!input.dryRun && !existing) await assertSessionForSale(store, ctx, soldAt); // boutique à session de caisse obligatoire
  // Prix de base au moment de la vente : une vente hors ligne ne doit pas être recalculée au prix du jour de la synchronisation.
  const priceGaps: string[] = [];
  const baseAt = async (row: Row, productId: string, variantId: string, seen: unknown, label: string): Promise<number> => {
    const current = Number(row.price);
    const rows = (await store.scan("price_history", { tenantId: ctx.tenantId, shopId: ctx.shopId, productId })).rows;
    const changes = rows.filter((h) => String(h.variantId ?? "") === variantId && !h.$id.endsWith("_p0")).map((h) => ({ at: new Date(String(h.$createdAt)).toISOString(), oldPrice: Number(h.oldPrice), newPrice: Number(h.newPrice) }));
    const used = salePrice(current, changes, soldAt, typeof seen === "number" ? seen : undefined);
    if (used !== current) priceGaps.push(`${label} : ${used} au lieu de ${current}`);
    return used;
  };
  // Client (catégorie tarifaire) : lu avant les lignes, car le prix d'une ligne en dépend
  const customer = input.customerId ? await store.get("customers", input.customerId) : null;
  if (input.customerId && (!customer || customer.tenantId !== ctx.tenantId || customer.shopId !== ctx.shopId)) throw new HttpError(404, "Client introuvable");
  const category = String(customer?.category ?? "");
  const planNow = (await entitlementOf(store, ctx.tenantId)).plan.id; const proPos = planAllows(planNow, "smartPosPro");
  const fp = createHash("sha1").update(input.lines.map((l) => `${l.productId}|${l.variantId ?? ""}|${l.qty}|${Number(l.discountPct ?? 0)}`).join(";")).digest("hex").slice(0, 16); // empreinte du panier : une approbation ne vaut que pour CE panier
  const needs = { discount: false, margin: false };
  /** Remise manuelle : Business = gérant ; Pro = droit « remise » ou approbation d'un responsable. */
  const gateDiscount = async () => { if (!proPos) { need(ctx, "manager"); return; } if (await hasRight(store, ctx, "discount")) return; needs.discount = true; };
  let tiered: boolean | undefined; // tarifs avancés : fonction Pro (retour en Business : on repasse au prix de base)

  // 1) Prix et stock vérifiés en base
  const lines: (CartLine & { damaged?: string; markdown?: number; unitCost?: number; unit?: string; unitQty?: number; factor?: number; variantId?: string; priceSource?: string; priceRuleId?: string; basePrice?: number; lots?: { lotId: string; lotNo: string; qty: number }[]; serials?: string[]; serialQtys?: number[]; serialSeqs?: number[]; components?: { productId: string; variantId?: string; name: string; qty: number; perBundle: number; unitCost: number; lots?: { lotId: string; lotNo: string; qty: number }[]; serials?: string[]; serialQtys?: number[]; serialSeqs?: number[] }[]; promo?: PromoSnap; promos?: PromoPart[]; couponRef?: { id: string; code: string }; baseAmount?: number })[] = [];
  const pcat = new Map<string, string>(); const psku = new Map<string, string>(); const scales = new Map<string, number>(); const seenKeys = new Set<string>();
  let packagingOk: boolean | undefined; let promoOn: boolean | undefined;
  const slotKeys = new Map<string, number>(); const demand = new Map<string, number>(); const takenSerials = new Map<string, number>(); let bundlesOk: boolean | undefined;
  const prevLines: { lots?: { lotId: string; lotNo: string; qty: number }[]; serials?: string[]; serialQtys?: number[]; serialSeqs?: number[]; components?: { productId: string; variantId?: string; name: string; qty: number; perBundle: number; unitCost: number; lots?: { lotId: string; lotNo: string; qty: number }[]; serials?: string[]; serialQtys?: number[]; serialSeqs?: number[] }[] }[] = (() => { try { return existing ? JSON.parse(String(existing.lines)) : []; } catch { return []; } })();
  const today = soldAt.slice(0, 10); let policy: Awaited<ReturnType<typeof expiredPolicyOf>> | undefined; const reserved = new Map<string, number>(); const serialRows = new Map<string, Row>();
  /** Affecte le stock d'un article (ou variante) pour `qty` unités lisibles : lots en FEFO, numéros de série (donnés ou les plus anciens disponibles), ou simple vérification du stock.
   *  `demand` cumule les besoins de toute la vente (lignes et composants de bundles) ; une reprise (`existing`) réutilise l'affectation déjà enregistrée. */
  const allocate = async (p: Row, v: Row | null, variantId: string, qty: number, scale: number, prev: { lots?: { lotId: string; lotNo: string; qty: number }[]; serials?: string[]; serialQtys?: number[]; serialSeqs?: number[] } | undefined, givenSerials: unknown, givenQtys: unknown, soldUnit: string): Promise<{ lots?: { lotId: string; lotNo: string; qty: number; unitCost: number }[]; serials?: string[]; serialQtys?: number[]; serialSeqs?: number[]; trackedCost?: number }> => {
    const mode = trackingOf(p); let lots: { lotId: string; lotNo: string; qty: number; unitCost: number }[] | undefined; let serials: string[] | undefined; let serialQtys: number[] | undefined; let serialSeqs: number[] | undefined; let trackedCost: number | undefined;
    const dkey = `${p.$id}|${variantId}`;
    if (mode === "lot") {
      if (existing) lots = (prev?.lots ?? []).map((x) => ({ ...x, unitCost: 0 }));
      else {
        policy ??= await expiredPolicyOf(store, ctx); slotKeys.set(dkey, (await store.scan("stock_moves", { productId: p.$id }, { maxRows: 200_000 })).rows.length);
        const stocks = (await lotsWithStock(store, ctx, p.$id, variantId)).map((x) => ({ id: x.id, qty: x.qty - (reserved.get(x.id) ?? 0), expiresAt: x.row.expiresAt ? String(x.row.expiresAt) : null, receivedAt: x.row.receivedAt ? String(x.row.receivedAt) : "", status: String(x.row.status ?? "active"), lotNo: String(x.row.lotNo), cost: Number(x.row.unitCost ?? 0) }));
        const need = scaledInt(qty, scale), fefo = allocateFefo(stocks, need, today, policy);
        if (fefo.shortage > 0) { const avail = fromScaled(need - fefo.shortage, scale); throw new HttpError(409, `Stock insuffisant : ${p.name}${v ? ` — ${v.label}` : ""} (${avail} vendable${fefo.expiredQty ? `, ${fromScaled(fefo.expiredQty, scale)} périmé(s)` : ""}${fefo.blockedQty ? `, ${fromScaled(fefo.blockedQty, scale)} bloqué(s)` : ""})`); }
        lots = fefo.allocations.map((a) => { const st = stocks.find((x) => x.id === a.lotId)!; reserved.set(a.lotId, (reserved.get(a.lotId) ?? 0) + a.qty); return { lotId: a.lotId, lotNo: st.lotNo, qty: fromScaled(a.qty, scale), unitCost: st.cost }; });
        const tot = lots.reduce((a, x) => a + x.qty, 0), known = lots.reduce((a, x) => a + x.qty * (x.unitCost > 0 ? x.unitCost : Number((v ?? p).cost ?? 0)), 0);
        if (tot > 0 && known > 0) trackedCost = known / tot; // coût figé = coût moyen des lots réellement sortis
      }
    } else if (mode === "serial") {
      if (soldUnit) throw new HttpError(400, `${p.name} : un article suivi par numéro de série se vend à l'unité`);
      const given = (() => { if (existing || givenSerials === undefined || givenSerials === null || (Array.isArray(givenSerials) && !givenSerials.length) || String(givenSerials).trim() === "") return null; try { return parseSerials(givenSerials); } catch (e) { throw new HttpError(400, `${p.name} : ${(e as Error).message}`); } })();
      if (existing) { serials = prev?.serials ?? []; serialQtys = prev?.serialQtys ?? serials.map(() => 1); serialSeqs = prev?.serialSeqs; }
      else {
        if (!Number.isInteger(qty) || qty < 1) throw new HttpError(400, `${p.name} : quantité invalide`);
        // Un numéro porte une quantité : on prélève sur sa quantité restante (hors ce que d'autres lignes de la même vente en ont déjà pris).
        const drawn = takenSerials; const ridOf = (sn: unknown) => serialRowId(p.$id, String(sn)); const left = (r: Row) => serialRemaining(r) - (drawn.get(ridOf(r.serial)) ?? 0);
        let plan: { row: Row; take: number }[];
        if (given) {
          const asked = Array.isArray(givenQtys) && givenQtys.length > 0;
          const takes = asked ? (givenQtys as unknown[]).map((x) => Number(x)) : given.map(() => 1);
          if (takes.length !== given.length || takes.some((t) => !Number.isInteger(t) || t < 1)) throw new HttpError(400, `${p.name} : quantité invalide pour un numéro de série`);
          if (takes.reduce((a, t) => a + t, 0) !== qty) throw new HttpError(400, asked ? `${p.name} : les numéros de série doivent totaliser exactement ${qty} unité${qty > 1 ? "s" : ""}` : `${p.name} : indiquez exactement ${qty} numéro${qty > 1 ? "s" : ""} de série`);
          plan = [];
          for (const [k, sn] of given.entries()) {
            const row = await store.get("article_serials", ridOf(sn));
            if (!row || row.tenantId !== ctx.tenantId || row.shopId !== ctx.shopId || row.productId !== p.$id || String(row.variantId ?? "") !== variantId) throw new HttpError(404, `Numéro de série inconnu : ${sn}`);
            if (row.status !== "available") throw new HttpError(409, `Numéro de série indisponible : ${sn} (${row.status})`);
            if (left(row) < takes[k]!) throw new HttpError(409, `Numéro de série ${sn} : ${left(row)} unité${left(row) > 1 ? "s" : ""} restante${left(row) > 1 ? "s" : ""} (demandé : ${takes[k]})`);
            plan.push({ row, take: takes[k]! });
          }
        } else { // attribution automatique : les plus anciens numéros d'abord, en entamant leur quantité (le caissier n'a rien à mémoriser)
          const pool = (await store.scan("article_serials", { tenantId: ctx.tenantId, shopId: ctx.shopId, productId: p.$id, status: "available" }, { maxRows: 5000 })).rows
            .filter((r) => String(r.variantId ?? "") === variantId).sort((a, b) => String(a.receivedAt ?? "").localeCompare(String(b.receivedAt ?? "")) || String(a.serial).localeCompare(String(b.serial)))
            .map((r) => ({ row: r, serial: String(r.serial), remaining: left(r) }));
          const taken = takeFromSerials(pool, qty); const have = pool.reduce((a, r) => a + r.remaining, 0);
          if (!taken) throw new HttpError(409, `Stock insuffisant : ${p.name}${v ? ` — ${v.label}` : ""} (${have} unité${have > 1 ? "s" : ""} disponible${have > 1 ? "s" : ""})`);
          plan = taken.map((t) => ({ row: pool.find((x) => x.serial === t.serial)!.row, take: t.take }));
        }
        serials = plan.map((x) => String(x.row.serial)); serialQtys = plan.map((x) => x.take); serialSeqs = plan.map((x) => serialSeq(x.row));
        let sum = 0;
        for (const { row, take } of plan) { const rid = ridOf(row.serial); serialRows.set(rid, row); drawn.set(rid, (drawn.get(rid) ?? 0) + take); sum += (Number(row.unitCost ?? 0) > 0 ? Number(row.unitCost) : Number((v ?? p).cost ?? 0)) * take; }
        if (sum > 0) trackedCost = sum / qty;
      }
    } else if (!existing) { // le stock a déjà été décrémenté lors d'une reprise
      const mv = (await store.scan("stock_moves", v ? { variantId: v.$id } : { productId: p.$id }, { maxRows: 200_000 })).rows; slotKeys.set(dkey, mv.length); // rang de lecture : sert à départager deux ventes simultanées
      const have = fromScaled(stockOf(mv.map((m) => ({ productId: v ? v.$id : p.$id, qty: Number(m.qty), kind: m.kind as StockMove["kind"] }))), scale);
      const already = demand.get(dkey) ?? 0; // le même article peut figurer sur plusieurs lignes ou dans des bundles : cumul
      if (have < already + qty) throw new HttpError(409, `Stock insuffisant : ${p.name}${v ? ` — ${v.label}` : ""} (${have})`);
      demand.set(dkey, already + qty);
    }
    return { lots, serials, serialQtys, serialSeqs, trackedCost };
  };
  let mdHistory: Awaited<ReturnType<typeof markdownHistory>> | undefined;
  for (const [li, l] of input.lines.entries()) {
    const p = await store.get("products", l.productId);
    if (!p || p.tenantId !== ctx.tenantId || p.shopId !== ctx.shopId || p.archived) throw new HttpError(404, "Produit introuvable");
    pcat.set(p.$id, String(p.category ?? "")); if (p.sku) psku.set(p.$id, String(p.sku));
    if (isVirtualBundle(p)) { // bundle virtuel : prix propre, sort ses composants du stock (aucun stock propre)
      if (l.variantId) throw new HttpError(400, `${p.name} n'a pas de variantes`);
      if (l.unit && l.unit !== (p.unit || "piece")) throw new HttpError(400, `${p.name} : un bundle se vend à la pièce`);
      bundlesOk ??= planAllows((await entitlementOf(store, ctx.tenantId)).plan.id, "bundles");
      if (!bundlesOk) throw new HttpError(402, "Les bundles sont réservés à la formule Pro.");
      const bkey = `${p.$id}||`; if (seenKeys.has(bkey)) throw new HttpError(400, `Ligne en double : ${p.name}`); seenKeys.add(bkey);
      let bq: number; try { bq = qtyFor(l.qty, 0); } catch (e) { throw new HttpError(400, `${p.name} : ${(e as Error).message}`); }
      type Comp = { productId: string; variantId?: string; name: string; qty: number; perBundle: number; unitCost: number; lots?: { lotId: string; lotNo: string; qty: number }[]; serials?: string[]; serialQtys?: number[]; serialSeqs?: number[] };
      let comps: Comp[];
      if (existing) comps = (prevLines[li]?.components ?? []) as Comp[]; // reprise : la composition et les affectations figées à la vente font foi
      else {
        const defs = await loadComponents(store, ctx, p.$id);
        if (!defs.length) throw new HttpError(409, `${p.name} : bundle sans composants`);
        comps = [];
        for (const d of defs) { // chaque composant passe par la même affectation qu'une ligne de vente : variante, lots FEFO, numéros de série, stock cumulé
          const cp = d.product, cv = d.variant;
          if (!cp || cp.archived || (d.variantId && (!cv || cv.archived))) throw new HttpError(409, `${p.name} : un composant n'est plus disponible (modifiez le bundle)`);
          const csc = scaleOf(cp); scales.set(cp.$id, csc); const total = fromScaled(d.qtyScaled * bq, csc);
          const al = await allocate(cp, cv, d.variantId, total, csc, undefined, undefined, undefined, "").catch((e) => { throw e instanceof HttpError && e.status === 409 ? new HttpError(409, `${p.name} : composant — ${e.message}`) : e; });
          comps.push({ productId: cp.$id, ...(d.variantId ? { variantId: d.variantId } : {}), name: cv ? `${cp.name} — ${cv.label}` : String(cp.name), qty: total, perBundle: d.qty, unitCost: al.trackedCost ?? Number((cv ?? cp).cost ?? 0), ...(al.lots?.length ? { lots: al.lots.map((x) => ({ lotId: x.lotId, lotNo: x.lotNo, qty: x.qty })) } : {}), ...(al.serials?.length ? { serials: al.serials, serialQtys: al.serialQtys, serialSeqs: al.serialSeqs } : {}) });
        }
      }
      const bDisc = Number(l.discountPct ?? 0); if (bDisc > 0) await gateDiscount();
      const bcost = Math.round(comps.reduce((a, c) => a + c.unitCost * c.perBundle, 0));
      tiered ??= planAllows((await entitlementOf(store, ctx.tenantId)).plan.id, "tieredPricing");
      const brules = tiered ? await loadRules(store, ctx, p.$id, "") : [];
      const bprice = resolvePrice(brules, { basePrice: await baseAt(p, p.$id, "", l.seenPrice, String(p.name)), unit: "", factor: undefined, qty: bq, baseQty: bq, customerCategory: category, at: soldAt });
      lines.push({ productId: p.$id, name: String(p.name), unitPrice: bprice.unitPrice, amount: bprice.amount, qty: bq, discountPct: bDisc, ...(bcost > 0 ? { unitCost: bcost } : {}), components: comps, ...(bprice.source !== "base" ? { priceSource: bprice.source, priceRuleId: bprice.ruleId, basePrice: Number(p.price) } : {}) });
      continue;
    }
    const scale = scaleOf(p); scales.set(p.$id, scale);
    // Article décliné : la vente porte sur UNE variante (prix, coût, stock propres). Les ventes d'un article simple ne peuvent pas citer de variante.
    const variantId = l.variantId ? String(l.variantId) : "";
    let v: Awaited<ReturnType<Store["get"]>> = null;
    if (p.hasVariants) {
      if (!variantId) throw new HttpError(400, `Choisissez une variante pour ${p.name}`);
      v = await store.get("article_variants", variantId);
      if (!v || v.tenantId !== ctx.tenantId || v.shopId !== ctx.shopId || v.productId !== p.$id || v.archived) throw new HttpError(404, `Variante introuvable : ${p.name}`);
    } else if (variantId) throw new HttpError(400, `${p.name} n'a pas de variantes`);
    // Quantité : dans l'unité de vente choisie (l'unité de base par défaut) ; convertie en unité de base, sans reste.
    const soldUnit = l.unit && l.unit !== (p.unit || "piece") ? String(l.unit) : "";
    let qty: number, unitQty: number | undefined, factor: number | undefined;
    try {
      if (soldUnit) {
        // Conditionnements : fonction Pro. Après un retour à Business, la vente à l'unité de base reste possible, pas les conversions.
        packagingOk ??= planAllows((await entitlementOf(store, ctx.tenantId)).plan.id, "packaging");
        if (!packagingOk) throw new HttpError(402, "Les conditionnements (carton, paquet…) sont réservés à la formule Pro.");
        const u = await store.get("article_units", unitRowId(p.$id, soldUnit));
        if (!u || u.productId !== p.$id || u.active === false) throw new HttpError(400, `Unité « ${soldUnit} » non définie pour ${p.name}`);
        unitQty = qtyFor(l.qty, 3); factor = Number(u.factor); qty = convertQty(unitQty, factor, scale);
      } else qty = qtyFor(l.qty, scale);
    } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(400, `${p.name} : ${(e as Error).message}`); }
    const key = `${p.$id}|${soldUnit}|${variantId}${l.damaged ? `|${l.damaged}` : ""}`; if (seenKeys.has(key)) throw new HttpError(400, `Ligne en double : ${p.name}`); seenKeys.add(key);
    const al = await allocate(p, v, variantId, qty, scale, prevLines[li], l.serials, l.serialQtys, soldUnit);
    const lots = al.lots, serials = al.serials, serialQtys = al.serialQtys, serialSeqs = al.serialSeqs, trackedCost = al.trackedCost;
    // Remise > 0 réservée aux managers
    const discountPct = Number(l.discountPct ?? 0);
    if (discountPct > 0) await gateDiscount();
    // Le coût du moment est figé sur la vente (la marge d'un rapport ne bouge pas quand le coût moyen change plus tard).
    // Un coût non renseigné (0) n'est PAS figé : sinon la marge afficherait 100 % sur ce produit.
    const cost = trackedCost ?? Number((v ?? p).cost ?? 0);
    // Prix : base de l'article/variante, ou règle de tarification gagnante. Le prix retenu et sa source sont figés dans la ligne.
    tiered ??= planAllows((await entitlementOf(store, ctx.tenantId)).plan.id, "tieredPricing");
    const rules = tiered ? await loadRules(store, ctx, p.$id, v?.$id ?? "") : [];
    const price = resolvePrice(rules, { basePrice: await baseAt(v ?? p, p.$id, v?.$id ?? "", l.seenPrice, v ? `${p.name} — ${v.label}` : String(p.name)), unit: soldUnit, factor, qty: soldUnit ? unitQty! : qty, baseQty: qty, customerCategory: category, at: soldAt });
    // Démarque de péremption : part de la ligne servie par des lots démarqués. La caisse (même hors ligne) envoie ce qu'elle a affiché ; retenu seulement dans la limite d'une démarque qui a réellement eu cours.
    let markdown = 0;
    if (!existing && lots?.length) {
      mdHistory ??= await markdownHistory(store, ctx);
      const due = markdownDiscount(price.amount, scaledInt(qty, scale), lots.map((x) => ({ qty: scaledInt(x.qty, scale), pct: pctAt(mdHistory!, x.lotId, soldAt) })));
      const seen = l.seenMarkdown === undefined || l.seenMarkdown === null ? due : Number(l.seenMarkdown);
      if (!(seen >= 0 && seen <= Math.max(due, Math.round((price.amount * recentMaxPct(mdHistory, p.$id, v?.$id ?? "", soldAt)) / 100) + 1))) throw new HttpError(409, `Prix démarqué périmé : ${p.name}. Actualisez la caisse.`);
      markdown = Math.round(seen);
      if (markdown > 0 && discountPct > 0) throw new HttpError(400, `${p.name} est déjà démarqué : pas de remise en plus`);
    }
    // Article abîmé : prix fixé sur sa fiche ; vente hors ligne acceptée si la fiche était ouverte à l'heure de la vente.
    let damaged = "";
    if (!existing && l.damaged) {
      const d = await damagedRecord(store, ctx, String(l.damaged));
      if (!d || d.productId !== p.$id || d.variantId !== (v?.$id ?? "") || soldUnit || lots?.length || serials?.length || d.at > soldAt || (d.closedAt && d.closedAt < soldAt)) throw new HttpError(409, `${p.name} : ce prix abîmé n'est plus disponible`);
      const left = await damagedLeft(store, ctx, d); if (qty > left) throw new HttpError(409, `${p.name} : plus que ${left} exemplaire(s) abîmé(s)`);
      if (discountPct > 0) throw new HttpError(400, `${p.name} est vendu à prix abîmé : pas de remise en plus`);
      damaged = d.$id; markdown = Math.max(0, price.amount - Math.round(d.price * qty));
    }
    lines.push({ ...(damaged ? { damaged } : {}), ...(markdown > 0 ? { markdown, baseAmount: price.amount } : {}), productId: p.$id, name: v ? `${p.name} — ${v.label}` : p.name, unitPrice: price.unitPrice, amount: price.amount - markdown, qty, ...(v ? { variantId: v.$id } : {}), discountPct, ...(cost > 0 ? { unitCost: cost } : {}), ...(soldUnit ? { unit: soldUnit, unitQty, factor } : {}), ...(lots?.length ? { lots: lots.map((x) => ({ lotId: x.lotId, lotNo: x.lotNo, qty: x.qty })) } : {}), ...(serials?.length ? { serials, serialQtys, serialSeqs } : {}), ...(price.source !== "base" ? { priceSource: price.source, priceRuleId: price.ruleId, basePrice: Number((v ?? p).price) } : {}) });
  }
  // Promotions : calculées ICI, à la date de la vente, par le moteur partagé (Business : remises simples ; Pro : familles avancées, cumul, coupon, ciblage, budgets).
  // Jamais cumulées avec un prix de tarification spécial ni une remise manuelle. Une reprise réutilise l'instantané déjà figé dans la vente : une vente confirmée n'est jamais recalculée.
  type Applied = EvalResult["applied"][number];
  let promoApplied: Applied[] = []; let promoMeta: Map<string, { id: string; usageLimit?: number; usageCount: number; code?: string; budget?: number; storeBudget?: number }> = new Map();
  let promoDecisions: Decision[] = []; let promoNotes: string[] = []; let couponInfo: (CouponCheck & { coupon?: Record<string, unknown> & { $id: string } }) | undefined; const promoById = new Map<string, Promo>(); let couponRef: { id: string; code: string } | undefined; let promoPro = false;
  const metaOf = (pr: Record<string, unknown> | null | undefined, id: string, code?: string, storeBudget?: number) => ({ id, usageLimit: pr?.usageLimit == null ? undefined : Number(pr.usageLimit), usageCount: Number(pr?.usageCount ?? 0), code, budget: pr?.budget == null ? undefined : Number(pr.budget), storeBudget });
  if (existing) {
    for (const [i, l] of lines.entries()) { const md = prevLines[i] as { damaged?: string; markdown?: number; baseAmount?: number; amount?: number } | undefined; if (md?.damaged) l.damaged = md.damaged; if (md?.markdown) { l.markdown = md.markdown; l.baseAmount = md.baseAmount; l.amount = md.amount; } }
    for (const [i, l] of lines.entries()) { const pr = (prevLines[i] as { promo?: PromoSnap; promos?: PromoPart[]; couponRef?: { id: string; code: string }; baseAmount?: number; amount?: number } | undefined); if (pr?.promo) { l.promo = pr.promo; l.promos = pr.promos ?? [pr.promo]; l.baseAmount = pr.baseAmount; l.amount = pr.amount; if (pr.couponRef) couponRef = pr.couponRef; } }
    const by = new Map<string, Applied>();
    for (const [i, l] of lines.entries()) for (const pt of l.promos ?? []) { const a = by.get(pt.id) ?? { promoId: pt.id, name: pt.name, ...(pt.code ? { code: pt.code } : {}), family: (pt.family ?? "simple") as Applied["family"], discount: 0, lineIndexes: [] }; a.discount += pt.discount; a.lineIndexes.push(i); by.set(pt.id, a); }
    promoApplied = [...by.values()];
    for (const a of promoApplied) { const pr = await store.get("promotions", a.promoId); promoMeta.set(a.promoId, metaOf(pr, a.promoId, a.code)); }
  } else {
    const planId = (await entitlementOf(store, ctx.tenantId)).plan.id; promoOn ??= planAllows(planId, "promotions"); promoPro = planAllows(planId, "promotionsPro");
    if (input.couponCode && !promoPro) throw new HttpError(402, "Les coupons sont réservés à la formule Pro.");
    if (promoOn) {
      const ev = await evaluateForSale(store, ctx, lines.map((l, i) => ({ index: i, productId: l.productId, keys: [...(l.variantId ? [l.variantId] : []), ...(psku.get(l.productId) ? [`sku:${psku.get(l.productId)}`] : [])], category: pcat.get(l.productId), qty: l.qty, baseAmount: Number(l.amount ?? Math.round(l.unitPrice * l.qty)), unitCost: l.unitCost, eligible: !l.markdown && !l.damaged && !(Number(l.discountPct ?? 0) > 0) && (!l.priceSource || l.priceSource === "base") })), { customerId: customer?.$id, now: new Date(soldAt), couponCode: input.couponCode, pro: promoPro });
      couponInfo = ev.coupon; for (const p of ev.promos) promoById.set(p.id, p);
      if (input.couponCode && ev.coupon && !ev.coupon.ok && !input.dryRun) { await logInvalidCoupon(store, ctx, ev.coupon, customer?.$id); throw new HttpError(409, ev.coupon.message); }
      for (const r of ev.lines) if (r.discount > 0 && r.parts.length) { const l = lines[r.index]!; const base = Number(l.amount ?? Math.round(l.unitPrice * l.qty)); l.baseAmount = base; l.amount = base - r.discount;
        l.promos = r.parts.map((pt) => { const pr = promoById.get(pt.promoId)!; return { id: pr.id, name: pr.name, ...(pr.code ? { code: pr.code } : {}), kind: pr.kind, value: pr.value, family: pr.family ?? "simple", discount: pt.discount }; }); l.promo = { ...l.promos[0]!, discount: r.discount }; }
      promoApplied = ev.applied; promoDecisions = ev.decisions; promoNotes = ev.notes;
      promoMeta = new Map(ev.promos.map((x) => [x.id, metaOf({ usageLimit: x.usageLimit, usageCount: x.usageCount, budget: x.budget }, x.id, x.code, x.storeOverrides?.[ctx.shopId]?.budget)]));
      if (ev.coupon?.ok && promoApplied.some((a) => a.promoId === ev.coupon!.promotionId)) { couponRef = { id: ev.coupon.couponId!, code: ev.coupon.code }; for (const l of lines) if (l.promos?.length) l.couponRef = couponRef; }
    }
  }
  let total = cartTotal(lines);
  // Protection des marges (Pro) : marge de chaque ligne sur le coût figé, au prix FINAL (promotions et remises comprises)
  const shopRow = await store.get("shops", ctx.shopId.slice(0, 36)); const minMargin = Math.max(0, Math.min(100, Number(shopRow?.minMarginPct ?? 0)));
  const margins = lines.map((l, index) => { const amount = lineTotal(l); const cost = l.unitCost ? Math.round(l.unitCost * l.qty) : null; const pct = cost !== null && amount > 0 ? Math.round(((amount - cost) / amount) * 1000) / 10 : null;
    const level = cost === null || l.markdown || l.damaged ? null : amount <= 0 || amount < cost ? "below_cost" as const : minMargin > 0 && pct !== null && pct < minMargin ? "low_margin" as const : null; return { index, name: l.name, amount, cost, marginPct: pct, level }; });
  const marginAlerts = margins.filter((m) => m.level).map((m) => ({ index: m.index, name: m.name, level: m.level!, marginPct: m.marginPct, amount: m.amount, cost: m.cost!, thresholdPct: minMargin }));
  if (proPos && marginAlerts.length && !(await hasRight(store, ctx, "approve"))) needs.margin = true;
  const knownCost = margins.filter((m) => m.cost !== null); const estMargin = knownCost.reduce((a, m) => a + m.amount - m.cost!, 0);
  if (input.dryRun) return { dryRun: true as const, fp, margin: { alerts: marginAlerts, thresholdPct: minMargin, estimated: estMargin, coveredAmount: knownCost.reduce((a, m) => a + m.amount, 0), lines: margins.map((m) => ({ index: m.index, cost: m.cost, marginPct: m.marginPct })) }, needsApproval: needs, pro: promoPro, proPos, total, discountTotal: lines.reduce((a, l) => a + (l.promo?.discount ?? 0), 0), promotions: promoApplied, decisions: promoDecisions, notes: promoNotes,
    coupon: couponInfo ? { ok: couponInfo.ok, code: couponInfo.code, message: couponInfo.message, applied: !!couponRef } : undefined,
    lines: lines.map((l) => ({ productId: l.productId, ...(l.variantId ? { variantId: l.variantId } : {}), name: l.name, qty: l.qty, amount: l.amount ?? Math.round(l.unitPrice * l.qty), ...(l.markdown ? { markdown: l.markdown } : {}), ...(l.promo ? { baseAmount: l.baseAmount, promo: l.promo, promos: l.promos } : {}) })) };

  // Droits et approbations hiérarchiques (Pro) : exigés avant toute écriture ; chaque approbation ne sert qu'une fois, pour ce panier
  const approvalOps: BatchOp[] = [];
  if (!existing) for (const k of ["discount", "margin"] as const) if (needs[k]) {
    const id = String(input.approvals?.[k] ?? ""); if (!id) throw approvalNeeded(k as ApprovalKind, k === "discount" ? "remise manuelle : droit « remise » ou approbation d'un responsable requis" : `marge sous le seuil sur ${marginAlerts.map((m) => m.name).join(", ")}`, fp);
    approvalOps.push(...(await claimApproval(store, ctx, id, k, saleId, fp)));
  }
  // 2) Client, points
  let redeem = 0; const lrules = customer ? await loyaltyRulesOf(store, ctx) : undefined;
  if (input.redeemPoints !== undefined && input.redeemPoints !== null && !(Number.isFinite(Number(input.redeemPoints)) && Number(input.redeemPoints) >= 0)) throw new HttpError(400, "Points à utiliser invalides");
  if (input.redeemPoints && customer) {
    redeem = Math.min(Math.floor(input.redeemPoints), redeemablePoints(Number(customer.points ?? 0), total, lrules));
    total -= redeem * lrules!.redeemCfaPerPoint;
  }

  // 3) Paiements : QR = lien confirmé, montant exact, non déjà utilisé
  const links: Record<string, unknown>[] = [];
  const refOf = (p: { reference?: unknown }) => { const r = String(p.reference ?? "").trim(); if (/[\u0000-\u001f]/.test(r) || r.length > 64) throw new HttpError(400, "Référence de paiement invalide"); return r; };
  const verified = new Map<number, boolean>(); const refs = new Map<number, string>(); const voucherUses: { code: string; amount: number; slot: number }[] = []; const refClaims: { method: string; ref: string; original: string; amount: number }[] = [];
  for (const [pi, p] of input.payments.entries()) {
    if (!(Number.isFinite(Number(p.amount)) && Number(p.amount) > 0)) throw new HttpError(400, "Montant de paiement invalide : il doit être strictement positif"); // jamais de montant négatif ou nul (dette effacée, bon recrédité)
    const ref = refOf(p); if (ref) refs.set(pi, ref);
    if (p.method === ("voucher" as PaymentMethod)) { // bon d'achat / avoir : code obligatoire, solde et titulaire vérifiés côté serveur
      if (!proPos) throw new HttpError(402, "Les bons d'achat sont réservés à la formule Pro."); if (!ref) throw new HttpError(400, "Saisissez le code du bon d'achat");
      const code = ref.toUpperCase(); if (voucherUses.some((u) => u.code === code)) throw new HttpError(400, "Le même bon est utilisé deux fois");
      const v = await voucherByCode(store, ctx, code); if (!v) throw new HttpError(404, "Bon d'achat inconnu");
      if (v.status !== "active") throw new HttpError(409, "Bon d'achat désactivé"); if (v.expiresAt && Date.parse(v.expiresAt) < Date.now()) throw new HttpError(409, "Bon d'achat expiré");
      if (v.customerId && v.customerId !== (customer?.$id ?? "")) throw new HttpError(409, "Bon nominatif : identifiez son titulaire à la caisse");
      const amt = toFcfa(p.amount); if (amt > v.balance) throw new HttpError(409, `Solde du bon insuffisant (${v.balance.toLocaleString("fr-FR")} FCFA)`);
      voucherUses.push({ code, amount: amt, slot: v.uses }); verified.set(pi, true); refs.set(pi, code); continue;
    }
    if (proPos && ref && p.method !== "cash") { if (refClaims.some((c) => c.ref === ref.toUpperCase() && c.method === p.method)) throw new HttpError(400, `Référence « ${ref} » saisie deux fois dans la même vente`); await assertRefFree(store, ctx, p.method, ref, saleId); refClaims.push({ method: p.method, ref: ref.toUpperCase(), original: ref, amount: toFcfa(p.amount) }); }
    if (isQrMethod(p.method) && !p.linkId) { // Mobile Money saisi à la main (sans lien confirmé) : référence obligatoire, paiement marqué « non vérifié » (l'application ne confirme rien d'externe)
      if (ref.length < 4) throw new HttpError(400, `Paiement ${p.method === "wave" ? "Wave" : "Orange Money"} : saisissez la référence de la transaction (4 caractères au moins)`); verified.set(pi, false); continue;
    }
    if (p.method === "card") verified.set(pi, false);
    if (isQrMethod(p.method)) {
      verified.set(pi, false); const link = p.linkId ? await store.get("payment_links", p.linkId) : null; if (link?.txRef && !refs.has(pi)) refs.set(pi, String(link.txRef).slice(0, 64));
      if (!link || link.tenantId !== ctx.tenantId || link.shopId !== ctx.shopId) throw new HttpError(400, "Lien de paiement introuvable");
      if (link.status !== "paid") throw new HttpError(402, "Paiement QR non confirmé");
      if (link.provider !== p.method || Number(link.amount) !== toFcfa(p.amount)) throw new HttpError(400, "Lien de paiement incompatible");
      if (link.saleId && link.saleId !== saleId) throw new HttpError(409, "Lien déjà utilisé");
      links.push(link);
    }
  }
  const credit = input.payments.filter((p) => p.method === "credit").reduce((s, p) => s + toFcfa(p.amount), 0);
  if (credit > 0) {
    if (!customer) throw new HttpError(400, "Client requis pour un crédit");
    const ok = canExtendCredit({ balance: Number(customer.creditBalance ?? 0), limit: Number(customer.creditLimit ?? 0) }, credit);
    if (!ok.ok && !existing) throw new HttpError(409, ok.error);
  }
  const payments = input.payments.map((p, pi) => ({ method: p.method as PaymentMethod, amount: toFcfa(p.amount), ...(refs.get(pi) ? { reference: refs.get(pi) } : {}), ...(verified.has(pi) ? { verified: verified.get(pi) } : {}) })) as (Payment & { reference?: string; verified?: boolean })[];
  const s = settle(total, payments);
  if (!s.ok) throw new HttpError(402, s.error);

  const number = existing?.number ?? `V-${soldAt.slice(0, 10).replace(/-/g, "")}-${saleId.slice(0, 6).toUpperCase()}`;
  // Écart avec le prix actuel : tracé pour le gérant (identifiant fixe, une seule fois par vente).
  if (priceGaps.length) await store.create("audit_log", `pg${moveId(saleId, 0).slice(1)}`, ctx.tenantId, { tenantId: ctx.tenantId, shopId: ctx.shopId, userId: ctx.userId, action: "price.offline_gap", detail: `Vente ${number}, ancien prix appliqué — ${priceGaps.join(" ; ")}`.slice(0, 1000) });
  // Numéros de série : chaque vente « réserve » son numéro par un mouvement à identifiant unique (numéro + cycle) ; le deuxième vendeur échoue, quel que soit le moment.
  const claimed: string[] = [];
  const serialEntries = lines.flatMap((l) => (l.components ? l.components.map((c) => ({ productId: c.productId, variantId: c.variantId, serials: c.serials, serialQtys: c.serialQtys, serialSeqs: c.serialSeqs })) : [{ productId: l.productId, variantId: l.variantId, serials: l.serials, serialQtys: l.serialQtys, serialSeqs: l.serialSeqs }])); // séries des lignes ET des composants de bundles
  // Un numéro peut figurer sur plusieurs lignes de la même vente (il porte une quantité) : on réserve et on met à jour une seule fois par numéro, pour le total prélevé.
  const serialGroups = new Map<string, { productId: string; variantId?: string; sn: string; take: number; seq: number }>();
  for (const l of serialEntries) for (const [k, sn] of (l.serials ?? []).entries()) {
    const rid = serialRowId(l.productId, sn); const take = l.serialQtys?.[k] ?? 1; const g = serialGroups.get(rid);
    if (g) g.take += take; else serialGroups.set(rid, { productId: l.productId, variantId: l.variantId, sn, take, seq: l.serialSeqs?.[k] ?? serialSeq(serialRows.get(rid) ?? (await store.get("article_serials", rid))) });
  }
  for (const [rid, g] of serialGroups) {
    const cid = `${rid}_${g.seq}`.slice(0, 36); // numéro + compteur de prélèvements : un seul encaissement obtient ce prélèvement
    const ok = await store.create("stock_moves", cid, ctx.tenantId, { tenantId: ctx.tenantId, shopId: ctx.shopId, productId: g.productId, ...(g.variantId ? { variantId: g.variantId } : {}), serial: g.sn, qty: g.take, kind: "sale", refId: number, userId: ctx.userId });
    if (ok) claimed.push(cid);
    else if ((await store.get("stock_moves", cid))?.refId !== number) { for (const c of claimed) await store.remove("stock_moves", c); throw new HttpError(409, `Numéro de série déjà vendu ou en cours de vente : ${g.sn}`); }
  }

  // Promotions : chaque utilisation est réservée (limite globale et budget atomiques) et liée à CETTE vente, avec l'instantané des règles ; en cas d'échec, séries, promotions et coupon sont annulés.
  const usageCreated: { promoId: string; id: string }[] = []; let couponUsage: { couponId: string; id: string } | undefined;
  const ruleSnap = (p?: Promo) => (p ? { name: p.name, code: p.code, family: p.family ?? "simple", kind: p.kind, value: p.value, scope: p.scope, category: p.category, tiers: p.tiers, bogo: p.bogo, comboItems: p.comboItems, requireItems: p.requireItems, stackable: p.stackable, priority: p.priority, minQty: p.minQty, minCart: p.minCart, maxLinePct: p.maxLinePct, maxCartDiscount: p.maxCartDiscount, budget: p.budget, minMarginPct: p.minMarginPct, startAt: p.startAt, endAt: p.endAt, storeScope: p.storeScope, homeShopId: p.homeShopId, requiresCoupon: p.requiresCoupon, customerRules: p.customerRules, allowBelowMargin: p.allowBelowMargin } : {});
  try {
    for (const a of promoApplied) {
      const id = await recordUsage(store, ctx, promoMeta.get(a.promoId)!, { saleId, saleNumber: number, customerId: customer?.$id, discount: a.discount, usedAt: soldAt, baseAmount: a.lineIndexes.reduce((s, i) => s + (lines[i]!.baseAmount ?? 0), 0), family: a.family, rules: ruleSnap(promoById.get(a.promoId)), decisions: promoDecisions.slice(0, 40),
        ...(couponRef && couponInfo?.promotionId === a.promoId ? { couponId: couponRef.id } : {}),
        lines: a.lineIndexes.map((i) => ({ index: i, productId: lines[i]!.productId, name: lines[i]!.name, category: pcat.get(lines[i]!.productId) ?? "", qty: lines[i]!.qty, base: lines[i]!.baseAmount, discount: lines[i]!.promos?.find((x) => x.id === a.promoId)?.discount ?? 0, cost: lines[i]!.unitCost ? Math.round(lines[i]!.unitCost! * lines[i]!.qty) : null })) });
      if (id) usageCreated.push({ promoId: a.promoId, id });
    }
    if (couponRef && !input.dryRun) {
      const crow = couponInfo?.coupon ?? (await store.get("promotion_coupons", couponRef.id)); if (crow) { const cu = await useCoupon(store, ctx, crow as never, { saleId, customerId: customer?.$id, usedAt: soldAt }); if (cu) couponUsage = { couponId: couponRef.id, id: cu }; }
    }
  } catch (e) { for (const c of claimed) await store.remove("stock_moves", c); for (const u of usageCreated) await releaseUsage(store, u.promoId, u.id); if (couponUsage) await releaseCoupon(store, couponUsage.couponId, couponUsage.id); throw e; }

  // 4) Écritures idempotentes : la vente passe "pending" -> "posted" -> "paid"
  const shop = await store.get("shops", ctx.shopId);
  const vatRatePct = Number(shop?.vatRatePct ?? 18);
  const vat = total - Math.round(total / (1 + vatRatePct / 100));
  // Mode ATOMIQUE (transaction Appwrite) : vente, mouvements de stock, écritures comptables, client et trace sont validés ensemble ou pas du tout. Reprise d'une ancienne vente partielle ou panier géant : enchaînement idempotent historique.
  const batchMode = !existing && lines.length * 3 + payments.length * 2 + 24 <= MAX_BATCH; const ops: BatchOp[] = [];
  const wc = async (table: string, id: string, data: Record<string, unknown>) => { if (batchMode) ops.push({ kind: "create", table, id, tenantId: ctx.tenantId, data }); else await store.create(table, id, ctx.tenantId, data); };
  const wu = async (table: string, id: string, data: Record<string, unknown>) => { if (batchMode) ops.push({ kind: "update", table, id, data }); else await store.update(table, id, data); };
  await wc("sales", saleId, {
    tenantId: ctx.tenantId, shopId: ctx.shopId, number, total, vat, customerId: customer?.$id ?? "", cashierId: ctx.userId,
    payments: JSON.stringify(payments), lines: JSON.stringify(lines), status: batchMode ? "paid" : "pending", clientId: saleId, soldAt,
  });
  const base = saleId.slice(0, 28);
  for (const [i, l] of lines.entries()) { // mouvements en entiers de sous-unités ; l'unité vendue est tracée sur le mouvement
    if (l.components?.length) { // bundle : un mouvement de vente par composant (et par lot) ; les séries sont déjà tracées par leurs réservations
      for (const [k, c] of l.components.entries()) {
        if (c.serials?.length) continue;
        const csc = scales.get(c.productId) ?? 0; const cm = { tenantId: ctx.tenantId, shopId: ctx.shopId, productId: c.productId, kind: "sale", refId: number, userId: ctx.userId, ...(c.variantId ? { variantId: c.variantId } : {}) };
        if (c.lots?.length) for (const [m, a] of c.lots.entries()) await wc("stock_moves", moveId(saleId, i, k, m), { ...cm, lotId: a.lotId, qty: scaledInt(a.qty, csc) });
        else await wc("stock_moves", moveId(saleId, i, k), { ...cm, qty: scaledInt(c.qty, csc) });
      }
      continue;
    }
    if (l.serials?.length) continue; // les séries sont déjà tracées par leurs mouvements de réservation
    const scale = scales.get(l.productId) ?? 0; const common = { tenantId: ctx.tenantId, shopId: ctx.shopId, productId: l.productId, kind: "sale", refId: number, userId: ctx.userId, ...(l.variantId ? { variantId: l.variantId } : {}) };
    if (l.lots?.length) { for (const [k, a] of l.lots.entries()) await wc("stock_moves", `${base}_m${i}_${k}`, { ...common, lotId: a.lotId, qty: scaledInt(a.qty, scale), ...(l.unit ? { unit: l.unit, unitQty: l.unitQty } : {}) }); continue; }
    await wc("stock_moves", `${base}_m${i}`, { ...common, qty: scaledInt(l.qty, scale), ...(l.unit ? { unit: l.unit, unitQty: l.unitQty } : {}) });
  }
  // Les numéros prélevés : quantité restante diminuée ; « vendu » (avec référence de vente et fin de garantie) seulement quand il n'en reste plus.
  for (const [rid, g] of serialGroups) {
    const row = await store.get("article_serials", rid); if (!row) continue;
    if (serialSeq(row) !== g.seq) continue; // prélèvement déjà appliqué (reprise de la vente)
    const rest = Math.max(0, serialRemaining(row) - g.take); const months = Number(row.warrantyMonths ?? 0); const multi = Number(row.initialQty ?? 1) > 1;
    await wu("article_serials", rid, { qty: rest, seq: g.seq + 1, ...(rest === 0 ? { status: "sold", saleId, saleRef: number, soldAt, ...(months > 0 && !multi ? { warrantyUntil: warrantyEnd(soldAt, months) } : {}) } : {}) });
  }
  const j = saleJournal({ ref: number, date: soldAt, totalTtc: total, vatRatePct, payments });
  for (const [i, e] of j.entries.entries())
    await wc("journal_entries", `${base}_j${i}`, { tenantId: ctx.tenantId, shopId: ctx.shopId, ref: number, account: e.account, debit: e.debit, credit: e.credit, label: e.label, date: soldAt });
  if (!batchMode) await store.update("sales", saleId, { status: "posted" });

  // 5) Client : crédit, points, cumul annuel (appliqué une seule fois) ; la vente passe « paid » (déjà le cas en mode atomique)
  const current = batchMode ? { status: "posted" } : await store.get("sales", saleId);
  if (current?.status === "posted") {
    if (customer) {
      const spend = Number(customer.annualSpend ?? 0) + total;
      const pts = Number(customer.points ?? 0) - redeem + earnedPoints(total, tierFor(spend, lrules), lrules);
      await wu("customers", customer.$id, { creditBalance: Number(customer.creditBalance ?? 0) + credit, points: pts, annualSpend: spend });
    }
    for (const l of links) await wu("payment_links", l.$id as string, { saleId });
    if (!batchMode) await store.update("sales", saleId, { status: "paid" });
  }
  for (const l of lines) if (l.damaged) await wc("audit_log", soldId(saleId, l.damaged), { tenantId: ctx.tenantId, shopId: ctx.shopId, userId: ctx.userId, action: "damaged.sold", detail: JSON.stringify({ id: l.damaged, qty: l.qty }) });
  await wc("audit_log", `${base}_a`, { tenantId: ctx.tenantId, shopId: ctx.shopId, userId: ctx.userId, action: "sale.checkout", detail: `${number} ${total}` });
  const put = async (o: BatchOp) => { if (o.kind === "create") await wc(o.table, o.id, o.data); else if (o.kind === "update") await wu(o.table, o.id, o.data); };
  if (batchMode) for (const [k, n] of slotKeys) await wc("payment_refs", `sk${createHash("sha1").update(`${ctx.tenantId}|${k}|${n}`).digest("hex").slice(0, 28)}`, { tenantId: ctx.tenantId, shopId: ctx.shopId, saleId, method: "stock", reference: `${k}#${n}`.slice(0, 64), amount: 0 }); // une seule vente peut occuper un rang de stock : la perdante rejoue la lecture
  for (const o of approvalOps) await put(o);
  for (const c of refClaims) { const o = refClaimOp(ctx, c.method, c.original, saleId, c.amount); await put(o); }
  for (const u of voucherUses) { const o = voucherUseOp(ctx, u.code, u.amount, saleId, u.slot); await put(o); }
  if (proPos) { const o = ledgerOp(ctx, { kind: "sale", ref: number, key: saleId, amount: total, at: soldAt, sessionId: (await openSessionOf(store, ctx))?.$id as string | undefined, payload: { saleId, payments: payments.map((x) => ({ method: x.method, amount: x.amount, ...(x.reference ? { reference: x.reference } : {}) })), customerId: customer?.$id ?? "" } }); await put(o); }
  if (batchMode) {
    try { await store.batch(ops); }
    catch (e) {
      const again = await store.get("sales", saleId); if (again?.status === "paid" && again.tenantId === ctx.tenantId) return { saleId, number: again.number, duplicate: true }; // même vente validée en parallèle : un seul exemplaire (les réservations, à identifiants déterministes, appartiennent à la vente gagnante : on n'y touche pas)
      for (const c of claimed) await store.remove("stock_moves", c); for (const u of usageCreated) await releaseUsage(store, u.promoId, u.id); if (couponUsage) await releaseCoupon(store, couponUsage.couponId, couponUsage.id);
      const tries = (input as { __try?: number }).__try ?? 0;
      if (e instanceof HttpError && e.status === 409 && tries < 12 && !input.dryRun) { await new Promise((r) => setTimeout(r, Math.floor(Math.random() * 15 * (tries + 1)))); return checkout(store, ctx, { ...input, __try: tries + 1 } as CheckoutInput); } // conflit de rang (vente simultanée) : on relit le stock réel et on rejoue
      throw e;
    }
  }
  const warnings: string[] = [];
  if (proPos) for (const pid of new Set(lines.flatMap((l) => (l.components ? l.components.map((c) => c.productId) : [l.productId])))) { const bal = await stockScaled(store, pid); if (bal < 0) { warnings.push(`Stock négatif détecté après la vente (${pid})`); await store.create("audit_log", newIdLocal(), ctx.tenantId, { tenantId: ctx.tenantId, shopId: ctx.shopId, userId: ctx.userId, action: "stock.negative", detail: `${number} ${pid} ${bal}` }); } }
  return { saleId, number, total, change: s.change, duplicate: false, ...(proPos ? { verifyCode: receiptCode(ctx.tenantId, number, total, soldAt) } : {}), ...(warnings.length ? { warnings } : {}) };
}
