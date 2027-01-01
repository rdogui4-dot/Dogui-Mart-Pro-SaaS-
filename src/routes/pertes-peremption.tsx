import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { formatFcfa } from "@/domain/money";
import { MAX_MARKDOWN, reducedPrice, type Palier } from "@/domain/markdown";
import { LABEL_FORMATS, MAX_LABELS, MIN_MODULE_MM, moduleWidth, type LabelFormat, type LabelItem } from "@/domain/labels";
import { LabelPreview } from "@/components/label-preview";
import { Segmented } from "@/components/kit";
import { Posters } from "@/components/posters";
import { markdownPoster } from "@/domain/poster";
import { Sheet } from "@/components/ui";

export type Spoiled = { lotId: string; productId: string; variantId: string; qty: number };
type Item = Spoiled & { name: string; lotNo: string; expiresAt: string; days: number; price: number; barcode: string; unit: string; cost: number; pct: number; suggested: number | null; bundles: string[] };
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
    onSuccess: (_, value) => { void qc.invalidateQueries({ queryKey: ["markdown-board", s.shopId] }); void qc.invalidateQueries({ queryKey: ["markdown-till", s.shopId] }); onDone(value ? `${item.name} : démarque de ${value} % appliquée. Imprimez ou remplacez les étiquettes du rayon.` : `${item.name} : démarque retirée. Retirez les étiquettes du rayon.`); },
  });
  const n = Number(pct); const valid = Number.isInteger(n) && n > 0 && n <= MAX_MARKDOWN; const reduced = reducedPrice(item.price, n || 0); const [labels, setLabels] = useState(false); const expired = item.days < 0;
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
            {item.pct > 0 && <button type="button" className="btn-ghost" onClick={() => setLabels(true)}>Imprimer les étiquettes</button>}
          </div>
        </>
      )}
      {labels && item.pct > 0 && <Labels item={item} onClose={() => setLabels(false)} />}
      {set.isError && <p className="text-sm text-bad" role="alert">{(set.error as Error).message}</p>}
    </article>
  );
}

/** Étiquettes du prix réduit, avec le code-barres habituel : la Caisse applique la démarque au scan. */
function Labels({ item, onClose }: { item: Item; onClose: () => void }) {
  const weighed = !!item.unit && item.unit !== "piece";
  const [formatId, setFormatId] = useState<string>(LABEL_FORMATS[0].id); const [count, setCount] = useState(String(weighed ? 1 : Math.min(MAX_LABELS, Math.max(1, Math.floor(item.qty)))));
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(""); const [model, setModel] = useState<"label" | "poster">("label");
  const f: LabelFormat = LABEL_FORMATS.find((x) => x.id === formatId) ?? LABEL_FORMATS[0]; const n = Number(count);
  const label: LabelItem = { key: item.lotId, name: item.name, price: reducedPrice(item.price, item.pct), oldPrice: item.price, pct: item.pct, unit: item.unit, barcode: item.barcode || undefined, expiresAt: item.expiresAt };
  const printable = !!label.barcode && (moduleWidth(label.barcode, f) ?? 0) >= MIN_MODULE_MM;
  const print = async () => {
    setBusy(true); setErr("");
    try { const { buildLabelsPdf } = await import("@/lib/labels-pdf"); (await buildLabelsPdf(Array.from({ length: n }, () => label), "markdown", f)).save(`etiquettes-demarque-${f.id}.pdf`); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Sheet title="Étiquettes de démarque" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <Segmented label="Modèle" value={model} onChange={setModel} options={[["label", "Petite étiquette"], ["poster", "Grande affichette"]]} />
        {model === "poster" ? <Posters posters={[markdownPoster(item)]} /> : <>
        <LabelPreview item={label} kind="markdown" f={f} />
        <label className="flex flex-col gap-1 text-sm">Format d'impression<select className="input" value={formatId} onChange={(e) => setFormatId(e.target.value)}>{LABEL_FORMATS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
        <label className="flex flex-col gap-1 text-sm">Nombre d'étiquettes<input className="input" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value.replace(/\D/g, ""))} /></label>
        {!item.barcode && <p className="text-sm text-warn">Article sans code-barres : attribuez-en un dans « Étiquettes », sinon l'étiquette sort sans code.</p>}
        {item.barcode && !printable && <p className="text-sm text-warn">Code trop long ou non imprimable dans ce format : choisissez un format plus large.</p>}
        {err && <p className="text-sm text-bad" role="alert">{err}</p>}
        <button type="button" className="btn" disabled={busy || !n || n > MAX_LABELS} onClick={print}>Créer le PDF</button>
        <p className="text-xs text-muted">Imprimez en « taille réelle » (100 %). Prix catalogue : un tarif spécial client change le montant à la Caisse.</p>
        </>}
      </div>
    </Sheet>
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
