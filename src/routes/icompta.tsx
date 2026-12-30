import { TabMenu } from "@/components/TabMenu";
import { useState, type ReactNode } from "react";
import { DataGrid, StatusPill } from "@/components/DataGrid";
import { useMinWidth } from "@/lib/media";
import { Disclaimer } from "@/components/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { can, useSession } from "@/lib/session";
import { CustomerInvoices, Reports as ActivityReports } from "./compta";
import { Sheet } from "@/components/ui";
import { formatFcfa } from "@/domain/money";
import { BarChart3, BookOpen, Calculator, CheckCircle2, Coins, FileText, LayoutGrid, Library, Lock, Plus, Scale, TrendingUp, Wallet } from "lucide-react";
import { InsightCard, KpiRow, KpiTile, ModuleHeader, Panel, PillTabs, type Insight, type PillTab } from "@/components/kit";
import { LineChart } from "@/components/charts";
import { JOURNALS, STATUS_LABEL } from "@/domain/icompta";
import { exportReport, type ExportFormat } from "@/lib/report-export";
import type { ReportData } from "@/domain/exports";

import { PRO_TABS, ProPanel, EntryProBlock, type ProTab } from "./icompta-pro";
import { Err, Field, Kpi, Note, day, fmtDay, money, rid, useAct, useQ } from "./icompta-kit";

type Line = { account: string; debit: number; credit: number; label?: string };
type Ent = { id: string; number: string; seq: number | null; journal: string; date: string; label: string; lines: Line[]; total: number; status: "draft" | "pending" | "validated" | "rejected"; statusLabel: string; kind: string; kindLabel: string; originRef: string; pieces: { ref: string; file?: string; sha256?: string; size?: number }[]; approvals?: { by: string; name: string; at: string; role: string }[]; required?: number; requireOwner?: boolean; pro?: boolean; by: string; validator: string; rejecter: string; rejectReason: string; reversalOf: string; reversedBy: string; correctionOf: string; selfValidated: boolean; hash: string; prevHash: string; note: string };
type Tab = "ov" | "fact" | "act" | "syn" | "ent" | "prop" | "books" | "third" | "per" | "plan" | "rep" | ProTab;
const ST_TONE: Record<string, string> = { draft: "text-muted", pending: "text-warn", validated: "text-ok", rejected: "text-bad" };
type MonthC = { month: string; products: number; charges: number; net: number; netMarginPct: number | null; entries: number; accounts: number };
type Monthly = { months: MonthC[]; current: MonthC; previous: MonthC; note: string };
type Ov = { counts: Record<string, number>; proposals: { ready: number; blocked: number }; setup: { accounts: number; unconfirmed: number; unmappedCategories: number; deferredPayable: boolean; methodsMapped: boolean }; integrity: { ok: boolean; validated: number } };

export function IComptaPage() {
  const { session } = useSession(); const s = session!; const mgr = s.role === "owner" || s.role === "manager"; const acc = can(s, "accounting");
  const ov = useQ<{ pro: boolean }>("icp.overview", {}, acc); const pro = ov.data?.pro === true;
  const mainDef: [Tab, string, "invoices" | "reports" | "accounting", typeof Wallet, boolean][] = [["ov", "Vue d'ensemble", "accounting", LayoutGrid, false], ["ent", "Écritures", "accounting", FileText, false], ["plan", "Plan comptable", "accounting", BookOpen, false], ["books", "Journaux", "accounting", Library, false], ["etat", "États financiers", "accounting", BarChart3, true], ["per", "Clôture", "accounting", Lock, false]];
  const extraDef: [Tab, string, "invoices" | "reports" | "accounting", boolean][] = [["fact", "Facturation", "invoices", false], ["syn", "Synthèse", "accounting", false], ["prop", "Propositions", "accounting", false], ["third", "Tiers", "accounting", false], ["let", "Lettrage", "accounting", true], ["imm", "Immobilisations", "accounting", true], ["ana", "Analytique", "accounting", true], ["clo", "Clôture guidée", "accounting", true], ["pro", "Réglages Pro", "accounting", true], ["rep", "Exports comptables", "accounting", false], ["act", "Rapports d'activité", "reports", false]];
  const main: PillTab<Tab>[] = mainDef.filter(([, , m]) => can(s, m)).map(([k, l, , i, isPro]) => ({ key: k, label: l, icon: i, locked: isPro && !pro }));
  const extra = extraDef.filter(([, , m]) => can(s, m)); const allKeys = [...main.map((t) => t.key), ...extra.map(([k]) => k)];
  const [pick, setTab] = useState<Tab>(allKeys[0] ?? "fact"); const tab = allKeys.includes(pick) ? pick : allKeys[0] ?? "fact"; const [nw, setNw] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <ModuleHeader icon={Calculator} title="ICompta — Comptabilité Intelligente" subtitle="Gérez votre comptabilité simplement, conformément au SYSCOHADA." actions={acc ? <button className="btn-gold !py-2.5 inline-flex items-center gap-2" onClick={() => setNw(true)}><Plus size={18} />Nouvelle écriture</button> : undefined} />
      {acc && <IcKpis />}
      <TabMenu>
      <PillTabs idBase="ic" label="Sections ICompta" value={main.some((t) => t.key === tab) ? tab : ("" as Tab)} onChange={setTab} items={main} />
      {!!extra.length && <div role="tablist" aria-label="Autres sections ICompta" className="scroll-x !gap-1.5 -mt-2 md:flex-wrap md:overflow-x-visible">{extra.map(([k, l, , isPro]) => <button key={k} role="tab" type="button" aria-selected={tab === k} className="chip !min-h-8 !py-1 !px-3 text-sm inline-flex items-center gap-1" onClick={() => setTab(k)}>{l}{isPro && !pro && <Lock size={12} aria-label="Réservé à une offre supérieure" />}</button>)}</div>}
      </TabMenu>
      <Disclaimer>Facturation, comptabilité et rapports au même endroit. Les écritures validées sont immuables et chaînées : toute modification ou suppression est détectée. Paramétrage et règles à faire confirmer par un expert-comptable.</Disclaimer>
      {tab === "ov" && <IcOverview onTab={setTab} onNew={() => setNw(true)} />}
      {tab === "fact" && <CustomerInvoices />}{tab === "act" && <ActivityReports />}{tab === "syn" && <Synthese onTab={setTab} />}{tab === "ent" && <Entries mgr={mgr} />}{tab === "prop" && <Proposals />}{tab === "books" && <Books />}{tab === "third" && <Third />}{tab === "per" && <Periods mgr={mgr} owner={s.role === "owner"} />}{tab === "plan" && <Plan mgr={mgr} owner={s.role === "owner"} />}{tab === "rep" && <Reports />}{PRO_TABS.some(([k]) => k === tab) && <ProPanel tab={tab as ProTab} pro={pro} mgr={mgr} owner={s.role === "owner"} onTab={(t) => setTab(t as Tab)} />}
      {nw && <Sheet title="Nouvelle écriture" onClose={() => setNw(false)} back size="lg"><EntryForm onDone={() => setNw(false)} /></Sheet>}
    </div>
  );
}

const lbl = (m: string) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString("fr-FR", { month: "short" });
/** Indicateurs du kit : écritures validées (et journal système) du mois, classes 6 et 7. */
function IcKpis() {
  const q = useQ<Monthly>("ic.monthly"); const c = q.data?.current, v = q.data?.previous;
  const dl = (cur?: number, prev?: number, goodUp = true) => { if (cur === undefined || !prev) return {}; const x = Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10; return { delta: { text: `${x > 0 ? "+" : ""}${x.toLocaleString("fr-FR")} % vs mois précédent`, dir: x >= 0 ? "up" as const : "down" as const, good: goodUp ? x >= 0 : x <= 0 } }; };
  return <KpiRow cols={5}>
    <KpiTile icon={Coins} tint="blue" label="Produits (mois)" loading={q.isLoading} value={c ? formatFcfa(c.products) : "—"} sub={c && !v?.products ? "comptes de classe 7" : undefined} {...dl(c?.products, v?.products)} />
    <KpiTile icon={Wallet} tint="amber" label="Charges (mois)" loading={q.isLoading} value={c ? formatFcfa(c.charges) : "—"} sub={c && !v?.charges ? "comptes de classe 6" : undefined} {...dl(c?.charges, v?.charges, false)} />
    <KpiTile icon={TrendingUp} tint="green" label="Résultat net" loading={q.isLoading} value={c ? formatFcfa(c.net) : "—"} sub={c && !v?.net ? "produits − charges" : undefined} {...dl(c?.net, v?.net)} />
    <KpiTile icon={FileText} tint="violet" label="Écritures" loading={q.isLoading} value={c?.entries ?? "—"} sub="pièces du mois" />
    <KpiTile icon={CheckCircle2} tint="cyan" label="Comptes actifs" loading={q.isLoading} value={c?.accounts ?? "—"} sub="mouvementés ce mois" />
  </KpiRow>;
}
function IcOverview({ onTab, onNew }: { onTab: (t: Tab) => void; onNew: () => void }) {
  const q = useQ<Monthly>("ic.monthly"); const o = useQ<Ov>("ic.overview"); const M = q.data; const c = M?.current; const O = o.data;
  if (q.error || o.error) return <Err e={q.error ?? o.error} />;
  const items: Insight[] = [];
  if (O) { items.push(O.integrity.ok ? { id: "i", tone: "ok", text: O.integrity.validated ? `Chaîne des écritures intacte (${O.integrity.validated} écriture(s) validée(s) vérifiée(s)).` : "Chaîne des écritures intacte : elle démarrera à la première écriture validée." } : { id: "i", tone: "warn", text: "Anomalie d'intégrité détectée dans la chaîne des écritures : vérifiez l'onglet Clôture." });
    if (O.counts.pending) items.push({ id: "p", tone: "warn", text: `${O.counts.pending} écriture(s) en attente de validation.` });
    if (O.proposals.ready) items.push({ id: "r", tone: "info", text: `${O.proposals.ready} proposition(s) d'écriture prête(s) depuis les ventes, achats et dépenses.` });
    if (O.setup.unconfirmed || O.setup.unmappedCategories || !O.setup.methodsMapped) items.push({ id: "s", tone: "warn", text: `Paramétrage à compléter${O.setup.unconfirmed ? ` : ${O.setup.unconfirmed} compte(s) à confirmer` : ""}${O.setup.unmappedCategories ? ` · ${O.setup.unmappedCategories} catégorie(s) de dépense sans compte` : ""}${!O.setup.methodsMapped ? " · moyens de paiement non rattachés" : ""}.` }); }
  if (M && M.current.netMarginPct !== null && M.previous.netMarginPct !== null) { const d = Math.round((M.current.netMarginPct - M.previous.netMarginPct) * 10) / 10; items.push({ id: "m", tone: d >= 0 ? "ok" : "warn", text: `Marge nette ${d >= 0 ? "en hausse" : "en baisse"} de ${Math.abs(d).toLocaleString("fr-FR")} point(s) par rapport au mois précédent.` }); }
  const row = (l: string, v: ReactNode, tone = "") => <div className={`flex justify-between gap-2 rounded-lg px-2 py-1.5 text-sm ${tone}`}><span>{l}</span><b className="tabular-nums">{v}</b></div>;
  const quick: [string, typeof Plus, () => void][] = [["Nouvelle écriture", Plus, onNew], ["Plan comptable", BookOpen, () => onTab("plan")], ["Journaux", FileText, () => onTab("books")], ["Grand livre", Library, () => onTab("books")], ["Balance", Scale, () => onTab("books")], ["États financiers", BarChart3, () => onTab("etat")]];
  return <div className="flex flex-col gap-4">
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <Panel title="Évolution du résultat net" action={<span className="text-xs text-muted">6 derniers mois</span>}>{M?.months.some((m) => m.products || m.charges) ? <LineChart label="Résultat net par mois" w={380} data={M.months.map((m) => ({ key: m.month, label: lbl(m.month), value: m.net, sub: `produits ${formatFcfa(m.products)} · charges ${formatFcfa(m.charges)}` }))} /> : <p className="text-sm text-muted">{q.isLoading ? "Chargement…" : "Aucune écriture validée sur 6 mois."}</p>}</Panel>
      <Panel title="Situation comptable (ce mois)">{c ? <div className="flex flex-col gap-1">{row("Chiffre d'affaires (produits)", formatFcfa(c.products), "bg-subtle")}{row("Charges d'exploitation", formatFcfa(c.charges), "bg-bad-bg/40")}{row("Résultat net", formatFcfa(c.net), "bg-ok-bg/40")}{row("Marge nette", c.netMarginPct === null ? "—" : `${c.netMarginPct.toLocaleString("fr-FR")} %`, "bg-subtle")}</div> : <p className="text-sm text-muted">Chargement…</p>}</Panel>
    </div>
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <Panel title="Accès rapide"><div className="grid grid-cols-3 md:grid-cols-6 gap-2">{quick.map(([l, I, go]) => <button key={l} className="rounded-2xl border border-[var(--line)] p-3 flex flex-col items-center gap-1 text-center text-sm hover:bg-subtle" onClick={go}><I size={22} className="text-accent-text" aria-hidden="true" />{l}</button>)}</div></Panel>
      <InsightCard module="ICompta" loading={o.isLoading || q.isLoading} items={items} source="écritures, propositions, paramétrage et contrôle d'intégrité de la boutique" emptyText="Rien à signaler." />
    </div>
    {M && <Note>{M.note}</Note>}
  </div>;
}

function Synthese({ onTab }: { onTab: (t: Tab) => void }) {
  const q = useQ<{ counts: Record<string, number>; proposals: { ready: number; blocked: number }; setup: { accounts: number; unconfirmed: number; unmappedCategories: number; deferredPayable: boolean; methodsMapped: boolean }; integrity: { ok: boolean; head: string; validated: number }; alerts: { level: string; text: string }[]; note: string }>("ic.overview"); const v = useQ<{ ok: boolean; head: string; validatedCount: number; issues: { level: string; text: string }[]; alerts: { level: string; text: string }[]; note: string }>("ic.verify");
  if (q.error) return <Err e={q.error} />; if (!q.data) return <div className="card h-24 animate-pulse bg-subtle" aria-busy="true" />; const d = q.data;
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2"><Kpi label="Écritures validées" value={d.counts.validated ?? 0} tone="text-ok" /><Kpi label="À valider" value={d.counts.pending ?? 0} tone={d.counts.pending ? "text-warn" : ""} /><Kpi label="Brouillons" value={d.counts.draft ?? 0} /><Kpi label="Propositions prêtes" value={d.proposals.ready} /></div>
      <div className={`card text-sm ${d.integrity.ok ? "text-ok" : "text-bad"}`} role="status">{d.integrity.ok ? `Intégrité vérifiée : ${d.integrity.validated} écriture(s) validée(s), aucune anomalie.` : "ANOMALIE D'INTÉGRITÉ DÉTECTÉE : voir ci-dessous."}</div>
      {[...(v.data?.issues ?? []), ...(v.data?.alerts ?? []), ...d.alerts.filter((a) => !(v.data?.issues ?? []).some((i) => i.text === a.text))].map((a, i) => <p key={i} className={`card text-sm ${a.level === "critical" ? "text-bad" : "text-warn"}`}>{a.text}</p>)}
      <div className="card text-sm flex flex-col gap-1"><b>Paramétrage</b><p>{d.setup.accounts === 0 ? <span className="text-warn">Plan de comptes vide : importez celui de votre expert-comptable.</span> : <>{d.setup.accounts} compte(s) au plan, dont <span className={d.setup.unconfirmed ? "text-warn" : ""}>{d.setup.unconfirmed} non confirmé(s) par un professionnel</span>.</>}</p>{!d.setup.methodsMapped && <p className="text-warn">Comptes des espèces et de la banque non paramétrés.</p>}<p>{d.setup.unmappedCategories} catégorie(s) de dépenses sans compte de charge.{!d.setup.deferredPayable && " Compte des dettes à payer non défini."}</p><button className="btn-ghost self-start" onClick={() => onTab("plan")}>Compléter le paramétrage</button></div>
      {d.integrity.head && d.integrity.head !== "GENESIS" && <Note>Empreinte de tête de la chaîne : <span className="font-mono break-all">{d.integrity.head}</span>. Notez-la : elle prouve l'état de la comptabilité à cette date.</Note>}
      <Note>{d.note}</Note>
    </div>
  );
}

function EntryForm({ onDone, correct }: { onDone: () => void; correct?: { id: string; lines: Line[]; label: string } }) {
  const [f, setF] = useState({ journal: "OD", date: day(), label: correct?.label ?? "", piece: "", note: "" }); const [lines, setLines] = useState<{ account: string; debit: string; credit: string }[]>(correct ? correct.lines.map((l) => ({ account: l.account, debit: l.debit ? String(l.debit) : "", credit: l.credit ? String(l.credit) : "" })) : [{ account: "", debit: "", credit: "" }, { account: "", debit: "", credit: "" }]); const [key] = useState(rid);
  const m = useAct(correct ? "ic.entry.correct" : "ic.entry.save", onDone); const d = lines.reduce((s, l) => s + Number(l.debit || 0), 0), c = lines.reduce((s, l) => s + Number(l.credit || 0), 0); const set = (i: number, p: object) => setLines(lines.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const body = { requestKey: key, ...(correct ? { id: correct.id, reason: f.note, date: f.date, label: f.label } : { journal: f.journal, date: f.date, label: f.label, pieces: f.piece ? [{ ref: f.piece }] : [], note: f.note }), lines: lines.map((l) => ({ account: l.account, debit: Number(l.debit || 0), credit: Number(l.credit || 0) })) };
  return (
    <div className="flex flex-col gap-3 p-3">
      {correct && <p className="text-xs text-warn">La correction contrepasse l'écriture d'origine (à valider) et crée l'écriture corrective ci-dessous (brouillon). L'originale reste intacte.</p>}
      <div className="grid grid-cols-2 gap-2">{!correct && <Field label="Journal"><select className="input" aria-label="Journal" value={f.journal} onChange={(e) => setF({ ...f, journal: e.target.value })}>{Object.entries(JOURNALS).map(([k, l]) => <option key={k} value={k}>{k} — {l}</option>)}</select></Field>}<Field label="Date"><input className="input" type="date" aria-label="Date de l'écriture" max={day()} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field></div>
      <Field label="Libellé"><input className="input" aria-label="Libellé de l'écriture" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} maxLength={200} /></Field>
      {lines.map((l, i) => <div key={i} className="grid grid-cols-3 gap-2"><input className="input" aria-label={`Compte ${i + 1}`} placeholder="Compte" inputMode="numeric" value={l.account} onChange={(e) => set(i, { account: e.target.value.replace(/\D/g, "") })} /><input className="input" aria-label={`Débit ${i + 1}`} placeholder="Débit" inputMode="numeric" value={l.debit} onChange={(e) => set(i, { debit: e.target.value.replace(/\D/g, ""), credit: "" })} /><input className="input" aria-label={`Crédit ${i + 1}`} placeholder="Crédit" inputMode="numeric" value={l.credit} onChange={(e) => set(i, { credit: e.target.value.replace(/\D/g, ""), debit: "" })} /></div>)}
      <button className="btn-ghost self-start" onClick={() => setLines([...lines, { account: "", debit: "", credit: "" }])}>Ajouter une ligne</button>
      <p className={`text-sm ${d === c && d > 0 ? "text-ok" : "text-warn"}`}>Débit {money(d)} · Crédit {money(c)} {d === c && d > 0 ? "· équilibrée" : "· à équilibrer"}</p>
      {!correct && <Field label="Pièce justificative (référence obligatoire pour soumettre)"><input className="input" aria-label="Pièce justificative" value={f.piece} onChange={(e) => setF({ ...f, piece: e.target.value })} maxLength={64} /></Field>}
      <Field label={correct ? "Motif de la correction (obligatoire)" : "Note (facultative)"}><input className="input" aria-label={correct ? "Motif de la correction" : "Note"} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} maxLength={200} /></Field>
      <Err e={m.error} /><button className="btn" disabled={m.isPending || f.label.trim().length < 3 || d !== c || d === 0 || (!!correct && f.note.trim().length < 5)} onClick={() => m.mutate(body)}>{correct ? "Créer la correction" : "Enregistrer le brouillon"}</button>
    </div>
  );
}

function EntrySheet({ id, onClose, mgr }: { id: string; onClose: () => void; mgr: boolean }) {
  const q = useQ<{ entry: Ent; trail: { at: string; action: string; by: string; detail: string }[] }>("ic.entry", { id }); const [mode, setMode] = useState<"" | "reject" | "reverse" | "correct">(""); const [why, setWhy] = useState(""); const done = () => { setMode(""); setWhy(""); };
  const submit = useAct("ic.entry.submit"); const validate = useAct("ic.entry.validate"); const reject = useAct("ic.entry.reject", done); const reverse = useAct("ic.entry.reverse", () => { done(); onClose(); }); const [rk] = useState(rid); const e = q.data?.entry;
  return (
    <Sheet title={e?.number || "Écriture"} onClose={onClose} back size="panel">
      <Err e={q.error} />{e && <div className="flex flex-col gap-3 p-3">
        <div className="card flex flex-col gap-1 text-sm"><div className="flex justify-between"><b>{e.label}</b><b className={ST_TONE[e.status]}>{STATUS_LABEL[e.status]}</b></div><p className="text-xs text-muted">{fmtDay(e.date)} · journal {e.journal} · {e.kindLabel}{e.originRef ? ` · ${e.originRef}` : ""} · saisi par {e.by || "—"}{e.validator ? ` · validé par ${e.validator}` : ""}{e.selfValidated ? " · AUTO-VALIDÉE" : ""}</p>{e.pieces.length > 0 && <p className="text-xs text-muted">Pièces : {e.pieces.map((p) => p.ref).join(", ")}</p>}{e.rejectReason && <p className="text-xs text-bad">Rejet : {e.rejectReason}</p>}{e.reversedBy && <p className="text-xs text-warn">Contrepassée</p>}</div>
        <table className="w-full text-sm"><thead className="text-muted text-xs"><tr><th className="text-left">Compte</th><th className="text-right">Débit</th><th className="text-right">Crédit</th></tr></thead><tbody>{e.lines.map((l, i) => <tr key={i} className="border-t border-line"><td>{l.account}</td><td className="text-right">{l.debit ? money(l.debit) : ""}</td><td className="text-right">{l.credit ? money(l.credit) : ""}</td></tr>)}</tbody></table>
        <EntryProBlock e={e} mgr={mgr} />
        <Err e={submit.error ?? validate.error} />
        <div className="flex gap-2 flex-wrap">{e.status === "draft" && <button className="btn" disabled={submit.isPending} onClick={() => submit.mutate({ id })}>Soumettre pour validation</button>}{e.status === "pending" && mgr && <button className="btn" disabled={validate.isPending} onClick={() => validate.mutate({ id })}>{(e.required ?? 1) > 1 ? `Approuver (${e.approvals?.length ?? 0}/${e.required})` : "Valider"}</button>}{(e.status === "pending" || e.status === "draft") && <button className="btn-ghost" onClick={() => setMode("reject")}>{e.status === "draft" ? "Abandonner" : "Rejeter"}</button>}{e.status === "validated" && !e.reversedBy && !e.reversalOf && <><button className="btn-ghost" onClick={() => setMode("reverse")}>Contrepasser</button><button className="btn-ghost" onClick={() => setMode("correct")}>Corriger…</button></>}</div>
        {mode === "reject" && <div className="card flex flex-col gap-2"><input className="input" aria-label="Motif du rejet" placeholder="Motif" value={why} onChange={(x) => setWhy(x.target.value)} /><Err e={reject.error} /><button className="btn" disabled={why.trim().length < 3 || reject.isPending} onClick={() => reject.mutate({ id, reason: why })}>Confirmer</button></div>}
        {mode === "reverse" && <div className="card flex flex-col gap-2"><p className="text-xs text-muted">Crée une écriture inverse « à valider ». L'écriture d'origine n'est jamais modifiée.</p><input className="input" aria-label="Motif de la contrepassation" placeholder="Motif (5 caractères au moins)" value={why} onChange={(x) => setWhy(x.target.value)} /><Err e={reverse.error} /><button className="btn" disabled={why.trim().length < 5 || reverse.isPending} onClick={() => reverse.mutate({ id, requestKey: rk, reason: why })}>Contrepasser</button></div>}
        {mode === "correct" && <EntryForm correct={{ id, lines: e.lines, label: e.label }} onDone={() => { done(); onClose(); }} />}
        {e.hash && <Note>Empreinte : <span className="font-mono break-all">{e.hash}</span><br />Précédente : <span className="font-mono break-all">{e.prevHash}</span></Note>}
        <b className="text-sm">Piste d'audit</b>{q.data!.trail.map((t, i) => <p key={i} className="text-xs text-muted border-t border-line pt-1">{new Date(t.at).toLocaleString("fr-FR")} · {t.by} · {t.action.replace("icompta.", "")} · {t.detail}</p>)}
      </div>}
    </Sheet>
  );
}

function Entries({ mgr }: { mgr: boolean }) {
  const wide = useMinWidth(1024); const [status, setStatus] = useState(""); const [q, setQ] = useState(""); const list = useQ<{ entries: Ent[]; count: number; counts: Record<string, number>; note: string }>("ic.entries", { status: status || undefined, q: q || undefined }); const [open, setOpen] = useState<string | null>(null); const [nw, setNw] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2 flex-wrap">{["", "draft", "pending", "validated", "rejected"].map((s) => <button key={s || "all"} className="chip" aria-current={status === s} onClick={() => setStatus(s)}>{s ? STATUS_LABEL[s as keyof typeof STATUS_LABEL] : "Toutes"}{s && list.data ? ` (${list.data.counts[s] ?? 0})` : ""}</button>)}</div>
      <input className="input" aria-label="Rechercher une écriture" placeholder="Rechercher (n°, libellé, pièce)" value={q} onChange={(e) => setQ(e.target.value)} /><Err e={list.error} />
      {wide && list.data && list.data.entries.length > 0 && <DataGrid label="Écritures" rows={list.data.entries} rowKey={(e) => e.id} onRow={(e) => setOpen(e.id)} columns={[
        { label: "N°", cell: (e) => e.number || "—" }, { label: "Date", cell: (e) => fmtDay(e.date) }, { label: "Journal", cell: (e) => e.journal }, { label: "Libellé", cell: (e) => <>{e.label}<span className="block text-xs text-muted">{e.kindLabel}</span></> },
        { label: "Montant", align: "right", cell: (e) => money(e.total) },
        { label: "Statut", cell: (e) => <StatusPill tone={e.status === "validated" ? "ok" : e.status === "pending" ? "warn" : e.status === "rejected" ? "bad" : "muted"}>{e.statusLabel}</StatusPill> },
      ]} />}
      {!wide && list.data?.entries.map((e) => <button key={e.id} className="card text-left flex justify-between gap-2 text-sm" onClick={() => setOpen(e.id)}><span>{e.number || "—"} · {e.label}<span className="block text-xs text-muted">{fmtDay(e.date)} · {e.journal} · {e.kindLabel}</span></span><span className="text-right"><b>{money(e.total)}</b><span className={`block text-xs ${ST_TONE[e.status]}`}>{e.statusLabel}</span></span></button>)}
      {list.data?.entries.length === 0 && <p className="text-sm text-muted">Aucune écriture.</p>}{list.data && <Note>{list.data.note}</Note>}
      {nw && <Sheet title="Nouvelle écriture" onClose={() => setNw(false)} back size="lg"><EntryForm onDone={() => setNw(false)} /></Sheet>}{open && <EntrySheet id={open} mgr={mgr} onClose={() => setOpen(null)} />}
    </div>
  );
}

function Proposals() {
  const q = useQ<{ proposals: { key: string; kind: string; date: string; label: string; amount: number; ready: boolean; blocked: string; journal: string; lines: Line[] }[]; ready: number; blocked: number; note: string }>("ic.proposals"); const [sel, setSel] = useState<Set<string>>(new Set()); const m = useAct("ic.proposal.create", () => setSel(new Set()));
  if (q.error) return <Err e={q.error} />; if (!q.data) return <div className="card h-24 animate-pulse bg-subtle" aria-busy="true" />;
  return (
    <div className="flex flex-col gap-3"><p className="text-sm text-soft">Événements réels sans écriture comptable (dépenses, paiements de dépenses, mouvements de caisse). Une proposition devient un <b>brouillon</b> ; rien n'est comptabilisé automatiquement.</p>
      {q.data.proposals.length === 0 && <p className="text-sm text-muted">Aucun événement en attente.</p>}
      {q.data.proposals.map((p) => <div key={p.key} className="card flex flex-col gap-1 text-sm"><div className="flex justify-between gap-2"><span>{p.label}<span className="block text-xs text-muted">{fmtDay(p.date)} · journal {p.journal}</span></span><b>{money(p.amount)}</b></div>
        {p.ready ? <label className="flex gap-2 text-xs"><input type="checkbox" aria-label={`Choisir ${p.label}`} checked={sel.has(p.key)} onChange={() => setSel((s) => { const n = new Set(s); if (n.has(p.key)) n.delete(p.key); else n.add(p.key); return n; })} />Débit {p.lines[0]?.account} / crédit {p.lines[1]?.account}</label> : <p className="text-xs text-warn">Bloquée : {p.blocked}</p>}</div>)}
      <Err e={m.error} />{m.data && m.data.skipped?.length > 0 && <p className="text-xs text-warn">{m.data.skipped.length} proposition(s) non créée(s).</p>}
      <button className="btn" disabled={m.isPending || sel.size === 0} onClick={() => m.mutate({ keys: [...sel] })}>Créer {sel.size} brouillon(s)</button><Note>{q.data.note}</Note></div>
  );
}

function Books() {
  const wide = useMinWidth(1024); const [mode, setMode] = useState<"ledger" | "balance" | "journal">("balance"); const [f, setF] = useState({ account: "571", from: `${day().slice(0, 4)}-01-01`, to: day() });
  const led = useQ<{ account: string; label: string; opening: number; rows: { date: string; ref: string; label: string; debit: number; credit: number; balance: number; source: string; number: string }[]; debit: number; credit: number; closing: number; note: string }>("ic.ledger", f, mode === "ledger" && /^\d{2,8}$/.test(f.account)); const jr = useQ<{ rows: { date: string; ref: string; account: string; accountLabel: string; label: string; debit: number; credit: number; source: string; number: string }[]; count: number; shown: number; note: string }>("ic.journal", { from: f.from, to: f.to }, mode === "journal"); const bal = useQ<{ rows: { account: string; label: string; debit: number; credit: number; solde: number; inPlan: boolean }[]; totals: { debit: number; credit: number; balanced: boolean }; outOfPlan: number; note: string }>("ic.balance", { from: f.from, to: f.to }, mode === "balance");
  return (
    <div className="flex flex-col gap-3"><div className="flex gap-2"><button className="chip" aria-current={mode === "balance"} onClick={() => setMode("balance")}>Balance</button><button className="chip" aria-current={mode === "ledger"} onClick={() => setMode("ledger")}>Grand livre d'un compte</button><button className="chip" aria-current={mode === "journal"} onClick={() => setMode("journal")}>Journal</button></div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2"><Field label="Du"><input className="input" type="date" aria-label="Livre du" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field><Field label="Au"><input className="input" type="date" aria-label="Livre au" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field></div>
      {mode === "ledger" && <Field label="Compte"><input className="input" aria-label="Compte du grand livre" inputMode="numeric" value={f.account} onChange={(e) => setF({ ...f, account: e.target.value.replace(/\D/g, "") })} /></Field>}
      <Err e={led.error ?? bal.error ?? jr.error} />{mode === "journal" && jr.data && <><p className="text-xs text-muted">{jr.data.shown} ligne(s) affichée(s) sur {jr.data.count}</p>{wide && jr.data.rows.length > 0 && <DataGrid label="Journal" rows={jr.data.rows.map((r, i) => ({ ...r, i }))} rowKey={(r) => String(r.i)} columns={[{ label: "Date", cell: (r) => fmtDay(r.date) }, { label: "Pièce", cell: (r) => r.ref }, { label: "Compte", cell: (r) => `${r.account}${r.accountLabel ? ` ${r.accountLabel}` : ""}` }, { label: "Libellé", cell: (r) => <>{r.label}<span className="block text-xs text-muted">{r.source}{r.number ? ` ${r.number}` : ""}</span></> }, { label: "Débit", align: "right", cell: (r) => (r.debit ? money(r.debit) : "") }, { label: "Crédit", align: "right", cell: (r) => (r.credit ? money(r.credit) : "") }]} />}{!wide && jr.data.rows.map((r, i) => <p key={i} className="card flex justify-between text-xs"><span>{fmtDay(r.date)} · {r.ref} · {r.account}{r.accountLabel ? ` ${r.accountLabel}` : ""}<span className="block text-muted">{r.label} · {r.source}{r.number ? ` ${r.number}` : ""}</span></span><span className="text-right">{r.debit ? `D ${money(r.debit)}` : `C ${money(r.credit)}`}</span></p>)}<Note>{jr.data.note}</Note></>}
      {mode === "balance" && bal.data && <><div className={`card text-sm ${bal.data.totals.balanced ? "text-ok" : "text-bad"}`}>Débits {money(bal.data.totals.debit)} · Crédits {money(bal.data.totals.credit)} · {bal.data.totals.balanced ? "équilibrée" : "NON ÉQUILIBRÉE"}</div>{wide && bal.data.rows.length > 0 && <DataGrid label="Balance" rows={bal.data.rows} rowKey={(r) => r.account} columns={[{ label: "Compte", cell: (r) => r.account }, { label: "Intitulé", cell: (r) => <>{r.label}{!r.inPlan && <span className="text-warn"> (hors plan)</span>}</> }, { label: "Débit", align: "right", cell: (r) => money(r.debit) }, { label: "Crédit", align: "right", cell: (r) => money(r.credit) }, { label: "Solde", align: "right", cell: (r) => <b>{money(r.solde)}</b> }]} />}{!wide && bal.data.rows.map((r) => <p key={r.account} className="card flex justify-between text-sm"><span>{r.account} · {r.label}{!r.inPlan && <span className="text-warn"> (hors plan)</span>}<span className="block text-xs text-muted">D {money(r.debit)} · C {money(r.credit)}</span></span><b>{money(r.solde)}</b></p>)}<Note>{bal.data.note}</Note></>}
      {mode === "ledger" && led.data && <><p className="text-sm">{led.data.account} · {led.data.label || "compte"} — ouverture {money(led.data.opening)} · clôture <b>{money(led.data.closing)}</b></p>{wide && led.data.rows.length > 0 && <DataGrid label="Grand livre" rows={led.data.rows.slice(-200).map((r, i) => ({ ...r, i }))} rowKey={(r) => String(r.i)} columns={[{ label: "Date", cell: (r) => fmtDay(r.date) }, { label: "Pièce", cell: (r) => r.ref }, { label: "Libellé", cell: (r) => <>{r.label}<span className="block text-xs text-muted">{r.source}{r.number ? ` ${r.number}` : ""}</span></> }, { label: "Débit", align: "right", cell: (r) => (r.debit ? money(r.debit) : "") }, { label: "Crédit", align: "right", cell: (r) => (r.credit ? money(r.credit) : "") }, { label: "Solde", align: "right", cell: (r) => money(r.balance) }]} />}{!wide && led.data.rows.slice(-200).map((r, i) => <p key={i} className="card flex justify-between text-xs"><span>{fmtDay(r.date)} · {r.ref} · {r.label}<span className="block text-muted">{r.source}{r.number ? ` ${r.number}` : ""}</span></span><span className="text-right">{r.debit ? `D ${money(r.debit)}` : `C ${money(r.credit)}`}<span className="block text-muted">{money(r.balance)}</span></span></p>)}<Note>{led.data.note}</Note></>}
    </div>
  );
}

function Third() {
  const wide = useMinWidth(1024); const [kind, setKind] = useState<"customer" | "supplier">("customer"); const q = useQ<{ account: string; parties: { id: string; name: string; invoiced: number; paid: number; remaining: number; invoices: { number: string; date: string; total: number; paid: number; due: string }[] }[]; totals: { invoiced: number; paid: number; remaining: number }; note: string }>("ic.third", { kind });
  return (
    <div className="flex flex-col gap-3"><div className="flex gap-2"><button className="chip" aria-current={kind === "customer"} onClick={() => setKind("customer")}>Clients (411)</button><button className="chip" aria-current={kind === "supplier"} onClick={() => setKind("supplier")}>Fournisseurs (401)</button></div><Err e={q.error} />
      {q.data && <><div className="card text-sm">Facturé {money(q.data.totals.invoiced)} · réglé {money(q.data.totals.paid)} · <b>reste {money(q.data.totals.remaining)}</b></div>{wide && q.data.parties.length > 0 && <DataGrid label="Tiers" rows={q.data.parties} rowKey={(p) => p.id} columns={[{ label: "Tiers", cell: (p) => p.name }, { label: "Factures", align: "right", cell: (p) => p.invoices.length }, { label: "Facturé", align: "right", cell: (p) => money(p.invoiced) }, { label: "Réglé", align: "right", cell: (p) => money(p.paid) }, { label: "Reste", align: "right", cell: (p) => <b>{money(p.remaining)}</b> }]} />}{!wide && q.data.parties.map((p) => <details key={p.id} className="card text-sm"><summary className="cursor-pointer flex justify-between"><span>{p.name}</span><b>{money(p.remaining)}</b></summary>{p.invoices.map((i) => <p key={i.number} className="text-xs text-muted border-t border-line pt-1 mt-1">{i.number} · {fmtDay(i.date)} · {money(i.total)} · réglé {money(i.paid)}{i.due ? ` · échéance ${fmtDay(i.due)}` : ""}</p>)}</details>)}<Note>{q.data.note}</Note></>}</div>
  );
}

function Periods({ mgr, owner }: { mgr: boolean; owner: boolean }) {
  const [year, setYear] = useState(new Date().getUTCFullYear()); const q = useQ<{ periods: { key: string; status: string; closedBy: string; closedAt: string; entries: number; pending: number; reopened: number }[]; note: string }>("ic.periods", { year }); const [sel, setSel] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-3"><Field label="Exercice (année civile)"><input className="input" aria-label="Exercice" type="number" value={year} onChange={(e) => setYear(Number(e.target.value))} /></Field><Err e={q.error} />
      {q.data?.periods.map((p) => <button key={p.key} className="card text-left flex justify-between text-sm" onClick={() => setSel(p.key)}><span>{p.key}<span className="block text-xs text-muted">{p.entries} écriture(s){p.pending ? ` · ${p.pending} à traiter` : ""}{p.reopened ? ` · rouverte ${p.reopened}×` : ""}</span></span><b className={p.status === "closed" ? "text-ok" : "text-warn"}>{p.status === "closed" ? "Clôturée" : "Ouverte"}</b></button>)}
      {q.data && <Note>{q.data.note}</Note>}{sel && <PeriodSheet pkey={sel} mgr={mgr} owner={owner} onClose={() => setSel(null)} />}</div>
  );
}
function PeriodSheet({ pkey, mgr, owner, onClose }: { pkey: string; mgr: boolean; owner: boolean; onClose: () => void }) {
  const q = useQ<{ controls: { id: string; label: string; ok: boolean; blocking: boolean; detail: string; items?: string[] }[]; canClose: boolean; closed: boolean }>("ic.period.controls", { key: pkey }); const close = useAct("ic.period.close", onClose); const reopen = useAct("ic.period.reopen", onClose); const [why, setWhy] = useState(""); const [ro, setRo] = useState(false);
  return (
    <Sheet title={`Période ${pkey}`} onClose={onClose} back size="panel"><div className="flex flex-col gap-3 p-3"><Err e={q.error} />
      {q.data?.controls.map((c) => <div key={c.id} className="card flex flex-col gap-1 text-sm"><p className={c.ok ? "text-ok" : c.blocking ? "text-bad" : "text-warn"}>{c.ok ? "✓" : c.blocking ? "✗" : "!"} {c.label}</p><p className="text-xs text-muted">{c.detail}</p>{c.items?.map((x, i) => <p key={i} className="text-xs text-muted">• {x}</p>)}</div>)}
      <Err e={close.error} />{q.data && !q.data.closed && mgr && <button className="btn" disabled={close.isPending || !q.data.canClose} onClick={() => close.mutate({ key: pkey })}>{q.data.canClose ? "Clôturer la période" : "Clôture bloquée : corrigez les contrôles en rouge"}</button>}
      {q.data?.closed && owner && <><button className="btn-ghost" onClick={() => setRo(true)}>Rouvrir (propriétaire)</button>{ro && <div className="card flex flex-col gap-2"><p className="text-xs text-warn">Une réouverture est tracée et signalée dans les alertes d'intégrité.</p><input className="input" aria-label="Motif de réouverture" placeholder="Motif détaillé (10 caractères au moins)" value={why} onChange={(e) => setWhy(e.target.value)} /><Err e={reopen.error} /><button className="btn" disabled={why.trim().length < 10 || reopen.isPending} onClick={() => reopen.mutate({ key: pkey, reason: why })}>Confirmer la réouverture</button></div>}</>}</div></Sheet>
  );
}

function Plan({ mgr, owner }: { mgr: boolean; owner: boolean }) {
  const a = useQ<{ accounts: { code: string; label: string; active: boolean; confirmed: boolean; confirmedBy: string }[]; used: { code: string; entries: number; debit: number; credit: number; inPlan: boolean }[]; empty: boolean; note: string }>("ic.accounts"); const c = useQ<{ config: { categories: Record<string, string>; methods: { cash?: string; transfer?: string; mobile?: string; other?: string }; deferredPayable: string; cashMoveIn: string; cashMoveOut: string }; categories: string[]; unmappedCategories: string[]; note: string }>("ic.config");
  const [nw, setNw] = useState({ code: "", label: "" }); const save = useAct("ic.account.save", () => setNw({ code: "", label: "" })); const [imp, setImp] = useState(""); const im = useAct("ic.account.import", () => setImp("")); const [adopt, setAdopt] = useState<Record<string, string>>({}); const [cfg, setCfg] = useState<Record<string, string>>({}); const cs = useAct("ic.config.save", () => setCfg({}));
  const cur = (k: string, v: string) => cfg[k] ?? v; const buildCfg = () => { const d = c.data!.config; const cats: Record<string, string> = {}; for (const n of c.data!.categories) cats[n] = cur(`cat:${n}`, d.categories[n] ?? ""); return { categories: cats, methods: { cash: cur("cash", d.methods.cash ?? ""), transfer: cur("transfer", d.methods.transfer ?? ""), mobile: cur("mobile", d.methods.mobile ?? ""), other: cur("other", d.methods.other ?? "") }, deferredPayable: cur("dp", d.deferredPayable), cashMoveIn: cur("cin", d.cashMoveIn), cashMoveOut: cur("cout", d.cashMoveOut) }; };
  const inp = (k: string, v: string, label: string) => <Field key={k} label={label}><input className="input" aria-label={label} inputMode="numeric" disabled={!mgr} value={cur(k, v)} onChange={(e) => setCfg({ ...cfg, [k]: e.target.value.replace(/\D/g, "") })} /></Field>;
  return (
    <div className="flex flex-col gap-3"><Err e={a.error} />
      {a.data && <><p className="card text-sm text-warn">{a.data.note}</p>
        <b className="text-sm">Mon plan de comptes ({a.data.accounts.length})</b>{a.data.empty && <p className="text-sm text-muted">Aucun compte. Importez le plan de votre expert-comptable ci-dessous.</p>}
        {a.data.accounts.map((x) => <div key={x.code} className={`card flex justify-between text-sm ${x.active ? "" : "opacity-50"}`}><span>{x.code} · {x.label}</span><span className={`text-xs ${x.confirmed ? "text-ok" : "text-warn"}`}>{x.confirmed ? `Confirmé (${x.confirmedBy})` : "À confirmer"}{owner && !x.confirmed && <button className="btn-ghost ml-2 !py-1" onClick={() => save.mutate({ code: x.code, confirm: true })}>Confirmer</button>}</span></div>)}
        {mgr && <div className="card flex flex-col gap-2"><b className="text-sm">Importer un plan (un compte par ligne : numéro;libellé)</b><textarea className="input min-h-24 font-mono text-xs" aria-label="Plan de comptes à importer" placeholder={"ex.\n571;Caisse\n701;Ventes de marchandises"} value={imp} onChange={(e) => setImp(e.target.value)} /><Err e={im.error} />{im.data && <p className="text-xs text-muted">{im.data.created} compte(s) importé(s){im.data.skipped.length ? `, ${im.data.skipped.length} ligne(s) ignorée(s)` : ""}.</p>}<button className="btn" disabled={im.isPending || imp.trim().length < 3} onClick={() => im.mutate({ text: imp })}>Importer</button></div>}
        {mgr && <div className="card flex flex-col gap-2"><b className="text-sm">Ajouter un compte</b><div className="grid grid-cols-3 gap-2"><input className="input" aria-label="Numéro du nouveau compte" placeholder="N°" inputMode="numeric" value={nw.code} onChange={(e) => setNw({ ...nw, code: e.target.value.replace(/\D/g, "") })} /><input className="input col-span-2" aria-label="Libellé du nouveau compte" placeholder="Libellé" value={nw.label} onChange={(e) => setNw({ ...nw, label: e.target.value })} /></div><Err e={save.error} /><button className="btn" disabled={save.isPending || nw.code.length < 2 || nw.label.trim().length < 2} onClick={() => save.mutate(nw)}>Ajouter</button></div>}
        <b className="text-sm">Codes utilisés par l'application (réels)</b><p className="text-xs text-muted">Numéros employés par les écritures automatiques (ventes, achats, paiements), avec leurs montants réels. Ce sont des choix techniques de l'application : faites-les valider par votre expert-comptable, puis reprenez-les dans votre plan avec leur vrai libellé.</p>
        {a.data.used.length === 0 && <p className="text-sm text-muted">Aucune écriture automatique pour le moment.</p>}
        {a.data.used.map((u) => <div key={u.code} className="card flex flex-col gap-1 text-sm"><div className="flex justify-between"><span>{u.code} <span className="text-xs text-muted">· {u.entries} ligne(s)</span></span><span className={`text-xs ${u.inPlan ? "text-ok" : "text-warn"}`}>{u.inPlan ? "Dans votre plan" : "Absent de votre plan"}</span></div><p className="text-xs text-muted">Débit {money(u.debit)} · Crédit {money(u.credit)}</p>{mgr && !u.inPlan && <div className="flex gap-2"><input className="input" aria-label={`Libellé du compte ${u.code}`} placeholder="Libellé selon votre expert-comptable" value={adopt[u.code] ?? ""} onChange={(e) => setAdopt({ ...adopt, [u.code]: e.target.value })} /><button className="btn-ghost" disabled={(adopt[u.code] ?? "").trim().length < 2} onClick={() => save.mutate({ code: u.code, label: adopt[u.code] })}>Reprendre</button></div>}</div>)}</>}
      <b className="text-sm">Correspondances de comptes (aucun compte n'est supposé)</b>
      {c.data && <div className="card flex flex-col gap-2">{inp("cash", c.data.config.methods.cash ?? "", "Compte des espèces (caisse)")}{inp("transfer", c.data.config.methods.transfer ?? "", "Compte de la banque (virements)")}{inp("mobile", c.data.config.methods.mobile ?? "", "Compte « mobile money »")}{inp("other", c.data.config.methods.other ?? "", "Compte « autre moyen »")}{c.data.categories.map((n) => inp(`cat:${n}`, c.data!.config.categories[n] ?? "", `Charge — catégorie « ${n} »`))}{inp("dp", c.data.config.deferredPayable, "Dettes à payer (dépenses différées)")}{inp("cin", c.data.config.cashMoveIn, "Contrepartie des apports de caisse")}{inp("cout", c.data.config.cashMoveOut, "Contrepartie des retraits de caisse")}<Err e={cs.error} />{mgr && <button className="btn" disabled={cs.isPending || Object.keys(cfg).length === 0} onClick={() => cs.mutate({ config: buildCfg() })}>Enregistrer les correspondances</button>}<Note>{c.data.note}</Note></div>}
    </div>
  );
}

function Reports() {
  const { session } = useSession(); const s = session!; const [f, setF] = useState({ section: "journal", from: `${day().slice(0, 4)}-01-01`, to: day() }); const [busy, setBusy] = useState(""); const [err, setErr] = useState<unknown>(null);
  const go = async (fmt: ExportFormat) => { setBusy(fmt); setErr(null); try { await exportReport(await api<ReportData>(s, "ic.report", f), fmt); } catch (e) { setErr(e); } finally { setBusy(""); } };
  return (
    <div className="card flex flex-col gap-3"><Field label="Rapport"><select className="input" aria-label="Rapport ICompta" value={f.section} onChange={(e) => setF({ ...f, section: e.target.value })}><option value="journal">Journal des écritures validées</option><option value="balance">Balance générale</option><option value="ledger">Grand livre (tous comptes)</option><option value="third">Comptes clients et fournisseurs</option></select></Field>
      <div className="grid grid-cols-2 gap-2"><Field label="Du"><input className="input" type="date" aria-label="Rapport du" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field><Field label="Au"><input className="input" type="date" aria-label="Rapport au" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field></div>
      <Err e={err} /><div className="flex gap-2">{(["pdf", "xlsx", "csv"] as const).map((x) => <button key={x} className="btn-ghost" disabled={!!busy} onClick={() => void go(x)}>{busy === x ? "…" : x === "xlsx" ? "Excel" : x.toUpperCase()}</button>)}</div><Note>Chaque export est journalisé. Ces états sont opérationnels, non réglementaires : à faire valider par un expert-comptable.</Note></div>
  );
}
