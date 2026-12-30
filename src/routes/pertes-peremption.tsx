import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { formatFcfa } from "@/domain/money";
import { MAX_MARKDOWN, type Palier } from "@/domain/markdown";

export type Spoiled = { lotId: string; productId: string; variantId: string; qty: number };
type Item = Spoiled & { name: string; lotNo: string; expiresAt: string; days: number; price: number; cost: number; pct: number; suggested: number | null; bundles: string[] };
type Board = { items: Item[]; paliers: Palier[] };

export function Expiry({ onSpoiled, onDone }: { onSpoiled: (x: Spoiled) => void; onDone: (text: string) => void }) {
  const { session } = useSession(); const s = session!;
  const board = useQuery({ queryKey: ["markdown-board", s.shopId], queryFn: () => api<Board>(s, "markdown.board"), retry: 0 });
  if (board.isError) return <p className="text-sm text-bad" role="alert">{(board.error as Error).message}</p>;
  if (!board.data) return <p className="card text-sm text-muted">Chargement…</p>;
  return (
    <>
      <p className="text-sm text-muted">Rien ne change tant que vous n'avez pas confirmé. La démarque ne se cumule ni avec une promotion ni avec une remise.</p>
      {!board.data.items.length && <p className="card text-sm text-muted">Aucun lot ne périme dans les {board.data.paliers[0]?.days} jours.</p>}
      {board.data.items.map((i) => <Lot key={i.lotId} item={i} onSpoiled={onSpoiled} onDone={onDone} />)}
      {s.role === "owner" && <Paliers paliers={board.data.paliers} onDone={onDone} />}
    </>
  );
}

function Lot({ item, onSpoiled, onDone }: { item: Item; onSpoiled: (x: Spoiled) => void; onDone: (text: string) => void }) {
  const { session } = useSession(); const s = session!; const qc = useQueryClient();
  const [pct, setPct] = useState(String(item.pct || item.suggested || ""));
  useEffect(() => setPct(String(item.pct || item.suggested || "")), [item.pct, item.suggested]);
  const set = useMutation({
    mutationFn: (value: number) => api(s, "markdown.set", { lotId: item.lotId, pct: value }),
    onSuccess: (_, value) => { void qc.invalidateQueries({ queryKey: ["markdown-board", s.shopId] }); void qc.invalidateQueries({ queryKey: ["markdown-till", s.shopId] }); onDone(value ? `${item.name} : démarque de ${value} % appliquée.` : `${item.name} : démarque retirée.`); },
  });
  const n = Number(pct); const valid = Number.isInteger(n) && n > 0 && n <= MAX_MARKDOWN; const reduced = Math.round(item.price * (1 - n / 100)); const expired = item.days < 0;
  return (
    <article className="card flex flex-col gap-1">
      <div className="flex gap-2"><h3 className="font-semibold text-sm flex-1 min-w-0">{item.name}</h3><span className={`text-xs font-semibold ${expired ? "text-bad" : "text-warn"}`}>{expired ? "Périmé" : item.days === 0 ? "Aujourd'hui" : `${item.days} j`}</span></div>
      <p className="text-sm">Lot {item.lotNo} · {item.qty} en stock · expire le {item.expiresAt.split("-").reverse().join("/")}</p>
      {item.pct > 0 && !expired && <p className="text-sm font-semibold text-warn">Démarque en cours : −{item.pct} %</p>}
      {item.bundles.length > 0 && <p className="text-xs text-muted">Aussi dans le bundle : {item.bundles.join(", ")}</p>}
      {expired ? <button type="button" className="btn self-start" onClick={() => onSpoiled(item)}>Déclarer la perte</button> : (
        <>
          <label className="flex flex-col gap-1 text-sm">Démarque en %{item.suggested ? ` (conseillée : ${item.suggested} %)` : ""}<input className="input" inputMode="numeric" value={pct} onChange={(e) => setPct(e.target.value.replace(/\D/g, ""))} /></label>
          {valid && <p className="text-xs text-muted">{formatFcfa(item.price)} → {formatFcfa(reduced)}{item.cost > 0 && reduced < item.cost ? ` · sous le coût (${formatFcfa(item.cost)})` : ""}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn" disabled={!valid || set.isPending || n === item.pct} onClick={() => set.mutate(n)}>Appliquer</button>
            {item.pct > 0 && <button type="button" className="btn-ghost" disabled={set.isPending} onClick={() => set.mutate(0)}>Retirer</button>}
          </div>
        </>
      )}
      {set.isError && <p className="text-sm text-bad" role="alert">{(set.error as Error).message}</p>}
    </article>
  );
}

function Paliers({ paliers, onDone }: { paliers: Palier[]; onDone: (text: string) => void }) {
  const { session } = useSession(); const s = session!; const qc = useQueryClient();
  const [rows, setRows] = useState(paliers.map((p) => ({ days: String(p.days), pct: String(p.pct) })));
  const save = useMutation({ mutationFn: () => api(s, "markdown.paliers.save", { paliers: rows.map((r) => ({ days: Number(r.days), pct: Number(r.pct) })) }), onSuccess: () => { void qc.invalidateQueries({ queryKey: ["markdown-board", s.shopId] }); onDone("Paliers enregistrés."); } });
  const change = (i: number, k: "days" | "pct", v: string) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v.replace(/\D/g, "") } : x)));
  return (
    <section className="card flex flex-col gap-2" aria-label="Paliers d'alerte">
      <h2 className="font-semibold">Paliers d'alerte</h2>
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-sm">Jours avant<input className="input" inputMode="numeric" aria-label={`Jours du palier ${i + 1}`} value={r.days} onChange={(e) => change(i, "days", e.target.value)} /></label>
          <label className="flex flex-col gap-1 text-sm">Démarque %<input className="input" inputMode="numeric" aria-label={`Démarque du palier ${i + 1}`} value={r.pct} onChange={(e) => change(i, "pct", e.target.value)} /></label>
        </div>
      ))}
      <button type="button" className="btn-ghost self-start" disabled={save.isPending} onClick={() => save.mutate()}>Enregistrer les paliers</button>
      {save.isError && <p className="text-sm text-bad" role="alert">{(save.error as Error).message}</p>}
    </section>
  );
}
