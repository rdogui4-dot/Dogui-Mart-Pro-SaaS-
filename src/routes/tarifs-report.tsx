import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { Segmented } from "@/components/kit";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { formatFcfa } from "@/domain/money";
import { toXlsx, type ReportData } from "@/domain/exports";

type Data = {
  changes: { at: string; name: string; oldPrice: number; newPrice: number; by: string; reason: string }[]; up: number; down: number;
  losses: { name: string; qty: number; cost: number; price: number; loss: number }[]; lossTotal: number;
  gaps: { number: string; supplier: string; ordered: number; invoiced: number; gap: number }[]; gapTotal: number;
  gains: { name: string; oldPrice: number; newPrice: number; qty: number; extra: number }[]; gainTotal: number;
};
const NOTES = [
  "Aucune écriture comptable n'est passée : ces lignes sont des signalements à vérifier.",
  "Perte de valeur : quantité en stock × (coût moyen − prix de vente), aux prix d'aujourd'hui.",
  "Écart de facture : total des factures fournisseur d'une commande au-delà du montant commandé (comparaison sur le total).",
  "Supplément encaissé : quantités vendues au nouveau prix × hausse, pour les hausses appliquées depuis une alerte. Les retours partiels ne sont pas déduits.",
];

export function ReportTab() {
  const { session } = useSession(); const s = session!; const [days, setDays] = useState<"30" | "90">("30");
  const q = useQuery({ queryKey: ["price-report", s.shopId, days], queryFn: () => api<Data>(s, "price.report", { days: Number(days) }), retry: 0 });
  const d = q.data;
  const download = () => {
    if (!d) return; const now = new Date(); const from = new Date(now.getTime() - Number(days) * 86_400_000);
    const report: ReportData = { title: "Gestion Tarifaire", generatedAt: now.toLocaleString("fr-FR"), tz: "UTC", period: { from: from.toISOString().slice(0, 10), to: now.toISOString().slice(0, 10) }, scope: [s.shops.find((x) => x.id === s.shopId)?.name ?? "Boutique"], filters: {}, notes: NOTES, sections: [
      { name: "Changements de prix", columns: ["Date", "Article", "Ancien prix", "Nouveau prix", "Par", "Motif"], rows: d.changes.map((c) => [c.at.slice(0, 16).replace("T", " "), c.name, c.oldPrice, c.newPrice, c.by, c.reason]) },
      { name: "Perte de valeur", columns: ["Article", "Stock", "Coût", "Prix", "Perte"], rows: d.losses.map((l) => [l.name, l.qty, l.cost, l.price, l.loss]) },
      { name: "Écarts de facture", columns: ["Commande", "Fournisseur", "Commandé", "Facturé", "Écart"], rows: d.gaps.map((g) => [g.number, g.supplier, g.ordered, g.invoiced, g.gap]) },
      { name: "Supplément encaissé", columns: ["Article", "Ancien prix", "Nouveau prix", "Quantité vendue", "Supplément"], rows: d.gains.map((g) => [g.name, g.oldPrice, g.newPrice, g.qty, g.extra]) },
    ] };
    const url = URL.createObjectURL(new Blob([toXlsx(report) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const a = document.createElement("a"); a.href = url; a.download = `tarifs-${report.period.from}-${report.period.to}.xlsx`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  const block = (title: string, total: string, empty: string, rows: { key: string; head: string; text: string }[]) => (
    <section className="card flex flex-col gap-1" aria-label={title}>
      <h2 className="font-semibold">{title}</h2>
      <p className="text-lg font-bold">{total}</p>
      {!rows.length ? <p className="text-sm text-muted">{empty}</p> : <ul className="divide-y divide-line max-h-72 overflow-y-auto">{rows.map((r) => <li key={r.key} className="py-2"><p className="text-sm font-semibold">{r.head}</p><p className="text-sm text-muted">{r.text}</p></li>)}</ul>}
    </section>
  );
  return (
    <div className="flex flex-col gap-3">
      <Segmented label="Période" value={days} onChange={setDays} options={[["30", "30 jours"], ["90", "90 jours"]]} />
      {q.isLoading && <p className="text-sm text-muted">Chargement…</p>}
      {q.isError && <p className="text-sm text-bad" role="alert">{(q.error as Error).message}</p>}
      {d && <>
        {block("Changements de prix", `${d.up} hausse(s) · ${d.down} baisse(s)`, "Aucun changement sur la période.", d.changes.slice(0, 30).map((c, i) => ({ key: `${i}`, head: c.name, text: `${formatFcfa(c.oldPrice)} → ${formatFcfa(c.newPrice)} · ${c.by}` })))}
        {block("Perte de valeur sur le stock", formatFcfa(d.lossTotal), "Aucun article en stock n'est vendu sous son coût.", d.losses.map((l, i) => ({ key: `${i}`, head: l.name, text: `${l.qty} en stock · coût ${formatFcfa(l.cost)}, vendu ${formatFcfa(l.price)} · ${formatFcfa(l.loss)}` })))}
        {block("Écarts de facture fournisseur", formatFcfa(d.gapTotal), "Aucune commande facturée au-delà de son montant.", d.gaps.map((g) => ({ key: g.number, head: `${g.number} ${g.supplier}`, text: `Commandé ${formatFcfa(g.ordered)}, facturé ${formatFcfa(g.invoiced)} · écart ${formatFcfa(g.gap)}` })))}
        {block("Supplément encaissé grâce aux hausses", formatFcfa(d.gainTotal), "Pas encore de vente après une hausse appliquée depuis une alerte.", d.gains.map((g, i) => ({ key: `${i}`, head: g.name, text: `${g.qty} vendu(s) · ${formatFcfa(g.oldPrice)} → ${formatFcfa(g.newPrice)} · ${formatFcfa(g.extra)}` })))}
        <button type="button" className="btn flex items-center justify-center gap-2" onClick={download}><Download size={18} aria-hidden="true" />Exporter pour le comptable (Excel)</button>
        <p className="text-xs text-muted">{NOTES[0]}</p>
      </>}
    </div>
  );
}
