import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Tag } from "lucide-react";
import { ModuleHeader } from "@/components/kit";
import { BulkTab } from "./tarifs-bulk";
import { HistoryTab } from "./tarifs-history";
import { RulesTab } from "./tarifs-rules";
import { ReportTab } from "./tarifs-report";
import { ScheduledList, ScheduledTab } from "./tarifs-scheduled";
import { WatchList } from "./tarifs-watch";
import { TabMenu } from "@/components/TabMenu";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { formatFcfa } from "@/domain/money";
import { marginPct, type ReviewReason } from "@/domain/tarifs";

type Item = { eventId: string; productId: string; variantId: string; name: string; ref: string; at: string; reason: ReviewReason; price: number; costBefore: number; costAfter: number; suggested: number; marginNow: number | null };
type Delegate = { userId: string; name: string; role: string; delegate: boolean };
const REASON: Record<ReviewReason, string> = { loss: "Vente à perte", margin: "Marge sous le minimum", cost_up: "Coût en hausse", cost_down: "Coût en baisse" };

type Tab = "review" | "bulk" | "planned" | "history" | "report" | "rules";

const TABS: [Tab, string][] = [["review", "Alertes"], ["bulk", "Tarifs"], ["planned", "Programmés"], ["history", "Historique"], ["report", "Rapport"], ["rules", "Règles"]];

export function TarifsPage() {
  const { session } = useSession(); const s = session!; const qc = useQueryClient(); const owner = s.role === "owner";
  const reviews = useQuery({ queryKey: ["price-reviews", s.shopId], queryFn: () => api<{ items: Item[] }>(s, "price.review.list"), retry: 0 });
  const delegates = useQuery({ queryKey: ["price-delegates", s.shopId], enabled: owner, queryFn: () => api<{ staff: Delegate[] }>(s, "price.delegate.list"), retry: 0 });
  const setDelegate = useMutation({ mutationFn: (d: { userId: string; on: boolean }) => api(s, "price.delegate.set", d), onSettled: async (_, __, d) => { await qc.invalidateQueries({ queryKey: ["price-delegates", s.shopId] }); setClicked(({ [d.userId]: _done, ...rest }) => rest); } });
  const [tab, setTab] = useState<Tab>("review"); const [msg, setMsg] = useState(""); const [clicked, setClicked] = useState<Record<string, boolean>>({}); // la case suit le clic tout de suite
  const done = (text: string) => { setMsg(text); void qc.invalidateQueries({ queryKey: ["price-summary", s.shopId] }); void qc.invalidateQueries({ queryKey: ["price-reviews", s.shopId] }); void qc.invalidateQueries({ queryKey: ["products"] }); void qc.invalidateQueries({ queryKey: ["products-all", s.shopId] }); };
  return (
    <div className="flex flex-col gap-4">
      <ModuleHeader icon={Tag} title="Gestion Tarifaire" subtitle="Prix à revoir, tarifs, historique et règles" />
      <TabMenu>
        <nav aria-label="Rubrique" className="flex rounded-xl border border-line bg-subtle p-1 gap-1">
          {TABS.filter(([k]) => k !== "report" || owner || s.role === "manager").map(([k, l]) => <button key={k} type="button" aria-current={tab === k ? "true" : undefined} onClick={() => { setMsg(""); setTab(k); }} className={`flex-1 min-h-10 rounded-lg px-3 text-sm font-semibold ${tab === k ? "bg-surface text-brand shadow-[var(--shadow-card)]" : "text-soft"}`}>{l}</button>)}
        </nav>
      </TabMenu>
      {msg && <p className="text-sm text-ok" role="status">{msg}</p>}
      {tab === "bulk" && <BulkTab onDone={done} />}
      {tab === "planned" && <ScheduledTab onDone={done} />}
      {tab === "review" && <ScheduledList dueOnly onDone={done} />}
      {tab === "history" && <HistoryTab onDone={done} />}
      {tab === "report" && <ReportTab />}
      {tab === "rules" && <RulesTab onDone={done} />}
      {tab === "review" && <section className="flex flex-col gap-3" aria-label="Prix à revoir">
        <h2 className="font-semibold">À revoir{reviews.data ? ` (${reviews.data.items.length})` : ""}</h2>
        {reviews.isLoading && <p className="text-sm text-muted">Chargement…</p>}
        {reviews.isError && <p className="text-sm text-bad" role="alert">{(reviews.error as Error).message}</p>}
        {reviews.data && !reviews.data.items.length && <p className="card text-sm text-muted">Aucun prix à revoir. Les alertes apparaissent après une réception qui change le coût d'un article.</p>}
        {reviews.data?.items.map((i) => <Review key={i.eventId} item={i} onDone={done} />)}
      </section>}
      {tab === "review" && <WatchList />}
      {tab === "rules" && owner && (
        <section className="card flex flex-col gap-2" aria-label="Délégués aux prix">
          <h2 className="font-semibold">Délégués aux prix</h2>
          <p className="text-xs text-muted">Le propriétaire et le gérant changent les prix sans limite. Un délégué change un prix dans la limite réglée ci-dessus, jamais sous le coût, et doit avoir accès au Stock.</p>
          {delegates.data && !delegates.data.staff.length && <p className="text-sm text-muted">Aucun employé à désigner.</p>}
          {delegates.data?.staff.map((d) => <label key={d.userId} className="flex items-center gap-3 min-h-11 text-sm"><input type="checkbox" className="size-5" checked={clicked[d.userId] ?? d.delegate} disabled={setDelegate.isPending} onChange={(e) => { setClicked((c) => ({ ...c, [d.userId]: e.target.checked })); setDelegate.mutate({ userId: d.userId, on: e.target.checked }); }} />{d.name}</label>)}
          {(delegates.isError || setDelegate.isError) && <p className="text-sm text-bad" role="alert">{((delegates.error ?? setDelegate.error) as Error).message}</p>}
        </section>
      )}
    </div>
  );
}

function Review({ item, onDone }: { item: Item; onDone: (text: string) => void }) {
  const { session } = useSession(); const s = session!;
  const [price, setPrice] = useState(String(item.suggested)); const [reason, setReason] = useState(""); const [err, setErr] = useState("");
  const decide = useMutation({
    mutationFn: (decision: "apply" | "ignore" | "postpone") => api(s, "price.review.decide", { eventId: item.eventId, decision, reason, ...(decision === "apply" ? { price: Number(price) } : {}) }),
    onSuccess: (_, d) => onDone(d === "apply" ? `${item.name} : nouveau prix ${formatFcfa(Number(price))}.` : d === "ignore" ? `${item.name} : alerte ignorée.` : `${item.name} : reportée de 7 jours.`),
    onError: (e) => setErr((e as Error).message),
  });
  const n = Number(price); const margin = marginPct(n, item.costAfter); const pct = (m: number | null) => (m === null ? "—" : `${m} %`);
  const ask = (d: "apply" | "ignore" | "postpone") => { setErr(""); if (d !== "postpone" && !reason.trim()) return setErr("Indiquez le motif."); decide.mutate(d); };
  return (
    <article className="card flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><h3 className="font-semibold min-w-0 flex-1">{item.name}</h3><span className={`text-xs font-semibold ${item.reason === "loss" ? "text-bad" : "text-warn"}`}>{REASON[item.reason]}</span></div>
      <p className="text-sm text-muted">Coût : {formatFcfa(item.costBefore)} → <b>{formatFcfa(item.costAfter)}</b>{item.ref ? ` · ${item.ref}` : ""}</p>
      <p className="text-sm">Prix actuel <b>{formatFcfa(item.price)}</b> · marge {pct(item.marginNow)} · conseillé <b>{formatFcfa(item.suggested)}</b></p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-sm">Nouveau prix (FCFA)<input className="input" inputMode="numeric" aria-label={`Nouveau prix de ${item.name}`} value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} /><span className="text-xs text-muted">Marge : {pct(margin)}</span></label>
        <label className="flex flex-col gap-1 text-sm">Motif<input className="input" maxLength={200} aria-label={`Motif pour ${item.name}`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex. hausse fournisseur" /></label>
      </div>
      {err && <p className="text-sm text-bad" role="alert">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" disabled={decide.isPending || !n} onClick={() => ask("apply")}>Appliquer</button>
        <button type="button" className="btn-ghost" disabled={decide.isPending} onClick={() => ask("ignore")}>Ignorer</button>
        <button type="button" className="btn-ghost" disabled={decide.isPending} onClick={() => ask("postpone")}>Reporter</button>
      </div>
    </article>
  );
}
