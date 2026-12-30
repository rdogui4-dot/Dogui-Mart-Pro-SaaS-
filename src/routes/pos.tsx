import { CaisseTabs } from "@/components/CaisseTabs";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ScanLine, Minus, Plus, Search, X, Trash2, UserRound, Percent, TicketPercent, Undo2, PauseCircle, PlayCircle, CalendarCheck, ShoppingBag, ClipboardPaste } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { holdCart, loadHeld, removeHeld, MAX_HELD, type HeldCart } from "@/lib/held-carts";
import { Sheet } from "@/components/ui";
import { cartTotal, formatFcfa, type CartLine } from "@/domain/money";
import { evaluatePay, METHOD_LABEL, type PayLine } from "@/domain/pay";
import { PayPanel, newPayLine } from "@/components/PayPanel";
import { Confirm, Thumb } from "@/components/ui";
import { getShop, list, qtyOf, variantQty, type Product, type Customer, type UnitRow, type VariantRow, type RuleRow } from "@/lib/data";
import { Query } from "@/lib/appwrite";
import { convertQty, formatQty, fromScaled, qtyFor, scaleOf, scaledInt } from "@/domain/quantity";
import { unitLabel } from "@/domain/articles";
import { planAllows } from "@/domain/features";
import { markdownDiscount } from "@/domain/markdown";
import { resolvePrice, ruleFromRow, categoryLabel } from "@/domain/pricing";
import { useSubscription } from "./subscription-core";
import { useStockLevels } from "@/lib/queries";
import { onSyncResult, queueSale, syncPending, type SyncResult } from "@/lib/offline";
import { FavStar, SimPanel, SuggestStrip, useDensity, useFavorites, useShortcuts, type ApprovalKind, type Sim, type Suggest } from "@/components/PosPro";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { serialRemaining, trackingOf } from "@/domain/tracking";
import { Scanner } from "@/components/Scanner";
import { QrPay } from "@/components/QrPay";
import { receiptModel, type ReceiptSale } from "@/domain/documents";
import { deliverPdf, pdfBlob } from "@/lib/pdf";
import { isVirtualBundle } from "@/domain/bundles";
import { OrderPaste, type OrderItem } from "./pos-order";


/** Ligne du panier : quantité de base (pour le prix et le stock) + unité vendue si un conditionnement est choisi. */
type Preview = { total: number; discountTotal: number; promotions: { promoId: string; name: string; code?: string; discount: number }[]; decisions?: { promoId: string; name: string; outcome: "applied" | "refused"; message: string; reason: string }[]; notes?: string[]; pro?: boolean; coupon?: { ok: boolean; code: string; message: string; applied: boolean }; lines: { amount: number; baseAmount?: number; promo?: { name: string; code?: string; discount: number }; promos?: { name: string; discount: number }[] }[] };
type PosLine = CartLine & { key: string; scale: number; basePrice: number; unit?: string; unitQty?: number; factor?: number; variantId?: string; serials?: string[]; snQty?: Record<string, number>; damaged?: string; damagedPrice?: number };
const keyOf = (productId: string, unit?: string, variantId?: string) => `${productId}|${unit ?? ""}|${variantId ?? ""}`;
const plus = (a: number, b: number, scale: number) => fromScaled(scaledInt(a, scale) + scaledInt(b, scale), scale);

export function PosPage() {
  const { session } = useSession(); const s = session!;
  const products = useQuery({ queryKey: ["products"], queryFn: () => list<Product>("products", s, [], 500), staleTime: 60_000 });
  const stock = useStockLevels();
  const customers = useQuery({ queryKey: ["customers"], queryFn: () => list<Customer>("customers", s, [], 500) });
  const unitsQ = useQuery({ queryKey: ["units-all", s.shopId], queryFn: () => list<UnitRow>("article_units", s, [Query.equal("active", true)], 500), staleTime: 60_000 });
  const variantsQ = useQuery({ queryKey: ["variants-all", s.shopId], queryFn: () => list<VariantRow>("article_variants", s, [Query.equal("archived", false)], 500), staleTime: 60_000 });
  const variantsOf = (id: string) => (variantsQ.data ?? []).filter((v) => v.productId === id);
  const [pickVar, setPickVar] = useState<(Product & { $id: string }) | null>(null);
  const unitsOf = (id: string) => (unitsQ.data ?? []).filter((u) => u.productId === id);
  const [cart, setCart] = useState<PosLine[]>([]); const [pick, setPick] = useState<{ p: Product & { $id: string }; v?: VariantRow } | null>(null);
  const [q, setQ] = useState(""); const [scan, setScan] = useState(false);
  const favs = useFavorites(s.shopId); const dens = useDensity(); const searchRef = useRef<HTMLInputElement>(null); const [favOnly, setFavOnly] = useState(false);
  const [payLines, setPayLines] = useState<PayLine[]>(() => [newPayLine("cash")]); const [confirm, setConfirm] = useState(false); const [qrLine, setQrLine] = useState<string | null>(null); const [cat, setCat] = useState(""); const [custQ, setCustQ] = useState(""); const [busy, setBusy] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [msg, setMsg] = useState(""); const [couponIn, setCouponIn] = useState(""); const [coupon, setCoupon] = useState("");
  const [last, setLast] = useState<ReceiptSale | null>(null); const [lastName, setLastName] = useState<string | undefined>();
  const shop = useQuery({ queryKey: ["shop"], queryFn: () => getShop(s), staleTime: 300_000 });
  const smart = planAllows(useSubscription().data?.entitlement.plan.id, "smartPos"); const manager = s.role === "owner" || s.role === "manager"; const qc = useQueryClient();
  const cashQ = useQuery({ queryKey: ["cash-current", s.shopId], enabled: smart && navigator.onLine, staleTime: 15_000, retry: 1, queryFn: () => api<{ session: { id: string; openedAt: string } | null; required: boolean }>(s, "cash.current") });
  const needSession = !!cashQ.data?.required && !cashQ.data.session;
  const payCfg = useQuery({ queryKey: ["pay-settings", s.shopId], enabled: navigator.onLine, staleTime: 300_000, queryFn: () => list<{ waveTemplate?: string; orangeTemplate?: string }>("payment_settings", s, [], 1) });
  const qrConfigured = { wave: !!payCfg.data?.[0]?.waveTemplate, orange: !!payCfg.data?.[0]?.orangeTemplate };

  /** Ajoute `qty` (dans l'unité `unit`, base par défaut) au panier. Lève une Error lisible si la quantité n'est pas valable pour cet article. */
  function addLine(p: Product & { $id: string }, qtyInput: string | number, unit = "", v?: VariantRow) {
    const scale = scaleOf(p); const key = keyOf(p.$id, unit, v?.$id);
    const u = unit ? unitsOf(p.$id).find((x) => x.unit === unit) : undefined; if (unit && !u) throw new Error("Unité inconnue");
    const entered = unit ? qtyFor(qtyInput, 3) : qtyFor(qtyInput, scale);
    setCart((c) => {
      const ex = c.find((l) => l.key === key);
      const unitQty = unit ? plus(ex?.unitQty ?? 0, entered, 3) : undefined;
      const qty = unit ? convertQty(unitQty!, u!.factor, scale) : plus(ex?.qty ?? 0, entered, scale);
      const line: PosLine = { key, productId: p.$id, name: v ? `${p.name} — ${v.label}` : p.name, unitPrice: v ? v.price : p.price, basePrice: v ? v.price : p.price, qty, scale, ...(v ? { variantId: v.$id } : {}), ...(unit ? { unit, unitQty, factor: u!.factor } : {}) };
      return ex ? c.map((l) => (l.key === key ? line : l)) : [...c, line];
    });
  }
  /** Article simple (entier, sans conditionnement) : ajout direct ; sinon on demande la quantité et l'unité. */
  const add = (p: Product & { $id: string }, v?: VariantRow) => { if (p.hasVariants && !v) { setPickVar(p); return; } if (trackingOf(p) === "serial" && cart.some((l) => l.serials && l.productId === p.$id && (l.variantId ?? "") === (v?.$id ?? ""))) { setMsg("Cet article est saisi par numéro de série : scannez l'étiquette de chaque unité (ou retirez la ligne pour une attribution automatique)."); return; } if (scaleOf(p) > 0 || unitsOf(p.$id).length) { setPick({ p, v }); return; } try { addLine(p, 1, "", v); } catch (e) { setMsg((e as Error).message); } };
  /** Article à numéro de série : une ligne par article/variante, quantité = nombre de numéros saisis ; le serveur vérifie qu'ils existent et sont disponibles. */
  function addSerials(p: Product & { $id: string }, v: VariantRow | undefined, list: string[], remaining = 1) {
    const key = `${keyOf(p.$id, "", v?.$id)}|serial`;
    setCart((c) => { c = c.filter((l) => !(l.productId === p.$id && (l.variantId ?? "") === (v?.$id ?? "") && !l.serials)); const ex = c.find((l) => l.key === key); const all = [...new Set([...(ex?.serials ?? []), ...list])]; const snQty: Record<string, number> = { ...(ex?.snQty ?? {}) };
      for (const sn of list) snQty[sn] = remaining > 1 ? Math.min(remaining, (snQty[sn] ?? 0) + 1) : 1; // un numéro à quantité : chaque scan ajoute une unité, dans la limite de ce qui reste
      const line: PosLine = { key, productId: p.$id, name: v ? `${p.name} — ${v.label}` : p.name, unitPrice: v ? v.price : p.price, basePrice: v ? v.price : p.price, qty: all.reduce((t, sn) => t + (snQty[sn] ?? 1), 0), scale: 0, serials: all, snQty, ...(v ? { variantId: v.$id } : {}) };
      return ex ? c.map((l) => (l.key === key ? line : l)) : [...c, line]; });
  }
  const step = (key: string, d: 1 | -1) => setCart((c) => c.flatMap((l) => {
    if (l.key !== key) return [l];
    const next = l.unit ? plus(l.unitQty!, d, 3) : plus(l.qty, d, l.scale);
    if (!(next > 0)) return [];
    try { return [l.unit ? { ...l, unitQty: next, qty: convertQty(next, l.factor!, l.scale) } : { ...l, qty: next }]; } catch { return [l]; }
  }));
  /** Code scanné = numéro de série d'une unité précise (étiquette collée sur l'appareil) : cette unité est ajoutée au panier. */
  async function bySerial(code: string) {
    try {
      const r = await list<{ productId: string; variantId?: string; serial: string; status: string; qty?: number | null }>("article_serials", s, [Query.equal("serial", code.trim().toUpperCase())], 5);
      const hit = r[0]; const p = hit && products.data?.find((x) => x.$id === hit.productId);
      if (!hit || !p) return setMsg(`Code inconnu : ${code}`);
      if (hit.status !== "available" || serialRemaining(hit) <= 0) return setMsg(`Numéro de série ${hit.serial} indisponible (${hit.status === "sold" ? "déjà vendu" : hit.status})`);
      const remaining = serialRemaining(hit); const inCart = cart.find((l) => l.serials?.includes(hit.serial))?.snQty?.[hit.serial] ?? 0;
      if (remaining > 1 && inCart >= remaining) return setMsg(`Numéro ${hit.serial} : les ${remaining} unités restantes sont déjà dans le panier`);
      addSerials(p as Product & { $id: string }, variantsQ.data?.find((v) => v.$id === hit.variantId), [hit.serial], remaining);
    } catch { setMsg(`Code inconnu : ${code}`); }
  }
  // Articles abîmés à prix réduit : liste gardée en cache pour la vente hors ligne.
  const damagedQ = useQuery({ queryKey: ["damaged-till", s.shopId], retry: 0, staleTime: 60_000, enabled: smart, queryFn: () => api<{ items: { id: string; productId: string; variantId: string; name: string; price: number; code: string; left: number }[] }>(s, "damaged.till") });
  function addDamaged(d: { id: string; productId: string; variantId: string; name: string; price: number; left: number }) {
    const p = products.data?.find((x) => x.$id === d.productId); if (!p) return setMsg("Article introuvable");
    const v = d.variantId ? variantsQ.data?.find((x) => x.$id === d.variantId) : undefined; const key = `d:${d.id}`; const base = v ? v.price : p.price;
    setCart((c) => { const ex = c.find((l) => l.key === key); if (ex) return ex.qty + 1 > d.left ? c : c.map((l) => (l.key === key ? { ...l, qty: l.qty + 1 } : l));
      return [...c, { key, productId: p.$id, name: d.name, unitPrice: base, basePrice: base, qty: Math.min(1, d.left), scale: scaleOf(p as never), damaged: d.id, damagedPrice: d.price, ...(d.variantId ? { variantId: d.variantId } : {}) }]; });
  }
  const [order, setOrder] = useState(false);
  const [holdOrder, setHoldOrder] = useState(false);
  const addOrder = (items: OrderItem[], client: string, hold: boolean) => {
    // « en attente » ne mélange jamais la commande avec un panier déjà commencé
    if (hold && cart.length) { setOrder(false); return setMsg("Un panier est en cours : mettez-le d'abord en attente, puis recollez la commande."); }
    const failed: string[] = []; for (const it of items) { try { addLine(it.p, it.qty, it.unit, it.v); } catch (e) { failed.push(`${it.p.name} : ${(e as Error).message}`); } }
    setOrder(false); if (client) setCustomerId(client); setHoldOrder(hold && !failed.length);
    setMsg(failed.length ? failed.join(" · ") : `${items.length} ligne(s) ajoutée(s) au panier : vérifiez avant d'encaisser.`);
  };
  const byCode = (code: string) => {
    const damagedHit = damagedQ.data?.items.find((x) => x.code === code); if (damagedHit) { addDamaged(damagedHit); setScan(false); return; }
    const v = variantsQ.data?.find((x) => x.barcode === code || x.sku === code); const vp = v && products.data?.find((x) => x.$id === v.productId && !x.archived);
    if (v && vp) add(vp as Product & { $id: string }, v);
    else { const p = products.data?.find((x) => !x.archived && (x.barcode === code || x.sku === code)); if (p) add(p as Product & { $id: string }); else void bySerial(code); }
    setScan(false);
  };
  const categories = useMemo(() => [...new Set((products.data ?? []).filter((p) => !p.archived).map((p) => p.category).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b, "fr")), [products.data]);
  const shown = useMemo(() => (products.data ?? []).filter((p) => !p.archived && (!cat || p.category === cat) && (!favOnly || favs.ids.includes(p.$id)) && [p.name, p.sku, p.barcode].some((x) => String(x ?? "").toLowerCase().includes(q.trim().toLowerCase()))).slice(0, 60), [products.data, q, cat, favOnly, favs.ids]);
  const customer = customers.data?.find((c) => c.$id === customerId);
  // Tarifs avancés (Pro) : mêmes règles et même moteur que le serveur, évalués à l'instant de la vente. Le serveur recalcule et fait foi.
  const tiered = planAllows(useSubscription().data?.entitlement.plan.id, "tieredPricing");
  const rulesQ = useQuery({ queryKey: ["rules-all", s.shopId], enabled: tiered, queryFn: () => list<RuleRow>("article_price_rules", s, [], 500), staleTime: 60_000 });
  // Démarque de péremption : lots vendables des articles démarqués (gardés en cache pour la vente hors ligne).
  const lotsOn = planAllows(useSubscription().data?.entitlement.plan.id, "lots");
  const markdowns = useQuery({ queryKey: ["markdown-till", s.shopId], enabled: lotsOn, retry: 0, staleTime: 60_000, queryFn: () => api<{ items: { key: string; lots: { qty: number; pct: number }[] }[] }>(s, "markdown.till") });
  const pricedAt = (at: string) => cart.map((l) => {
    const rules = tiered ? (rulesQ.data ?? []).filter((r) => r.productId === l.productId && (r.variantId ?? "") === (l.variantId ?? "")).map((r) => ruleFromRow(r as never)) : [];
    const res = resolvePrice(rules, { basePrice: l.basePrice, unit: l.unit ?? "", factor: l.factor, qty: l.unit ? l.unitQty! : l.qty, baseQty: l.qty, customerCategory: customer?.category ?? "", at });
    if (l.damaged) { const cut = Math.max(0, res.amount - Math.round(l.damagedPrice! * l.qty)); return { ...l, unitPrice: res.unitPrice, amount: res.amount - cut, markdown: cut, source: res.source, discountPct: 0 }; }
    const md = markdowns.data?.items.find((x) => x.key === `${l.productId}|${l.variantId ?? ""}`);
    const markdown = md ? markdownDiscount(res.amount, scaledInt(l.qty, l.scale), md.lots) : 0;
    return { ...l, unitPrice: res.unitPrice, amount: res.amount - markdown, markdown, source: res.source, discountPct: !markdown && (manager || pro) ? l.discountPct : 0 };
  });
  const priced = pricedAt(new Date().toISOString());
  // Promotions (Business) : le SERVEUR calcule remises et total (aperçu = même calcul qu'une vraie vente, rien n'est écrit) ; hors ligne, elles sont appliquées à la synchronisation.
  const promoOn = planAllows(useSubscription().data?.entitlement.plan.id, "promotions"); 
  /** Prix de base affiché à la vente : le serveur le retient s'il a réellement eu cours (vente envoyée après un changement de prix). */
  const seenPrice = (l: { productId: string; variantId?: string }) => (l.variantId ? variantsQ.data?.find((v) => v.$id === l.variantId)?.price : products.data?.find((p) => p.$id === l.productId)?.price);
  const apiLines = cart.map((l, i) => ({ productId: l.productId, ...(l.damaged ? { damaged: l.damaged } : {}), seenPrice: seenPrice(l), ...(lotsOn && trackingOf(products.data?.find((p) => p.$id === l.productId) ?? {}) === "lot" ? { seenMarkdown: priced[i]?.markdown ?? 0 } : {}), ...(!priced[i]?.markdown && (manager || pro) && (l.discountPct ?? 0) > 0 ? { discountPct: l.discountPct } : {}), ...(l.variantId ? { variantId: l.variantId } : {}), ...(l.serials ? { qty: l.qty, serials: l.serials, serialQtys: l.serials.map((sn) => l.snQty?.[sn] ?? 1) } : l.unit ? { qty: l.unitQty!, unit: l.unit } : { qty: l.qty }) }));
  const proOn = planAllows(useSubscription().data?.entitlement.plan.id, "promotionsPro"); const pro = planAllows(useSubscription().data?.entitlement.plan.id, "smartPosPro");
  const [approvals, setApprovals] = useState<Partial<Record<ApprovalKind, string>>>({}); const [asked, setAsked] = useState<Partial<Record<ApprovalKind, string>>>({}); const [askBusy, setAskBusy] = useState(false);
  const cartSig = JSON.stringify(apiLines) + customerId + coupon; useEffect(() => { setApprovals({}); setAsked({}); }, [cartSig]); // une approbation ne vaut que pour CE panier
  const sugg = useQuery({ queryKey: ["pos-suggest", s.shopId, [...new Set(cart.map((l) => l.productId))].sort().join(","), customerId], enabled: pro && navigator.onLine, staleTime: 60_000, retry: 0, placeholderData: keepPreviousData, queryFn: () => api<Suggest>(s, "pos.suggest", { productIds: [...new Set(cart.map((l) => l.productId))], customerId: customerId || undefined }) });
  const sim = useQuery({ queryKey: ["pos-sim", s.shopId, cartSig], enabled: pro && cart.length > 0 && navigator.onLine, retry: 0, staleTime: 0, queryFn: () => api<Sim>(s, "pos.simulate", { lines: apiLines, customerId: customerId || undefined, ...(coupon ? { couponCode: coupon } : {}) }) });
  const simD = sim.data && !sim.isFetching ? sim.data : undefined; const blockedSim = pro && !!simD && (!simD.ok || ((simD.needsApproval.margin && !approvals.margin) || (simD.needsApproval.discount && !approvals.discount)));
  const pendingIds = Object.values(asked).filter(Boolean); const apprQ = useQuery({ queryKey: ["pos-approvals", s.shopId, pendingIds.join(",")], enabled: pendingIds.length > 0, refetchInterval: 4000, queryFn: () => api<{ approvals: { id: string; status: string }[] }>(s, "approval.list", {}) });
  useEffect(() => { for (const k of ["margin", "discount"] as const) { const id = asked[k]; const r = id ? apprQ.data?.approvals.find((a) => a.id === id) : undefined; if (r?.status === "approved") { setApprovals((a) => ({ ...a, [k]: id })); setAsked((a) => ({ ...a, [k]: undefined })); } else if (r && (r.status === "rejected" || r.status === "expired")) { setMsg(`Demande d'approbation ${r.status === "rejected" ? "refusée" : "expirée"}`); setAsked((a) => ({ ...a, [k]: undefined })); } } }, [apprQ.data]);
  async function requestApproval(kind: ApprovalKind) { if (!simD?.ok) return; setAskBusy(true); try { const r = await api<{ id: string }>(s, "approval.request", { kind, refId: simD.fp, amount: simD.total, details: { total: simD.total, alertes: simD.alerts.map((a) => a.message).slice(0, 5) } }); setAsked((a) => ({ ...a, [kind]: r.id })); setMsg("Demande envoyée : un responsable doit l'approuver dans Caisse Pro › Approbations"); } catch (e) { setMsg((e as Error).message); } finally { setAskBusy(false); } }
  const [lastId, setLastId] = useState(""); const [lastSync, setLastSync] = useState<SyncResult | undefined>();
  useEffect(() => onSyncResult((r) => { if (r.clientId === lastId) setLastSync(r); }), [lastId]);
  const preview = useQuery({ queryKey: ["promo-preview", s.shopId, JSON.stringify(apiLines), customerId, coupon], enabled: promoOn && cart.length > 0 && navigator.onLine, retry: 0, staleTime: 0, queryFn: () => api<Preview>(s, "promotions.preview", { lines: apiLines, customerId: customerId || undefined, ...(coupon ? { couponCode: coupon } : {}) }) });
  const pv = promoOn && preview.data && !preview.isFetching ? preview.data : undefined; const waiting = promoOn && cart.length > 0 && navigator.onLine && preview.isFetching;
  const panelRef = useRef<HTMLDivElement>(null); const [panelSeen, setPanelSeen] = useState(false);
  useEffect(() => { const el = panelRef.current; if (!el || typeof IntersectionObserver === "undefined") return; const io = new IntersectionObserver(([e]) => setPanelSeen(!!e?.isIntersecting), { threshold: 0.15 }); io.observe(el); return () => io.disconnect(); }, [cart.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const goPanel = () => panelRef.current?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  const total = pv ? pv.total : cartTotal(priced);
  const payState = evaluatePay(total, payLines, { hasCustomer: !!customer, credit: customer ? { balance: customer.creditBalance ?? 0, limit: customer.creditLimit ?? 0 } : undefined });
  const resetPay = () => setPayLines([newPayLine("cash")]);
  const [narrow, setNarrow] = useState(() => typeof matchMedia === "function" && matchMedia("(max-width: 639px)").matches);
  useEffect(() => { if (typeof matchMedia !== "function") return; const m = matchMedia("(max-width: 639px)"); const f = () => setNarrow(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []); // téléphone : présentation compacte et proportionnée (Android 360-430 px)
  const nav = useNavigate(); const [askClear, setAskClear] = useState(false); const [resume, setResume] = useState(false);
  const catCount = useMemo(() => { const m = new Map<string, number>(); for (const p of products.data ?? []) { if (p.archived) continue; m.set("", (m.get("") ?? 0) + 1); if (p.category) m.set(p.category, (m.get(p.category) ?? 0) + 1); } return m; }, [products.data]);
  const [held, setHeld] = useState<HeldCart<PosLine>[]>(() => loadHeld<PosLine>(s.shopId));
  const clearCart = () => { setCart([]); resetPay(); setCustomerId(""); setCoupon(""); setCouponIn(""); };
  const focusSoon = (sel: string) => setTimeout(() => { const el = document.querySelector<HTMLElement>(sel); el?.scrollIntoView({ block: "center" }); el?.focus(); }, 60);
  /** Barre d'actions du kit : chaque action mène à une fonction réelle ; indisponible = bouton désactivé avec la raison. */
  const act = {
    client: () => { if (!cart.length) return setMsg("Ajoutez d'abord un article : le client se choisit dans le panier."); focusSoon("#pos-client"); },
    discount: () => { if (!(manager || pro)) return setMsg("Remise manuelle réservée au gérant (ou à la caisse Pro)."); if (!cart.length) return setMsg("Panier vide."); focusSoon('[aria-label^="Remise "]'); },
    voucher: () => { if (!pro) return setMsg("Bons d'achat : caisse Pro."); if (!cart.length) return setMsg("Panier vide."); setPayLines((l) => (l.some((x) => x.method === "voucher") ? l : [newPayLine("voucher"), ...l])); focusSoon('[aria-label^="Code du bon"]'); },
    returns: () => { if (!smart) return setMsg("Retours et remboursements : formule Business ou supérieure."); void nav({ to: "/ventes", search: { retour: "1" } as never }); },
    hold: () => { const label = `${new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} · ${cart.length} article${cart.length > 1 ? "s" : ""}${customer ? ` · ${customer.name}` : ""}`; const r = holdCart<PosLine>(s.shopId, { label, lines: cart, customerId, coupon }); if (!r.ok) return setMsg(r.reason); setHeld(r.list); clearCart(); setMsg(`Panier mis en attente (${label}).`); },
    resume: (h: HeldCart<PosLine>) => { if (cart.length) return setMsg("Mettez d'abord le panier en cours en attente (ou videz-le) avant d'en reprendre un autre."); const known = new Set((products.data ?? []).filter((x) => !x.archived).map((x) => x.$id)); const lines = h.lines.filter((l) => known.has(l.productId)); setCart(lines); setCustomerId(h.customerId); setCoupon(h.coupon); setCouponIn(h.coupon); setHeld(removeHeld<PosLine>(s.shopId, h.id)); setResume(false); setMsg(lines.length < h.lines.length ? `Panier repris : ${h.lines.length - lines.length} article(s) retiré(s) du catalogue entre-temps. Prix et promotions recalculés.` : "Panier repris : prix et promotions recalculés à l'instant."); },
  };

  // le panier de la commande est d'abord affiché à jour, puis mis en attente
  useEffect(() => { if (holdOrder && cart.length) { setHoldOrder(false); act.hold(); } }, [holdOrder, cart]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Validation définitive (après confirmation explicite). Le serveur revérifie prix, remises, stock, plafond de crédit, références et idempotence (clientId) ; la vente est mise en file locale puis envoyée. */
  async function submit() {
    setMsg(""); if (!payState.ok) return setMsg(payState.errors[0] ?? "Paiement incohérent"); setBusy(true);
    try {
      const clientId = crypto.randomUUID(); const soldAt = new Date().toISOString();
      const linesAt = pricedAt(soldAt).map((l, i) => (pv?.lines[i] ? { ...l, amount: pv.lines[i]!.amount, name: pv.lines[i]!.promo ? `${l.name} (promo ${pv.lines[i]!.promo!.name})` : l.markdown ? `${l.name} (${l.damaged ? "abîmé" : "démarque"})` : l.name } : l.markdown ? { ...l, name: `${l.name} (${l.damaged ? "abîmé" : "démarque"})` } : l)); const tot = pv ? pv.total : cartTotal(linesAt); // prix évalués à la date de la vente envoyée au serveur
      const st2 = evaluatePay(tot, payLines, { hasCustomer: !!customer, credit: customer ? { balance: customer.creditBalance ?? 0, limit: customer.creditLimit ?? 0 } : undefined }); if (!st2.ok) return setMsg(st2.errors[0] ?? "Paiement incohérent");
      await queueSale({ clientId, soldAt, customerId: customerId || undefined, ...(coupon && pv?.coupon?.ok ? { couponCode: coupon } : {}), lines: apiLines, payments: st2.payments, ...(approvals.margin || approvals.discount ? { approvals } : {}), session: s }); setLastId(clientId); setLastSync(undefined);
      // Même formule de numéro que le serveur : le ticket imprimé hors ligne porte le bon numéro.
      setLast({ number: `V-${soldAt.slice(0, 10).replace(/-/g, "")}-${clientId.slice(0, 6).toUpperCase()}`, soldAt, total: tot, change: st2.change, lines: linesAt.map((l) => ({ name: l.unit ? `${l.name} (${formatQty(l.unitQty!)} ${unitLabel(l.unit).toLowerCase()})` : l.name, qty: l.qty, unitPrice: l.unitPrice, amount: l.amount, discountPct: l.discountPct })), payments: st2.payments.map((p) => ({ method: p.method, amount: p.amount, reference: p.reference })) });
      setLastName(customer?.name); setCart([]); resetPay(); setConfirm(false); setCoupon(""); setCouponIn(""); setMsg((st2.change ? `Vente enregistrée · monnaie à rendre ${formatFcfa(st2.change)}` : "Vente enregistrée") + " · en attente de confirmation du serveur");
      void syncPending().then((n) => { if (n) { void stock.refetch(); void customers.refetch(); void qc.invalidateQueries({ queryKey: ["cash-current"] }); } });
    } finally { setBusy(false); setConfirm(false); }
  }
  useShortcuts({ F2: () => searchRef.current?.focus(), F3: () => act.client(), F4: () => { if (cart.length && payState.ok && !busy) checkout(); }, F6: () => act.discount(), F7: () => act.voucher(), F8: () => { if (cart.length) setAskClear(true); }, F9: () => act.returns() });
  const checkout = () => { setMsg(""); if (blockedSim) return setMsg(simD && !simD.ok ? simD.blocked : "Approbation d'un responsable requise avant de valider"); if (needSession) return setMsg("Ouvrez la caisse avant de vendre (session de caisse obligatoire)"); if (!payState.ok) return setMsg(payState.errors[0] ?? "Paiement incohérent"); setConfirm(true); };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3 min-h-10">
        <h1 className="text-2xl font-bold">Caisse<span className="sr-only"> · Point de vente</span></h1>
        {smart && cashQ.data && (cashQ.data.session
          ? <Link to="/caisse" className="rounded-full bg-ok-bg text-ok text-xs font-bold px-3 min-h-10 inline-flex items-center gap-1 text-right">● Caisse ouverte depuis {new Date(cashQ.data.session.openedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} ›</Link>
          : <Link to="/caisse" className="rounded-full bg-warn-bg text-warn text-xs font-bold px-3 min-h-10 inline-flex items-center gap-1 text-right">○ Caisse fermée{cashQ.data.required ? " — ouverture obligatoire pour vendre" : ""} ›</Link>)}
      </div>
      <CaisseTabs current="/pos" />
      <div className={`lg:grid lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-4 lg:items-start ${cart.length > 0 ? "pb-16 lg:pb-0" : ""}`}>
      <div className="flex flex-col gap-3 min-w-0">
      <div className="flex gap-2">
        <div className="relative flex-1"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input ref={searchRef} className="input !pl-9" aria-label="Rechercher" placeholder="Nom, référence, code-barres" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && q.trim()) { const hit = (products.data ?? []).find((p) => !p.archived && (p.barcode === q.trim() || p.sku === q.trim())); if (hit) { add(hit as Product & { $id: string }); setQ(""); } else if (shown.length === 1) { add(shown[0] as Product & { $id: string }); setQ(""); } } }} />{q && <button className="absolute right-2 top-1/2 -translate-y-1/2 text-muted" aria-label="Effacer la recherche" onClick={() => setQ("")}><X size={16} /></button>}</div>
        <button className="btn" aria-label="Scanner" onClick={() => setScan(true)}><ScanLine /></button>
        {smart && <button type="button" className="btn-ghost icon-btn" aria-label="Coller une commande" title="Coller une commande" onClick={() => setOrder(true)}><ClipboardPaste size={20} aria-hidden="true" /></button>}
      </div>
      {order && <OrderPaste products={(products.data ?? []) as (Product & { $id: string })[]} variants={variantsQ.data ?? []} units={unitsQ.data ?? []} levels={stock.data} customers={customers.data ?? []} shop={String((shop.data as { name?: string } | null | undefined)?.name ?? "")} onClose={() => setOrder(false)} onAdd={addOrder} />}
      {!!damagedQ.data?.items.length && <details className="card !py-2"><summary className="text-sm font-semibold min-h-10 flex items-center cursor-pointer">Articles abîmés à prix réduit ({damagedQ.data.items.length})</summary>
        <div className="flex flex-wrap gap-2 pt-2">{damagedQ.data.items.map((d) => <button key={d.id} type="button" className="btn-ghost text-sm" onClick={() => addDamaged(d)}>{d.name} · {formatFcfa(d.price)} ({d.left})</button>)}</div></details>}
      {pro && <div className="flex items-center gap-2 text-xs text-muted"><button className="chip max-sm:!min-h-9 max-sm:!py-1 max-sm:!px-3 max-sm:text-xs" aria-pressed={favOnly} onClick={() => setFavOnly(!favOnly)}>★ Favoris ({favs.ids.length})</button><button className="chip hidden sm:inline-flex" onClick={dens.toggle}>{dens.density === "compact" ? "Cartes larges" : "Cartes compactes"}</button><span className="hidden sm:inline">F2 recherche · F4 encaisser · F8 vider</span></div>}
      {pro && <SuggestStrip data={sugg.data} hasCart={cart.length > 0} onAdd={(id) => { const p = (products.data ?? []).find((x) => x.$id === id); if (p) add(p as Product & { $id: string }); }} />}
      {categories.length > 0 && <nav aria-label="Catégories" className="scroll-x !gap-2">{[["", "Tous"], ...categories.map((c) => [c, c])].map(([k, l]) => { const on = cat === k; const n = k ? catCount.get(k) ?? 0 : catCount.get("") ?? 0; return <button key={k || "_all"} type="button" aria-current={on} onClick={() => setCat(on && k ? "" : k!)} className={`shrink-0 rounded-xl border px-3 sm:px-4 min-h-10 sm:min-h-12 flex max-sm:gap-1 sm:flex-col items-center justify-center leading-tight text-sm font-semibold transition ${on ? "bg-accent text-accent-ink border-accent shadow-[var(--shadow-card)]" : "bg-surface border-line text-main hover:bg-subtle"}`}><span>{l}</span><span className={`text-xs font-normal ${on ? "opacity-90" : "text-soft"}`}>({n})</span></button>; })}</nav>}
      {products.isLoading && <div className="grid grid-cols-2 gap-2" aria-busy="true">{Array.from({ length: 6 }, (_, i) => <div key={i} className="card h-24 animate-pulse bg-subtle" />)}</div>}
      {products.error && <p className="text-bad text-sm" role="alert">Impossible de charger le catalogue : {(products.error as Error).message} <button className="underline" onClick={() => void products.refetch()}>Réessayer</button></p>}
      <div className={`grid gap-2 ${narrow && dens.density !== "compact" ? "grid-cols-2 min-[400px]:grid-cols-3" : dens.density === "compact" ? "grid-cols-3 sm:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4"}`}>
        {shown.map((p) => {
          const inCart = cart.filter((l) => l.productId === p.$id).reduce((t, l) => plus(t, l.qty, l.scale), 0);
          const n = qtyOf(stock.data, p); const tracked = !p.hasVariants && !isVirtualBundle(p); const out = tracked && n <= 0;
          return (
            <button key={p.$id} disabled={out} onClick={() => add(p as Product & { $id: string })} className={`card d3-tile relative text-left flex disabled:opacity-40 ${dens.density === "compact" ? "gap-2 items-start !p-2" : `flex-col gap-2 ${narrow ? "!p-2.5" : "!p-3"}`}`}>
              {inCart > 0 && <span className="absolute -top-1.5 -left-1.5 min-w-7 h-7 px-1.5 rounded-full bg-gold text-gold-ink text-sm font-bold flex items-center justify-center shadow-sm"><span className="sr-only">Au panier : </span>{formatQty(inCart)}</span>}
              {p.imageFileId && (dens.density === "compact" ? <Thumb id={p.imageFileId} size={48} className="shrink-0" /> : <span className="flex justify-center rounded-lg bg-subtle py-1"><Thumb id={p.imageFileId} size={narrow ? 56 : 80} /></span>)}
              <span className="min-w-0 flex-1 w-full flex flex-col items-start gap-1">
                <span className={`flex w-full items-start justify-between gap-1 font-semibold leading-tight ${narrow ? "text-sm" : ""}`}><span className={narrow ? "line-clamp-2" : ""}>{p.name}</span>{pro && <FavStar on={favs.ids.includes(p.$id)} name={p.name} onClick={() => favs.toggle(p.$id)} />}</span>
                <span className={`inline-block rounded-full px-2 py-0.5 ${narrow ? "text-[0.6875rem]" : "text-xs"} font-semibold ${!tracked ? "bg-subtle text-soft" : out ? "bg-bad-bg text-bad" : n <= (p.minStock ?? 0) ? "bg-warn-bg text-warn" : "bg-ok-bg text-ok"}`}>{!tracked ? (p.hasVariants ? "Variantes" : "Pack") : out ? "Rupture" : `Stock : ${formatQty(n)}${(p.unit ?? "piece") !== "piece" ? ` ${unitLabel(p.unit).toLowerCase()}` : ""}`}</span>
                <span className="block mt-auto pt-1.5 max-w-full"><span className={`dmp-price ${narrow ? "text-sm" : "text-base"}`}>{p.hasVariants ? `dès ${formatFcfa(Math.min(...(variantsOf(p.$id).length ? variantsOf(p.$id).map((v) => v.price) : [p.price])))}` : formatFcfa(p.price)}</span></span>
                {p.hasVariants && <span className="block text-xs text-muted">Choisir une variante</span>}
              </span>
            </button>
          );
        })}
        {!products.isLoading && shown.length === 0 && <p className="col-span-2 text-muted text-center py-6">{(products.data ?? []).length ? "Aucun article ne correspond à la recherche." : "Aucun produit. Ajoutez-en dans Stock."}</p>}
      </div>
      {/* affichées une fois le catalogue là : sinon elles remontaient quand les tuiles remplaçaient les blocs d'attente (CLS) */}
      {!products.isLoading && <nav aria-label="Actions de caisse" className="card !p-2 flex flex-wrap gap-2 lg:sticky lg:bottom-0 z-10">
        {([
          { k: "client", l: "Client", key: "F3", i: UserRound, on: () => act.client(), dis: !cart.length, why: "Ajoutez d'abord un article" },
          ...(manager || pro ? [{ k: "disc", l: "Remise", key: "F6", i: Percent, on: () => act.discount(), dis: !cart.length, why: "Panier vide" }] : []),
          ...(pro ? [{ k: "voucher", l: "Avoir", key: "F7", i: TicketPercent, on: () => act.voucher(), dis: !cart.length, why: "Panier vide" }] : []),
          ...(smart ? [{ k: "ret", l: "Retour", key: "F9", i: Undo2, on: () => act.returns(), dis: false, why: "" }] : []),
          { k: "hold", l: "Mettre en attente", key: "", i: PauseCircle, on: () => act.hold(), dis: !cart.length, why: "Panier vide" },
          { k: "resume", l: `Reprendre${held.length ? ` (${held.length})` : ""}`, key: "", i: PlayCircle, on: () => setResume(true), dis: !held.length, why: "Aucun panier en attente" },
        ] as const).map((b) => { const I = b.i; return <button key={b.k} type="button" className="btn-ghost shrink-0 !min-h-11 sm:!min-h-12 !px-2.5 sm:!px-3 inline-flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm disabled:opacity-40" disabled={b.dis} title={b.dis ? b.why : undefined} onClick={b.on}><I size={18} aria-hidden="true" /><span>{b.l}</span>{b.key && <kbd className="hidden sm:inline text-[0.6875rem] text-soft font-sans">{b.key}</kbd>}</button>; })}
        {smart && <Link to="/caisse" className="btn-ghost shrink-0 !min-h-11 sm:!min-h-12 !px-2.5 sm:!px-3 inline-flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm ml-auto bg-[var(--tint-violet-bg)] !border-transparent text-[var(--tint-violet)] font-semibold"><CalendarCheck size={18} aria-hidden="true" />Fin de journée</Link>}
      </nav>}
      </div>
      <div ref={panelRef} id="panier" className="flex flex-col gap-3 min-w-0 scroll-mt-4 lg:sticky lg:top-0 lg:max-h-[calc(100vh-12rem)] lg:overflow-y-auto lg:overscroll-contain lg:pb-2" aria-label="Panier">
      {cart.length === 0 && <div className="hidden lg:block card text-center text-muted py-8">Panier vide : touchez un article pour l'ajouter.</div>}
      {cart.length > 0 && (
        <section className="card d3-flip-in flex flex-col gap-2 !p-0 overflow-clip shrink-0" aria-label="Panier de vente">
          <div className="flex items-center gap-2 px-4 py-3 bg-[var(--nav-bg)] text-[var(--nav-text)]"><h2 className="font-bold flex-1">Panier de vente <span className="font-normal text-[var(--nav-muted)]">({cart.length} article{cart.length > 1 ? "s" : ""})</span></h2><button type="button" className="icon-btn !min-h-9 !min-w-9 rounded-lg hover:bg-[var(--nav-hover)]" aria-label="Vider le panier (F8)" title="Vider le panier (F8)" onClick={() => setAskClear(true)}><Trash2 size={18} /></button></div>
          <div className="px-4 pb-4 flex flex-col gap-2">
          {priced.map((l, i) => (
            <div key={l.key} className="d3-line-in flex flex-wrap items-center justify-end gap-2 border-b border-line pb-2 last:border-0"><Thumb id={products.data?.find((x) => x.$id === l.productId)?.imageFileId} size={40} className="shrink-0" />
              <span className="flex-1 min-w-[11rem]"><span className="block font-semibold leading-tight">{l.name}</span><span className="text-xs text-muted">{l.unit ? `${formatQty(l.unitQty!)} ${unitLabel(l.unit).toLowerCase()} = ${formatQty(l.qty)} · ` : ""}{priced[i]?.markdown ? <span className="font-semibold text-warn">{l.damaged ? "Abîmé" : "Démarque"} −{formatFcfa(priced[i]!.markdown)} · </span> : null}{pv?.lines[i]?.promo ? <><s className="text-muted">{formatFcfa(pv.lines[i]!.baseAmount ?? 0)}</s> <b className="text-ok">−{formatFcfa(pv.lines[i]!.promo!.discount)} → {formatFcfa(pv.lines[i]!.amount)}</b></> : formatFcfa(l.amount)}{pv?.lines[i]?.promo && <span className="block text-ok">Promotion : {pv.lines[i]!.promo!.name}{pv.lines[i]!.promo!.code ? ` (${pv.lines[i]!.promo!.code})` : ""}</span>}{l.source !== "base" && <b className="ml-1 text-ok">· {l.source === "promo" ? "Promo" : l.source === "category" ? `Tarif ${categoryLabel(customer?.category).toLowerCase()}` : "Prix par quantité"}</b>}</span></span>
              {l.serials ? <><span className="text-xs text-muted max-w-[8rem] truncate" title={l.serials.join(", ")}>N° {l.serials.map((sn) => ((l.snQty?.[sn] ?? 1) > 1 ? `${sn} ×${l.snQty![sn]}` : sn)).join(", ")}</span><button className="btn-ghost icon-btn" aria-label="Retirer" onClick={() => setCart((c) => c.filter((x) => x.key !== l.key))}><Minus size={16} /></button></> : <>
              <span className="flex items-center gap-1 shrink-0"><button className="btn-ghost icon-btn" aria-label="Moins" onClick={() => step(l.key, -1)}><Minus size={16} /></button>
              <span className="min-w-8 text-center">{formatQty(l.unit ? l.unitQty! : l.qty)}</span>
              <button className="btn-ghost icon-btn" aria-label="Plus" onClick={() => step(l.key, 1)}><Plus size={16} /></button>{(manager || pro) && !priced[i]?.markdown && <input className="input !w-14 !py-1 !px-1 text-center text-xs" inputMode="numeric" aria-label={`Remise ${l.name} (%)`} placeholder="%" value={l.discountPct ? String(l.discountPct) : ""} onChange={(e) => { const v = Math.min(100, Number(e.target.value.replace(/\D/g, "")) || 0); setCart((c) => c.map((x) => (x.key === l.key ? { ...x, discountPct: v } : x))); }} />}</span></>}
            </div>
          ))}
          {promoOn && <>
            {pv && pv.discountTotal > 0 && <p className="text-sm text-ok" role="status">Remises : −{formatFcfa(pv.discountTotal)} ({pv.promotions.map((p) => (p.code ? `${p.name} · ${p.code}` : p.name)).join(", ")})</p>}
            {proOn && <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setCoupon(couponIn.trim().toUpperCase()); }}><input className="input flex-1 !py-2" aria-label="Coupon" autoCapitalize="characters" placeholder="Coupon (facultatif)" value={couponIn} onChange={(e) => setCouponIn(e.target.value)} /><button className="btn-ghost !py-2" type="submit">Appliquer</button>{coupon && <button className="btn-ghost !py-2" type="button" onClick={() => { setCoupon(""); setCouponIn(""); }}>Retirer</button>}</form>}
            {pv?.coupon && <p className={`text-xs ${pv.coupon.ok && pv.coupon.applied ? "text-ok" : "text-warn"}`} role="status">{pv.coupon.ok && !pv.coupon.applied ? `${pv.coupon.message}, mais la campagne liée ne s'applique pas à ce panier` : pv.coupon.message}</p>}
            {pv && !!pv.decisions?.length && <details className="text-xs text-muted"><summary className="cursor-pointer">Pourquoi ces remises ? ({pv.decisions.length})</summary><ul className="pt-1 flex flex-col gap-0.5">{pv.decisions.map((d) => <li key={d.promoId + d.outcome}><span className={d.outcome === "applied" ? "text-ok" : "text-muted"}>{d.outcome === "applied" ? "✓" : "✗"} {d.name}</span> — {d.message}</li>)}{(pv.notes ?? []).map((n) => <li key={n}>ℹ {n}</li>)}</ul></details>}
            {preview.isError && <p className="text-xs text-warn">Aperçu des promotions indisponible : {(preview.error as Error).message}</p>}
          </>}
          {pro && <SimPanel sim={simD} manager={manager} approvals={approvals} pending={asked} onRequest={(k) => void requestApproval(k)} busy={askBusy} />}
          <CustomerPick customers={customers.data ?? []} value={customerId} onChange={(id) => { setCustomerId(id); setMsg(""); }} q={custQ} setQ={setCustQ} loading={customers.isLoading} />
          <PayPanel total={total} lines={payLines} onChange={(l) => { setPayLines(l); setMsg(""); }} voucherOk={pro} onCheckVoucher={(code) => api<{ balance: number; usable: boolean; reason: string }>(s, "voucher.check", { code, customerId: customerId || undefined }).then((v) => ({ usable: v.usable, balance: v.balance, message: v.usable ? `Bon valable : solde ${formatFcfa(v.balance)}` : `Bon inutilisable : ${v.reason}` })).catch((e: Error) => ({ usable: false, balance: 0, message: e.message }))} hasCustomer={!!customer} credit={customer ? { balance: customer.creditBalance ?? 0, limit: customer.creditLimit ?? 0 } : undefined} qrConfigured={qrConfigured} onQr={(id) => (navigator.onLine ? setQrLine(id) : setMsg("Le QR nécessite une connexion"))} disabled={busy} />
          <div className="flex flex-col gap-2 lg:sticky lg:-bottom-2 lg:z-10 lg:bg-surface lg:py-2">
          <div className="rounded-xl bg-[var(--gold-soft)] border border-[color-mix(in_srgb,var(--gold)_45%,transparent)] px-3 py-2.5 flex flex-col gap-0.5">{pv && pv.discountTotal > 0 && <span className="flex justify-between text-sm text-soft"><span>Sous-total</span><span className="tabular-nums">{formatFcfa(total + pv.discountTotal)}</span></span>}{pv && pv.discountTotal > 0 && <span className="flex justify-between text-sm text-ok"><span>Remises</span><span className="tabular-nums">−{formatFcfa(pv.discountTotal)}</span></span>}<span className="flex items-baseline justify-between"><b className="text-brand">Total à payer</b><b className="text-2xl tabular-nums text-brand" aria-live="polite">{formatFcfa(total)}</b></span></div>
          <button className="btn-gold dmp-tag text-lg min-h-14 disabled:opacity-40" disabled={waiting || busy || !payState.ok || needSession || blockedSim} onClick={checkout}>{waiting ? "Calcul des remises…" : `Encaisser ${formatFcfa(total)}`}<span className="text-xs font-semibold opacity-75">F4</span></button>
          </div>
          {needSession && <p className="text-xs text-warn text-center">Caisse fermée : <Link to="/caisse" className="underline">ouvrir la caisse</Link> pour vendre.</p>}
          </div>
        </section>
      )}
      {msg && <p className="text-center text-warn">{msg}</p>}
      {lastId && cart.length === 0 && <p key={lastId} className={`d3-flip-in card !py-3 text-center text-sm ${lastSync?.status === "synced" ? "text-ok" : lastSync?.status === "rejected" ? "text-bad" : "text-warn"}`} role="status" data-sync={lastSync?.status ?? "pending"}>{lastSync?.status === "synced" ? `✓ Vente confirmée par le serveur${lastSync.number ? ` (n° ${lastSync.number})` : ""}` : lastSync?.status === "rejected" ? `✗ Vente refusée par le serveur : ${lastSync.error} — voir les ventes en attente` : navigator.onLine ? "⏳ En attente de synchronisation : le serveur n'a pas encore confirmé cette vente" : "⏳ Hors ligne — vente conservée sur cet appareil, en attente de synchronisation"}</p>}
      {last && cart.length === 0 && <div key={last.number} className="d3-flip-in grid grid-cols-2 gap-2">{([80, 58] as const).map((w) => <button key={w} className="btn-ghost text-sm" onClick={() => void pdfBlob(receiptModel(last, shop.data ?? null, lastName, { verifyCode: lastSync?.status === "synced" ? lastSync.verifyCode : undefined, pending: lastSync?.status !== "synced" }), w).then((b) => deliverPdf(b, `${last.number}-${w}mm.pdf`))}>Ticket {w} mm</button>)}</div>}
      </div>
      </div>
      {cart.length > 0 && !panelSeen && (
        <div className="lg:hidden fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 px-3 pb-2 pointer-events-none">
          <button type="button" className="btn-gold dmp-tag w-full pointer-events-auto !flex !justify-between shadow-md !text-sm whitespace-nowrap" onClick={goPanel}><span className="truncate">{cart.length} {narrow ? "art." : `article${cart.length > 1 ? "s" : ""}`} · <b className="tabular-nums">{formatFcfa(total)}</b></span><span className="shrink-0">Voir le paiement ›</span></button>
        </div>
      )}
      {qrLine && (() => { const ln = payLines.find((x) => x.id === qrLine); return ln && (ln.method === "wave" || ln.method === "orange") ? <QrPay session={s} provider={ln.method} amount={Number(ln.amount.replace(/\s/g, ""))} onPaid={(id) => { setPayLines((ls) => ls.map((x) => (x.id === qrLine ? { ...x, linkId: id } : x))); setQrLine(null); }} onCancel={() => setQrLine(null)} /> : null; })()}
      {confirm && <Confirm text={`Valider la vente de ${formatFcfa(total)} ? ${payLines.map((l) => `${METHOD_LABEL[l.method]} ${formatFcfa(Number(l.amount.replace(/\s/g, "")) || 0)}`).join(" + ")}${payState.change ? ` · monnaie à rendre ${formatFcfa(payState.change)}` : ""}${customer ? ` · client ${customer.name}` : ""}. Le stock sera décrémenté à la confirmation.`} confirmLabel={busy ? "Validation…" : "Valider la vente"} onNo={() => setConfirm(false)} onYes={() => void submit()} />}
      {pickVar && <VariantDialog p={pickVar} variants={variantsOf(pickVar.$id)} levels={stock.data} onClose={() => setPickVar(null)} onPick={(v) => { const p = pickVar; setPickVar(null); add(p, v); }} />}
      {pick && <QtyDialog p={pick.p} v={pick.v} units={unitsOf(pick.p.$id)} onClose={() => setPick(null)} onAdd={(q, unit) => { addLine(pick.p, q, unit, pick.v); setPick(null); }} />}
      {scan && <Scanner onCode={byCode} onClose={() => setScan(false)} />}
      {askClear && <Confirm text="Vider le panier ? Les articles, le client et les paiements saisis seront retirés." confirmLabel="Vider" danger onYes={() => { clearCart(); setAskClear(false); }} onNo={() => setAskClear(false)} />}
      {resume && <Sheet title="Paniers en attente" size="panel" onClose={() => setResume(false)}>
        <p className="text-xs text-soft">Conservés sur cet appareil uniquement ({held.length}/{MAX_HELD}). Le stock n'est pas réservé ; prix et promotions sont recalculés à la reprise.</p>
        {!held.length && <p className="text-sm text-muted">Aucun panier en attente.</p>}
        {held.map((h) => <div key={h.id} className="card flex items-center gap-3"><ShoppingBag size={20} className="text-accent shrink-0" aria-hidden="true" /><div className="min-w-0 flex-1"><b className="block truncate">{h.label}</b><span className="text-xs text-muted">{h.lines.length} ligne(s) · mis en attente le {new Date(h.at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span></div>
          <button type="button" className="btn !min-h-10 !py-1.5 text-sm" onClick={() => act.resume(h)}>Reprendre</button><button type="button" className="btn-ghost icon-btn !min-h-10 text-bad" aria-label={`Supprimer le panier ${h.label}`} onClick={() => setHeld(removeHeld<PosLine>(s.shopId, h.id))}><Trash2 size={16} /></button></div>)}
      </Sheet>}
    </div>
  );
}

/** Quantité et unité d'un article décimal ou conditionné (kilo, litre, carton…). Le prix de la ligne est calculé par le même code que le serveur. */
function QtyDialog({ p, v, units, onClose, onAdd }: { p: Product & { $id: string }; v?: VariantRow; units: UnitRow[]; onClose: () => void; onAdd: (qty: string, unit: string) => void }) {
  const [unit, setUnit] = useState(""); const [qty, setQty] = useState(""); const [err, setErr] = useState("");
  const scale = scaleOf(p); const u = units.find((x) => x.unit === unit);
  let base = 0, ok = false;
  try { const e = unit ? qtyFor(qty, 3) : qtyFor(qty, scale); base = unit ? convertQty(e, u!.factor, scale) : e; ok = true; } catch { /* saisie incomplète */ }
  return (
    <div className="fixed inset-0 z-50 bg-[var(--overlay)] flex items-end justify-center p-4" role="dialog" aria-modal="true" aria-label="Quantité">
      <form className="card w-full max-w-sm flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); try { onAdd(qty, unit); } catch (x) { setErr((x as Error).message); } }}>
        <b>{v ? `${p.name} — ${v.label}` : p.name}</b>
        {units.length > 0 && <div className="flex gap-2 flex-wrap">{[{ unit: "", label: unitLabel(p.unit) }, ...units.map((x) => ({ unit: x.unit, label: unitLabel(x.unit) }))].map((x) => <button type="button" key={x.unit} className="chip" aria-current={unit === x.unit} onClick={() => setUnit(x.unit)}>{x.label}</button>)}</div>}
        <input className="input" inputMode="decimal" autoFocus placeholder={`Quantité en ${unitLabel(unit ? unit : p.unit).toLowerCase()}`} value={qty} onChange={(e) => { setQty(e.target.value); setErr(""); }} />
        {ok && <p className="text-sm text-muted">{unit ? `= ${formatQty(base)} ${unitLabel(p.unit).toLowerCase()} · ` : ""}{formatFcfa(Math.round((v ? v.price : p.price) * base * 1e6) / 1e6)}</p>}
        {err && <p className="text-bad text-sm" role="alert">{err}</p>}
        <div className="flex gap-2"><button type="button" className="btn-ghost flex-1" onClick={onClose}>Annuler</button><button className="btn flex-1" disabled={!ok}>Ajouter</button></div>
      </form>
    </div>
  );
}

/** Choix de la variante d'un article décliné : prix et stock de chacune, les ruptures restent visibles mais non vendables. */
function VariantDialog({ p, variants, levels, onClose, onPick }: { p: Product & { $id: string }; variants: VariantRow[]; levels?: Map<string, number>; onClose: () => void; onPick: (v: VariantRow) => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-[var(--overlay)] flex items-end justify-center p-4" role="dialog" aria-modal="true" aria-label="Variante">
      <div className="card w-full max-w-sm flex flex-col gap-2 max-h-[80vh] overflow-y-auto">
        <b>{p.name}</b><p className="text-sm text-muted">Choisissez la variante :</p>
        {variants.length === 0 && <p className="text-sm text-muted">Aucune variante active.</p>}
        {variants.map((v) => { const n = variantQty(levels, v, scaleOf(p)); return (
          <button key={v.$id} className="btn-ghost flex justify-between items-center text-left !py-3 disabled:opacity-40" disabled={n <= 0} onClick={() => onPick(v)}>
            <span><span className="block font-medium">{v.label}</span><span className="text-xs text-muted">{n > 0 ? `${formatQty(n)} en stock` : "Rupture"}</span></span><span className="text-accent-text font-bold">{formatFcfa(v.price)}</span>
          </button>); })}
        <button className="btn-ghost" onClick={onClose}>Annuler</button>
      </div>
    </div>
  );
}

/** Recherche d'un client existant (nom ou téléphone) ; « Client comptoir » par défaut. */
function CustomerPick({ customers, value, onChange, q, setQ, loading }: { customers: (Customer & { $id: string })[]; value: string; onChange: (id: string) => void; q: string; setQ: (v: string) => void; loading: boolean }) {
  const cur = customers.find((c) => c.$id === value); const hits = q.trim() ? customers.filter((c) => `${c.name} ${c.phone ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 5) : [];
  return (
    <div className="flex flex-col gap-1">
      {cur ? <div className="card !py-2 flex items-center justify-between text-sm"><span>Client : <b>{cur.name}</b>{cur.phone ? <span className="text-muted"> · {cur.phone}</span> : null}{(cur.creditBalance ?? 0) > 0 ? <span className="text-warn block text-xs">Dette actuelle {formatFcfa(cur.creditBalance ?? 0)}</span> : null}</span><button className="btn-ghost !py-1 !px-2 text-xs" onClick={() => { onChange(""); setQ(""); }}>Retirer</button></div>
        : <input id="pos-client" className="input" aria-label="Rechercher un client" placeholder={loading ? "Chargement des clients…" : "Client comptoir — rechercher un client (nom, téléphone)"} value={q} onChange={(e) => setQ(e.target.value)} />}
      {!cur && hits.map((c) => <button key={c.$id} className="btn-ghost !py-2 text-left text-sm flex justify-between" onClick={() => { onChange(c.$id); setQ(""); }}><span>{c.name}</span><span className="text-muted text-xs">{c.phone ?? ""}</span></button>)}
      {!cur && q.trim() && !hits.length && <p className="text-xs text-muted">Aucun client trouvé.</p>}
    </div>
  );
}
