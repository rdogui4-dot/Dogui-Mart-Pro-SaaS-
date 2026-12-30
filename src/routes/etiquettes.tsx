import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Printer, Tags } from "lucide-react";
import { ModuleHeader, Segmented } from "@/components/kit";
import { Confirm } from "@/components/ui";
import { api } from "@/lib/api";
import { listAll, type Product, type Row, type VariantRow } from "@/lib/data";
import { useSession } from "@/lib/session";
import { LABEL_FORMATS, MAX_LABELS, MIN_MODULE_MM, labelSlot, layoutLabel, moduleWidth, type LabelFormat, type LabelItem, type LabelKind } from "@/domain/labels";
import { formatFcfa } from "@/domain/money";
import { fromScaled, scaleOf } from "@/domain/quantity";

type Line = LabelItem & { productId: string; variantId?: string; category: string; scale: number };
type Move = { productId: string; variantId?: string; qty: number; kind: string; refId?: string; lotId?: string };
type Lot = { productId: string; variantId?: string; lotNo: string; expiresAt?: string };

export function EtiquettesPage() {
  const { session } = useSession(); const s = session!; const qc = useQueryClient();
  const prods = useQuery({ queryKey: ["products-all", s.shopId], queryFn: () => listAll<Product>("products", s) });
  const variants = useQuery({ queryKey: ["variants-all-b", s.shopId], queryFn: () => listAll<VariantRow>("article_variants", s) });
  const stock = useQuery({ queryKey: ["labels-stock", s.shopId], queryFn: async () => ({ moves: await listAll<Move>("stock_moves", s), lots: await listAll<Lot>("article_lots", s) }) });
  const pending = useQuery({ queryKey: ["labels-pending", s.shopId], queryFn: () => api<{ keys: string[] }>(s, "article.labels.pending"), retry: 0 });
  const [kind, setKind] = useState<LabelKind>("price"); const [formatId, setFormatId] = useState<string>(LABEL_FORMATS[0].id);
  const [search, setSearch] = useState(""); const [category, setCategory] = useState(""); const [arrival, setArrival] = useState("");
  const [picked, setPicked] = useState<Record<string, number>>({}); const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState(""); const [err, setErr] = useState("");
  const f: LabelFormat = LABEL_FORMATS.find((x) => x.id === formatId) ?? LABEL_FORMATS[0];

  const lines = useMemo<Line[]>(() => (prods.data ?? []).filter((p) => !p.archived).flatMap((p) => {
    const base = { productId: p.$id, category: p.category ?? "", unit: p.unit, scale: scaleOf(p) };
    if (!p.hasVariants) return [{ ...base, key: p.$id, name: p.name, price: p.price, sku: p.sku, barcode: p.barcode }];
    return (variants.data ?? []).filter((v: Row<any>) => v.productId === p.$id && !v.archived).map((v) => ({ ...base, key: v.$id, variantId: v.$id, name: `${p.name} — ${v.label}`, price: v.price, sku: v.sku, barcode: v.barcode }));
  }).sort((a, b) => a.name.localeCompare(b.name, "fr")), [prods.data, variants.data]);

  const arrivals = useMemo(() => {
    const by = new Map<string, { at: string; moves: Move[] }>();
    for (const m of (stock.data?.moves ?? []) as (Move & { $createdAt: string })[]) if (m.kind === "purchase") { const k = m.refId || m.$createdAt.slice(0, 10); const a = by.get(k) ?? { at: m.$createdAt, moves: [] }; a.moves.push(m); by.set(k, a); }
    return [...by.entries()].sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, 20);
  }, [stock.data]);

  /** Lot à imprimer : celui de l'arrivage choisi, sinon le lot en stock qui expire le premier. */
  const lotOf = (l: Line): Lot | undefined => {
    const lots = (stock.data?.lots ?? []) as (Lot & { $id: string })[]; const moves = stock.data?.moves ?? [];
    const mine = lots.filter((x) => x.productId === l.productId && String(x.variantId ?? "") === (l.variantId ?? ""));
    const received = arrivals.find(([k]) => k === arrival)?.[1].moves.find((m) => m.lotId && mine.some((x) => x.$id === m.lotId));
    if (received) return mine.find((x) => x.$id === received.lotId);
    const left = (id: string) => moves.filter((m) => m.lotId === id).reduce((a, m) => a + (m.kind === "adjust" ? m.qty : (["sale", "loss", "transfer_out"].includes(m.kind) ? -1 : 1) * Math.abs(m.qty)), 0);
    return mine.filter((x) => left(x.$id) > 0).sort((a, b) => String(a.expiresAt || "9").localeCompare(String(b.expiresAt || "9")))[0];
  };

  const categories = [...new Set(lines.map((l) => l.category).filter(Boolean))].sort();
  const q = search.trim().toLowerCase();
  const shown = lines.filter((l) => (!category || l.category === category) && (!q || `${l.name} ${l.sku ?? ""} ${l.barcode ?? ""}`.toLowerCase().includes(q)));
  const chosen = lines.filter((l) => picked[l.key]);
  const total = chosen.reduce((a, l) => a + picked[l.key]!, 0);
  const noCode = chosen.filter((l) => !l.barcode);
  const unprintable = chosen.filter((l) => l.barcode && !((moduleWidth(l.barcode, f) ?? 0) >= MIN_MODULE_MM));
  const items = (): LabelItem[] => chosen.flatMap((l) => { const lot = kind === "product" ? lotOf(l) : undefined; return Array.from({ length: picked[l.key]! }, () => ({ ...l, lot: lot?.lotNo, expiresAt: lot?.expiresAt })); });
  const pages = total ? labelSlot(total - 1, f).page + 1 : 0;

  const setQty = (key: string, n: number) => setPicked((p) => { const next = { ...p }; if (n > 0) next[key] = Math.min(n, MAX_LABELS); else delete next[key]; return next; });
  const pickArrival = (k: string) => {
    setArrival(k); const a = arrivals.find(([x]) => x === k)?.[1]; if (!a) return setPicked({});
    const next: Record<string, number> = {};
    for (const m of a.moves) { const l = lines.find((x) => x.productId === m.productId && (x.variantId ?? "") === (m.variantId ?? "")); if (l) next[l.key] = l.scale ? 1 : Math.min(MAX_LABELS, (next[l.key] ?? 0) + Math.max(1, Math.round(fromScaled(Math.abs(m.qty), l.scale)))); }
    setPicked(next);
  };
  const toReprint = lines.filter((l) => pending.data?.keys.includes(l.key));
  const assign = async () => {
    setConfirm(false); setBusy(true); setErr(""); setMsg(""); let done = 0;
    try { for (const l of noCode) { await api(s, "article.barcode.assign", { productId: l.productId, variantId: l.variantId }); done++; } setMsg(`${done} code(s) interne(s) attribué(s).`); }
    catch (e) { setErr(`${(e as Error).message} (${done} code(s) attribué(s) avant l'erreur)`); }
    finally { setBusy(false); await qc.invalidateQueries({ queryKey: ["products-all", s.shopId] }); await qc.invalidateQueries({ queryKey: ["variants-all-b", s.shopId] }); }
  };
  const print = async () => {
    setBusy(true); setErr("");
    try { const { buildLabelsPdf } = await import("@/lib/labels-pdf"); (await buildLabelsPdf(items(), kind, f)).save(`etiquettes-${kind === "price" ? "prix" : "produit"}-${f.id}.pdf`);
      if (kind === "price") { await api(s, "article.labels.printed", { keys: chosen.map((l) => l.key) }).catch(() => { /* la liste « à réimprimer » gardera ces articles */ }); await qc.invalidateQueries({ queryKey: ["labels-pending", s.shopId] }); } }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="flex flex-col gap-4">
      <ModuleHeader icon={Tags} title="Étiquettes" subtitle="Étiquettes produit et étiquettes prix avec code-barres" />
      <section className="card flex flex-col gap-3">
        <Segmented label="Modèle d'étiquette" value={kind} onChange={setKind} options={[["price", "Étiquette prix"], ["product", "Étiquette produit"]]} />
        <label className="text-sm font-semibold flex flex-col gap-1">Format d'impression<select className="input" value={formatId} onChange={(e) => setFormatId(e.target.value)}>{LABEL_FORMATS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
        {arrivals.length > 0 && <label className="text-sm font-semibold flex flex-col gap-1">Reprendre un arrivage (quantités reçues)<select className="input" value={arrival} onChange={(e) => pickArrival(e.target.value)}><option value="">Aucun</option>{arrivals.map(([k, a]) => <option key={k} value={k}>Arrivage du {new Date(a.at).toLocaleDateString("fr-FR")} — {a.moves.length} ligne(s)</option>)}</select></label>}
      </section>
      {kind === "price" && toReprint.length > 0 && (
        <section className="card flex flex-col gap-2" aria-label="Étiquettes à réimprimer">
          <p className="text-sm"><b>{toReprint.length} étiquette(s) à réimprimer</b> : prix modifié depuis la dernière impression (30 derniers jours).</p>
          <button type="button" className="btn-ghost self-start" onClick={() => { setArrival(""); setPicked(Object.fromEntries(toReprint.map((l) => [l.key, 1]))); }}>Sélectionner ces articles</button>
        </section>
      )}
      <section className="card flex flex-col gap-2">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input className="input" aria-label="Rechercher un article" placeholder="Rechercher un article" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="input" aria-label="Catégorie" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Toutes les catégories</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-ghost" disabled={!shown.length} onClick={() => setPicked((p) => ({ ...p, ...Object.fromEntries(shown.map((l) => [l.key, p[l.key] ?? 1])) }))}>Tout choisir ({shown.length})</button>
          <button type="button" className="btn-ghost" disabled={!total} onClick={() => { setPicked({}); setArrival(""); }}>Vider</button>
        </div>
        {prods.isLoading && <p className="text-sm text-muted">Chargement…</p>}
        {prods.isError && <p className="text-sm text-bad" role="alert">Les articles n'ont pas pu être chargés.</p>}
        {!prods.isLoading && !prods.isError && !lines.length && <p className="text-sm text-muted">Aucun article pour le moment.</p>}
        <ul className="max-h-80 overflow-y-auto divide-y divide-line">
          {shown.map((l) => (
            <li key={l.key} className="flex items-center gap-3 py-2">
              <input type="checkbox" className="size-5 shrink-0" aria-label={`Choisir ${l.name}`} checked={!!picked[l.key]} onChange={(e) => setQty(l.key, e.target.checked ? 1 : 0)} />
              <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-sm">{l.name}</span><span className="block text-xs text-muted">{formatFcfa(l.price)} · {l.barcode || "sans code-barres"}</span></span>
              <span className="w-20 shrink-0"><input className="input text-center" inputMode="numeric" aria-label={`Nombre d'étiquettes pour ${l.name}`} value={picked[l.key] ?? ""} placeholder="0" onChange={(e) => setQty(l.key, Number(e.target.value.replace(/\D/g, "")))} /></span>
            </li>
          ))}
        </ul>
      </section>
      {noCode.length > 0 && (
        <section className="card flex flex-col gap-2">
          <p className="text-sm">{noCode.length} article(s) choisi(s) sans code-barres : leur étiquette sortirait sans code.</p>
          <button type="button" className="btn-ghost self-start" disabled={busy} onClick={() => setConfirm(true)}>Attribuer des codes internes</button>
        </section>
      )}
      {unprintable.length > 0 && <p className="text-sm text-warn">Code trop long ou non imprimable dans ce format : {unprintable.slice(0, 3).map((l) => l.name).join(", ")}{unprintable.length > 3 ? "…" : ""}. Choisissez un format plus large.</p>}
      {chosen.length > 0 && (
        <section className="card flex flex-col gap-2">
          <h2 className="font-semibold">Aperçu</h2>
          <div className="flex flex-wrap gap-3">{chosen.slice(0, 4).map((l) => { const lot = kind === "product" ? lotOf(l) : undefined; return <Preview key={l.key} item={{ ...l, lot: lot?.lotNo, expiresAt: lot?.expiresAt }} kind={kind} f={f} />; })}</div>
        </section>
      )}
      {msg && <p className="text-sm text-ok" role="status">{msg}</p>}
      {err && <p className="text-sm text-bad" role="alert">{err}</p>}
      {total > MAX_LABELS && <p className="text-sm text-bad">Au plus {MAX_LABELS} étiquettes à la fois.</p>}
      <button type="button" className="btn flex items-center justify-center gap-2" disabled={busy || !total || total > MAX_LABELS} onClick={print}><Printer size={20} aria-hidden="true" />{total ? `Créer le PDF : ${total} étiquette(s), ${pages} page(s)` : "Choisissez des articles"}</button>
      <p className="text-xs text-muted">À l'impression, choisissez « taille réelle » (100 %), puis vérifiez une étiquette avec votre lecteur.</p>
      {confirm && <Confirm text={`Un code-barres réservé à votre magasin sera enregistré sur ${noCode.length} article(s) sans code. Les codes existants ne changent pas.`} confirmLabel="Attribuer" onNo={() => setConfirm(false)} onYes={assign} />}
    </div>
  );
}

function Preview({ item, kind, f }: { item: LabelItem; kind: LabelKind; f: LabelFormat }) {
  return (
    <svg viewBox={`0 0 ${f.w} ${f.h}`} width={f.w * 3.6} className="max-w-full h-auto rounded border border-line bg-white" role="img" aria-label={`Aperçu de l'étiquette ${item.name}`} fontFamily="Helvetica, Arial, sans-serif">
      {layoutLabel(item, kind, f).map((s, i) => s.t === "rect" ? <rect key={i} x={s.x} y={s.y} width={s.w} height={s.h} fill="#000" />
        : s.t === "tag" ? <g key={i}><path d={`M${s.x + 3} ${s.y}h${s.w - 3}v${s.h}h${-(s.w - 3)}l-3 ${-s.h / 2}z`} fill={s.color === "orange" ? "#E4572E" : "#000"} /><circle cx={s.x + 2.8} cy={s.y + s.h / 2} r={0.7} fill="#fff" /></g>
        : <text key={i} x={s.x} y={s.y} fontSize={s.size} fontWeight={s.bold ? 700 : 400} fill={s.color === "white" ? "#fff" : "#000"}>{s.text}</text>)}
    </svg>
  );
}
