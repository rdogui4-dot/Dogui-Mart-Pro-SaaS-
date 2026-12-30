import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { formatFcfa } from "@/domain/money";
import { toXlsx, type ReportData } from "@/domain/exports";

type Reduced = { lines: number; amount: number; given: number };
type Data = {
  days: number; total: number; estimated: number; partial: boolean;
  motifs: { motif: string; count: number; value: number }[]; articles: { name: string; qty: number; value: number }[];
  recovered: { expiry: Reduced; damaged: Reduced }; orderLess: { name: string; lost: number; sold: number; pct: number }[];
};

export function Report() {
  const { session } = useSession(); const s = session!; const [days, setDays] = useState(30);
  const q = useQuery({ queryKey: ["loss-report", s.shopId, days], queryFn: () => api<Data>(s, "loss.report", { days }), retry: 0 });
  const d = q.data;
  const download = () => {
    if (!d) return;
    const to = new Date(); const from = new Date(to.getTime() - d.days * 86_400_000);
    const report: ReportData = { title: "Démarque et pertes", generatedAt: to.toISOString(), tz: "UTC", period: { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) }, scope: [], filters: {}, notes: ["Pertes valorisées au coût ; les annulations ne comptent pas."], sections: [
      { name: "Pertes par motif", columns: ["Motif", "Sorties", "Valeur au coût"], rows: d.motifs.map((m) => [m.motif, m.count, m.value]) },
      { name: "Pertes par article", columns: ["Article", "Quantité", "Valeur au coût"], rows: d.articles.map((a) => [a.name, a.qty, a.value]) },
      { name: "Ventes à prix réduit", columns: ["Origine", "Lignes vendues", "Encaissé", "Réduction accordée"], rows: [["Péremption", d.recovered.expiry.lines, d.recovered.expiry.amount, d.recovered.expiry.given], ["Articles abîmés", d.recovered.damaged.lines, d.recovered.damaged.amount, d.recovered.damaged.given]] },
      { name: "Commander moins", columns: ["Article", "Perdu", "Vendu", "Part perdue (%)"], rows: d.orderLess.map((a) => [a.name, a.lost, a.sold, a.pct]) },
    ] };
    const url = URL.createObjectURL(new Blob([toXlsx(report) as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const a = document.createElement("a"); a.href = url; a.download = `demarque-${report.period.from}-${report.period.to}.xlsx`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  const got = d ? d.recovered.expiry.amount + d.recovered.damaged.amount : 0;
  return (
    <>
      <label className="flex flex-col gap-1 text-sm">Période<select className="input" value={days} onChange={(e) => setDays(Number(e.target.value))}><option value={30}>30 derniers jours</option><option value={90}>90 derniers jours</option><option value={365}>12 derniers mois</option></select></label>
      {q.isError && <p className="text-sm text-bad" role="alert">{(q.error as Error).message}</p>}
      {!d && !q.isError && <p className="card text-sm text-muted">Chargement…</p>}
      {d && <>
        <div className="grid grid-cols-2 gap-2">
          <div className="card"><p className="text-xs text-muted">Perdu (au coût)</p><p className="font-semibold text-bad">{formatFcfa(d.total)}</p></div>
          <div className="card"><p className="text-xs text-muted">Récupéré à prix réduit</p><p className="font-semibold text-ok">{formatFcfa(got)}</p></div>
        </div>
        {d.partial && <p className="text-sm text-warn">Rapport incomplet : l'historique est trop long pour être lu en entier.</p>}
        <Block title="Pertes par motif" empty="Aucune perte sur la période." rows={d.motifs.map((m) => ({ key: m.motif, head: m.motif, text: `${m.count} sortie(s) · ${formatFcfa(m.value)}` }))} />
        <Block title="Articles les plus perdus" empty="Aucun article." rows={d.articles.slice(0, 10).map((a) => ({ key: a.name, head: a.name, text: `${a.qty} perdu(s) · ${formatFcfa(a.value)}` }))} />
        <Block title="Vendus à prix réduit" empty="" rows={[["Péremption", d.recovered.expiry] as const, ["Articles abîmés", d.recovered.damaged] as const].map(([k, r]) => ({ key: k, head: k, text: `${formatFcfa(r.amount)} encaissés · ${formatFcfa(r.given)} de réduction` }))} />
        <Block title="À commander en moins" empty="Aucun article ne perd plus de 10 % de ses sorties." rows={d.orderLess.map((a) => ({ key: a.name, head: a.name, text: `${a.lost} perdu(s) pour ${a.sold} vendu(s), soit ${a.pct} % perdus` }))} />
        {d.estimated > 0 && <p className="text-xs text-muted">{d.estimated} sortie(s) saisie(s) ailleurs sont valorisées au coût actuel de l'article.</p>}
        <button type="button" className="btn-ghost self-start flex items-center gap-2" onClick={download}><Download size={16} aria-hidden="true" />Exporter (Excel)</button>
      </>}
    </>
  );
}

function Block({ title, empty, rows }: { title: string; empty: string; rows: { key: string; head: string; text: string }[] }) {
  return (
    <section className="card flex flex-col gap-2" aria-label={title}>
      <h2 className="font-semibold">{title}</h2>
      {!rows.length && <p className="text-sm text-muted">{empty}</p>}
      {rows.map((r) => <div key={r.key}><p className="text-sm font-semibold">{r.head}</p><p className="text-sm text-muted">{r.text}</p></div>)}
    </section>
  );
}
