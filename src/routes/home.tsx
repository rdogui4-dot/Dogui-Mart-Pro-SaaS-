import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { LogOut, Crown, PackagePlus, Truck, Wallet, UserPlus } from "lucide-react";
import { formatQty } from "@/domain/quantity";
import { HelpButton } from "@/components/Shell";
import { formatFcfa } from "@/domain/money";
import { isLow } from "@/domain/stock";
import { isVirtualBundle } from "@/domain/bundles";
import { Query } from "@/lib/appwrite";
import { api } from "@/lib/api";
import { list, qtyOf, variantQty } from "@/lib/data";
import { can, useSession } from "@/lib/session";
import { stateLabel } from "@/domain/reminders";
import { useSubscription } from "./subscription-core";
import { getTheme, setTheme, type Theme } from "@/lib/theme";
import { SPACES, itemsOf, planVisible } from "@/lib/nav";
import { ItemLink } from "@/components/ItemLink";
import { startProgress, startSteps } from "@/domain/onboarding";
import { getShop } from "@/lib/data";
import { planAllows } from "@/domain/features";
import { Check, ChevronDown, Circle } from "lucide-react";
import { useState } from "react";
import { RejectedSales } from "@/components/RejectedSales";
import { MasterBriefing, MasterReminder } from "./master";
import { useProductsAll, useStockLevels, useVariantsAll } from "@/lib/queries";

type Sale = { total: number; status: string; soldAt: string };
type Prices = { allowed: boolean; below?: number; review?: number; due?: number; watch?: number };
const greeting = () => { const h = new Date().getHours(); return h < 6 ? "Bonne nuit" : h < 18 ? "Bonjour" : "Bonsoir"; };
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); };


export function HomePage() {
  const { session } = useSession(); const s = session!;
  const sub = useSubscription();
  const sales = useQuery({ queryKey: ["home-sales", s.shopId], enabled: can(s, "pos"), queryFn: () => list<Sale>("sales", s, [Query.greaterThanEqual("soldAt", startOfToday())], 500) });
  const canStock = can(s, "stock"); const prodQ = useProductsAll(canStock); const varQ = useVariantsAll(canStock); const lvlQ = useStockLevels();
  const stock = { data: canStock && prodQ.data && varQ.data && lvlQ.data ? { products: prodQ.data, variants: varQ.data, levels: lvlQ.data } : undefined };
  const paid = (sales.data ?? []).filter((x) => x.status === "paid");
  const total = paid.reduce((a, x) => a + x.total, 0);
  const prods = (stock.data?.products ?? []).filter((p) => !p.archived);
  // À traiter : mêmes règles d'alerte qu'auparavant (stock ≤ seuil), les ruptures d'abord.
  const low = [
    ...prods.filter((p) => !p.hasVariants && !isVirtualBundle(p)).map((p) => ({ id: p.$id, name: p.name, qty: qtyOf(stock.data?.levels, p), min: p.minStock ?? 0 })),
    ...(stock.data?.variants ?? []).filter((v) => !v.archived).flatMap((v) => { const p = prods.find((x) => x.$id === v.productId); return p?.hasVariants ? [{ id: v.$id, name: `${p.name} — ${v.label}`, qty: variantQty(stock.data?.levels, v, p.qtyScale ?? 0), min: v.minStock ?? 0 }] : []; }),
  ].filter((x) => isLow(x.qty, x.min)).sort((a, b) => a.qty - b.qty);
  const ent = sub.data?.entitlement; const plan = ent?.plan.id;
  // Alertes de prix : rien tant qu'elles ne sont pas lues (jamais de « 0 » supposé), rien sans droit sur les prix.
  const prices = useQuery({ queryKey: ["price-summary", s.shopId], enabled: canStock && s.role !== "viewer" && !!plan && planAllows(plan, "articles"), queryFn: () => api<Prices>(s, "price.summary"), retry: 0, staleTime: 60_000 });
  const pr = prices.data?.allowed ? prices.data : undefined;
  const priceLines = [
    { n: pr?.below ?? 0, text: "vendu(s) sous le coût", tag: "Perte", cls: "bg-bad-bg text-bad" },
    { n: pr?.review ?? 0, text: "prix à revoir", tag: "Prix", cls: "bg-warn-bg text-warn" },
    { n: pr?.due ?? 0, text: "prix programmé(s) à confirmer", tag: "Prix", cls: "bg-warn-bg text-warn" },
    { n: pr?.watch ?? 0, text: "promotion(s) ou tarif(s) à vérifier", tag: "Prix", cls: "bg-warn-bg text-warn" },
  ].filter((x) => x.n > 0);
  const todo = low.length + priceLines.reduce((a, x) => a + x.n, 0);
  const shopName = s.shops.find((x) => x.id === s.shopId)?.name;
  const quick = [
    { to: planVisible("/articles", plan) ? "/articles" : "/stock", label: "Ajouter un article", icon: PackagePlus, ok: can(s, "stock") },
    { to: "/achats", label: "Commander", icon: Truck, ok: can(s, "purchases") },
    { to: "/depenses", label: "Dépense", icon: Wallet, ok: can(s, "pos") && planVisible("/depenses", plan) },
    { to: "/clients", label: "Client", icon: UserPlus, ok: can(s, "customers") },
  ].filter((q) => q.ok && s.role !== "viewer");
  return (
    <div className="flex flex-col gap-4">
      <RejectedSales />
      <MasterReminder />
      <MasterBriefing />
      <header>
        <h1 className="text-2xl font-bold">{greeting()}, {s.name}</h1>
        {shopName && <p className="text-sm text-muted">{shopName}</p>}
      </header>
      <div className="grid gap-4 lg:grid-cols-[1.6fr_1fr] items-start">
        <div className="flex flex-col gap-4 min-w-0">
          {can(s, "pos") && (
            <section aria-label="Ventes du jour" className="dmp-tag bg-nav text-nav-text p-5 flex flex-col gap-1">
              <span>Ventes du jour</span>
              {/* Jamais de « 0 » tant que les ventes ne sont pas lues : valeur inconnue = « — ». */}
              <b className="text-4xl font-bold leading-tight">{sales.data ? formatFcfa(total) : "—"}</b>
              <span className="text-sm text-nav-muted">{sales.data ? `${paid.length} ticket${paid.length > 1 ? "s" : ""}${paid.length ? ` · panier moyen ${formatFcfa(total / paid.length)}` : ""}` : sales.isError ? "Ventes indisponibles pour le moment" : "Chargement…"}</span>
              {s.role !== "viewer" && <Link to="/pos" className="dmp-tag self-start mt-3 min-h-12 px-5 inline-flex items-center font-bold bg-gold text-gold-ink hover:bg-[var(--gold-hover)]">Nouvelle vente</Link>}
            </section>
          )}
          {quick.length > 0 && <nav aria-label="Actions rapides" className="grid grid-cols-4 gap-2">
            {quick.map((q) => <Link key={q.to} to={q.to} className="tile !p-2 items-center text-center justify-start text-xs font-bold"><q.icon size={22} />{q.label}</Link>)}
          </nav>}
        </div>
        <div className="flex flex-col gap-4 min-w-0">
          {can(s, "stock") && todo > 0 && (
            <section aria-label="À traiter" className="card flex flex-col">
              <h2 className="flex items-center justify-between font-bold">À traiter<span className="text-sm rounded-full bg-warn-bg text-warn px-2.5">{todo}</span></h2>
              <ul>{priceLines.map((x) => <li key={x.text} className="border-t border-line first:border-t-0"><Link to="/tarifs" className="flex items-center gap-3 py-2.5 min-h-11">
                <b className="flex-1 min-w-0">{x.n} {x.text}</b><span className={`text-xs font-bold rounded-full px-2.5 py-1 whitespace-nowrap ${x.cls}`}>{x.tag}</span></Link></li>)}{low.slice(0, 4).map((x) => <li key={x.id} className="border-t border-line first:border-t-0"><Link to="/stock" className="flex items-center gap-3 py-2.5">
                <span className="flex-1 min-w-0"><b className="block truncate">{x.name}</b><span className="text-xs text-muted">Reste {formatQty(x.qty)}, seuil {formatQty(x.min)}</span></span>
                <span className={`text-xs font-bold rounded-full px-2.5 py-1 whitespace-nowrap ${x.qty <= 0 ? "bg-bad-bg text-bad" : "bg-warn-bg text-warn"}`}>{x.qty <= 0 ? "Rupture" : "Stock bas"}</span></Link></li>)}</ul>
              {low.length > 4 && <Link to="/stock" className="text-sm text-accent-text underline self-start">Voir les {low.length} articles à réapprovisionner</Link>}
            </section>
          )}
          <StartGuide />
          {ent?.lifetime && s.role === "owner" && <div className="card flex items-center gap-3"><Crown className="text-accent-text" /><div className="text-sm"><b>Accès à vie</b><br /><span className="text-muted">Toutes les fonctions et les prochaines mises à jour sont incluses.</span></div></div>}
          {ent && !ent.lifetime && s.role === "owner" && (
            <Link to="/reglages" className="card flex items-center justify-between text-sm"><span><b>Abonnement {ent.plan.name}</b><br /><span className="text-muted">{stateLabel[ent.state]}</span></span><span className="text-accent-text">Gérer ›</span></Link>
          )}
        </div>
      </div>
    </div>
  );
}

/** « Plus » : tous les modules accessibles, le compte et la déconnexion. */
export function PlusPage() {
  const { session, logout } = useSession(); const s = session!; const [open, setOpen] = useState<string[]>(["vendre"]);
  const plan = useSubscription().data?.entitlement.plan.id;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3"><h1 className="text-2xl font-bold">Menu</h1><span className="md:hidden"><HelpButton /></span></div>
      <RejectedSales />
      <div className="card text-sm"><b>{s.name}</b><br /><span className="text-muted">{s.role === "owner" ? "Gérant principal (propriétaire)" : s.role}</span></div>
      {SPACES.map((sp) => { const its = itemsOf(sp, s, plan); if (!its.length) return null; const isOpen = open.includes(sp.id); const I = sp.icon; return (
        <section key={sp.id} aria-label={sp.label} className="card !p-0 overflow-hidden">
          <h2><button type="button" className="w-full flex items-center gap-3 px-4 py-3 min-h-12 text-left" aria-expanded={isOpen} aria-controls={`plus-${sp.id}`} onClick={() => setOpen(isOpen ? open.filter((x) => x !== sp.id) : [...open, sp.id])}>
            <I size={20} className="text-accent-text shrink-0" /><span className="flex-1"><b>{sp.label}</b><span className="block text-xs text-muted font-normal">{sp.hint}</span></span><ChevronDown size={18} className={`text-muted transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} /></button></h2>
          {isOpen && <div id={`plus-${sp.id}`} className="flex flex-col border-t border-line">{its.map((it) => <ItemLink key={it.to} item={it} className="d3-unfold-y flex items-center gap-3 w-full px-4 py-3 border-b border-line last:border-b-0 hover:bg-subtle" ><span><b>{it.label}</b><br /><span className="text-xs text-muted">{it.hint}</span></span></ItemLink>)}</div>}
        </section>); })}
      <ThemeSwitch />
      <button className="btn-ghost flex items-center justify-center gap-2" onClick={() => void logout()}><LogOut size={18} />Se déconnecter</button>
    </div>
  );
}

function ThemeSwitch() {
  const [t, set] = useState<Theme>(getTheme());
  const pick = (x: Theme) => { setTheme(x); set(x); };
  return (
    <div className="card flex items-center justify-between gap-3" role="group" aria-label="Thème d'affichage">
      <span className="text-sm font-medium">Affichage</span>
      <div className="flex gap-2">
        <button className="chip" aria-current={t === "light"} onClick={() => pick("light")}>Clair</button>
        <button className="chip" aria-current={t === "dark"} onClick={() => pick("dark")}>Sombre</button>
      </div>
    </div>
  );
}

const guideKey = (t: string) => `dmp.guide.hidden.${t}`;
const guideHidden = (t: string) => { try { return localStorage.getItem(guideKey(t)) === "1"; } catch { return false; } };

/** Guide de démarrage du propriétaire : l'état de chaque étape est déduit des données réelles ; masquable (par appareil) ; disparaît quand tout est fait. */
function StartGuide() {
  const { session } = useSession(); const s = session!; const sub = useSubscription();
  const owner = s.role === "owner" && !!s.shopId;
  const [hidden, setHidden] = useState(guideHidden(s.tenantId));
  const [all, setAll] = useState(false);
  const one = (table: string, extra: string[] = []) => list<{ role?: string }>(table, s, extra, 5);
  const q = useQuery({
    queryKey: ["start-guide", s.shopId], enabled: owner && !hidden, staleTime: 10_000,
    queryFn: async () => {
      const [shop, products, sessions, sales, staff] = await Promise.all([getShop(s), one("products"), one("cash_sessions").catch(() => []), one("sales"), one("staff").catch(() => [])]);
      return { shopDetails: !!(shop?.address || shop?.phone), articles: products.length, cashSessions: sessions.length, sales: sales.length, collaborators: staff.filter((x) => x.role !== "owner").length };
    },
  });
  // Stabilité de la mise en page (CLS) : pendant le chargement, la place de la carte est réservée, sauf si l'on sait déjà sur cet appareil que le guide est terminé.
  const doneKey = `dmp.guide.done.${s.tenantId}`; let knownDone = false; try { knownDone = localStorage.getItem(doneKey) === "1"; } catch { /* stockage indisponible */ }
  if (!owner || hidden) return null;
  if (!q.data) return knownDone ? null : <section className="card h-44 bg-subtle animate-pulse" aria-busy="true" aria-label="Guide de démarrage (chargement)" />;
  const steps = startSteps({ ...q.data, cashSessionAvailable: planAllows(sub.data?.entitlement.plan.id, "smartPos") });
  const p = startProgress(steps);
  try { if (p.complete) localStorage.setItem(doneKey, "1"); else localStorage.removeItem(doneKey); } catch { /* préférence non mémorisée */ }
  if (p.complete) return null;
  const next = steps.find((st) => !st.done)!;
  return (
    <section className="card flex flex-col gap-3" aria-label="Guide de démarrage">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="font-bold">Bien démarrer</h2><p className="text-sm text-muted">{p.done} étape{p.done > 1 ? "s" : ""} sur {p.total} terminée{p.done > 1 ? "s" : ""}</p></div>
        <button className="text-sm text-muted underline" onClick={() => { try { localStorage.setItem(guideKey(s.tenantId), "1"); } catch { /* préférence non mémorisée */ } setHidden(true); }}>Masquer</button>
      </div>
      <div className="h-1.5 rounded bg-subtle" role="progressbar" aria-valuemin={0} aria-valuemax={p.total} aria-valuenow={p.done} aria-label="Progression du démarrage"><div className="h-1.5 rounded bg-accent" style={{ width: `${(p.done / p.total) * 100}%` }} /></div>
      <ul className="flex flex-col">{(all ? steps : [next]).map((st) => (
        <li key={st.id}><Link to={st.to} className="flex items-center gap-3 py-2.5 border-t border-line first:border-t-0">
          {st.done ? <Check size={18} className="text-ok shrink-0" aria-label="Terminé" /> : <Circle size={18} className="text-muted shrink-0" aria-label="À faire" />}
          <span className={st.done ? "text-muted" : ""}><b className={st.done ? "font-medium line-through" : ""}>{st.label}</b><br /><span className="text-xs text-muted">{st.hint}</span></span>
        </Link></li>))}
      </ul>
      <button type="button" className="text-sm text-accent-text underline self-start" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Voir seulement la prochaine étape" : `Voir les ${p.total} étapes`}</button>
    </section>
  );
}
