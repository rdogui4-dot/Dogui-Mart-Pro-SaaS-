import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { Sheet } from "@/components/ui";
import { qtyOf, variantQty, type Product, type UnitRow, type VariantRow } from "@/lib/data";
import { customerInText, parseOrder, readSegment, phraseKey, replyText, type Entry, type OrderLine } from "@/domain/order-text";
import { formatFcfa } from "@/domain/money";
import { formatQty, qtyFor, scaleOf } from "@/domain/quantity";
import { unitLabel } from "@/domain/articles";
import { trackingOf } from "@/domain/tracking";

export type OrderItem = { p: Product & { $id: string }; v?: VariantRow; qty: string; unit: string };
type Row = OrderLine & { on: boolean; choice: string; qtyText: string; keep: boolean };
type Nick = { id: string; phrase: string; key: string };
const STATUS = { sure: ["Sûr", "text-ok"], choose: ["À choisir", "text-warn"], missing: ["Introuvable", "text-bad"] } as const;

/** « Coller une commande » : lecture par règles sur l'appareil. Le message n'est ni enregistré ni envoyé ; rien n'entre au panier sans confirmation. */
export function OrderPaste({ products, variants, units, levels, customers, shop, onClose, onAdd }: { products: (Product & { $id: string })[]; variants: VariantRow[]; units: UnitRow[]; levels?: Map<string, number>; customers: { $id: string; name: string; phone?: string }[]; shop: string; onClose: () => void; onAdd: (items: OrderItem[], customerId: string, hold: boolean) => void }) {
  const [customer, setCustomer] = useState(""); const [reply, setReply] = useState(""); const [copied, setCopied] = useState(false);
  const [text, setText] = useState(""); const [rows, setRows] = useState<Row[] | null>(null); const [ignored, setIgnored] = useState<string[]>([]); const [error, setError] = useState("");
  const { session } = useSession(); const s = session!; const qc = useQueryClient(); const boss = s.role === "owner" || s.role === "manager";
  // surnoms de la boutique, gardés en cache pour la lecture hors ligne
  const nicks = useQuery({ queryKey: ["order-aliases", s.shopId], retry: 0, staleTime: 30_000, queryFn: () => api<{ items: Nick[] }>(s, "order.alias.list") });
  const unitsOf = (id: string) => units.filter((u) => u.productId === id);
  const catalog: (Entry & { p: Product & { $id: string }; v?: VariantRow })[] = products.filter((p) => !p.archived).flatMap((p) => {
    const base = { productId: p.$id, unit: p.unit, units: unitsOf(p.$id).map((u) => u.unit), p };
    return p.hasVariants
      ? variants.filter((v) => v.productId === p.$id && !v.archived).map((v) => ({ ...base, key: v.$id, variantId: v.$id, name: `${p.name} — ${v.label}`, sku: v.sku, barcode: v.barcode, v }))
      : [{ ...base, key: p.$id, name: p.name, sku: p.sku, barcode: p.barcode }];
  });
  const byKey = new Map(catalog.map((c) => [c.key, c]));
  const read = () => {
    const r = parseOrder(text, catalog, nicks.data?.items ?? []); setError(""); setReply(""); setIgnored(r.ignored); setCustomer(customerInText(text, customers)?.$id ?? "");
    setRows(r.lines.map((l) => ({ ...l, on: l.status === "sure", choice: l.key || (l.candidates.length === 1 ? l.candidates[0]! : ""), qtyText: String(l.qty).replace(".", ","), keep: false })));
  };
  const others = [...catalog].sort((a, z) => a.name.localeCompare(z.name, "fr")).map((c) => c.key);
  const option = (k: string) => { const c = byKey.get(k)!; return <option key={k} value={k}>{c.name} · {formatFcfa((c.v ?? c.p).price)}</option>; };
  const change = (i: number, patch: Partial<Row>) => { setReply(""); setRows((all) => all!.map((r, j) => (j === i ? { ...r, ...patch } : r))); };
  /** Une ligne écartée peut désigner un article que l'application ne connaît pas encore sous ce nom. */
  const restore = (raw: string) => { const r = readSegment(raw); setIgnored((all) => all.filter((x) => x !== raw)); setRows((all) => [...(all ?? []), { raw, qty: r.qty, unit: r.unit, status: "missing", key: "", candidates: [], note: "Choisissez l'article", phrase: phraseKey(r.tokens.join(" ")), on: false, choice: "", qtyText: String(r.qty).replace(".", ","), keep: false }]); };
  const serial = (r: Row) => { const c = byKey.get(r.choice); return !!c && trackingOf(c.p) === "serial"; };
  const chosen = (rows ?? []).filter((r) => r.on && byKey.has(r.choice) && !serial(r));
  const stockOf = (c: (typeof catalog)[number]) => (c.v ? variantQty(levels, c.v, scaleOf(c.p)) : c.p.kind === "bundle" ? null : qtyOf(levels, c.p));
  const unitFor = (r: Row, c: (typeof catalog)[number]) => (c.units.includes(r.unit) ? unitsOf(c.productId).find((x) => x.unit === r.unit) : undefined);
  const answer = () => {
    const items = chosen.map((r) => { const c = byKey.get(r.choice)!; const u = unitFor(r, c); const n = Number(r.qtyText.replace(",", ".")) || 0; const stock = stockOf(c);
      return { name: c.name, qty: r.qtyText.trim(), unit: u ? unitLabel(u.unit) : "", amount: Math.round((c.v ?? c.p).price * n * (u ? u.factor : 1)), short: stock !== null && n * (u ? u.factor : 1) > stock }; });
    const text = replyText(shop, items.filter((i) => !i.short), (rows ?? []).filter((r) => !chosen.includes(r)).map((r) => r.raw), items.filter((i) => i.short).map((i) => i.name), formatFcfa);
    setReply(text); setCopied(false); void navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => { /* la zone de texte permet de copier à la main */ });
  };
  const confirm = (hold: boolean) => {
    const items: OrderItem[] = [];
    for (const r of chosen) {
      const c = byKey.get(r.choice)!; const unit = c.units.includes(r.unit) ? r.unit : "";
      try { qtyFor(r.qtyText.trim(), unit ? 3 : scaleOf(c.p)); } catch (e) { return setError(`${c.name} : ${(e as Error).message}`); }
      items.push({ p: c.p, v: c.v, qty: r.qtyText.trim(), unit });
    }
    // un échec (hors ligne) n'empêche jamais d'ajouter au panier
    const learn = chosen.filter((r) => r.keep && r.phrase);
    if (learn.length) void Promise.allSettled(learn.map((r) => api(s, "order.alias.save", { phrase: r.phrase, key: r.choice }))).then(() => qc.invalidateQueries({ queryKey: ["order-aliases", s.shopId] }));
    onAdd(items, customer, hold);
  };
  return (
    <Sheet title="Coller une commande" size="panel" onClose={onClose}>
      {!rows ? (
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">Message du client<textarea className="input min-h-40" maxLength={5000} value={text} placeholder={"2 riz 5 kg\nhuile x3\nune douzaine d'œufs"} onChange={(e) => setText(e.target.value)} /></label>
          <p className="text-xs text-muted">Le message reste sur cet appareil : il n'est ni enregistré ni envoyé. Les prix sont ceux de votre catalogue.</p>
          <button type="button" className="btn" disabled={!text.trim()} onClick={read}>Lire le message</button>
          {!!nicks.data?.items.length && <details className="text-sm"><summary className="min-h-10 flex items-center cursor-pointer">Surnoms retenus ({nicks.data.items.length})</summary>
            <ul>{nicks.data.items.map((n) => <li key={n.id} className="flex items-center justify-between gap-2 py-1"><span>« {n.phrase} » → {byKey.get(n.key)?.name ?? "article retiré"}</span>{boss && <button type="button" className="btn-ghost text-xs" aria-label={`Effacer le surnom ${n.phrase}`} onClick={() => void api(s, "order.alias.remove", { id: n.id }).then(() => qc.invalidateQueries({ queryKey: ["order-aliases", s.shopId] })).catch((e) => setError((e as Error).message))}>Effacer</button>}</li>)}</ul></details>}
          {error && <p className="text-sm text-bad" role="alert">{error}</p>}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {!rows.length && <p className="text-sm text-muted">Aucun article reconnu dans ce message.</p>}
          {rows.map((r, i) => {
            const c = byKey.get(r.choice); const u = c && unitFor(r, c);
            const stock = c && stockOf(c);
            const need = Number(r.qtyText.replace(",", ".")) * (u ? u.factor : 1);
            return (
              <article key={i} className="card flex flex-col gap-2" aria-label={`Ligne ${i + 1}`}>
                <div className="flex gap-2"><p className="text-sm font-semibold flex-1 min-w-0 break-words">« {r.raw} »</p><span className={`text-xs font-semibold ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span></div>
                {r.note && <p className="text-xs text-muted">{r.note}</p>}
                <>
                  <label className="flex flex-col gap-1 text-sm">Article<select className="input" aria-label={`Article de la ligne ${i + 1}`} value={r.choice} onChange={(e) => change(i, { choice: e.target.value, on: !!e.target.value, keep: false })}><option value="">Choisir…</option>
                    {r.candidates.length > 0 && <optgroup label="Propositions">{r.candidates.map(option)}</optgroup>}
                    <optgroup label="Tous les articles">{others.filter((k) => !r.candidates.includes(k)).map(option)}</optgroup></select></label>
                  {c && r.status !== "sure" && r.phrase && <label className="flex items-center gap-3 min-h-11 text-sm"><input type="checkbox" className="size-5" checked={r.keep} onChange={(e) => change(i, { keep: e.target.checked })} />Retenir « {r.phrase} » pour cet article</label>}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex flex-col gap-1 text-sm">Quantité<input className="input" inputMode="decimal" aria-label={`Quantité de la ligne ${i + 1}`} value={r.qtyText} onChange={(e) => change(i, { qtyText: e.target.value })} /></label>
                    {c && c.units.length > 0 && <label className="flex flex-col gap-1 text-sm">Unité<select className="input" aria-label={`Unité de la ligne ${i + 1}`} value={u ? r.unit : ""} onChange={(e) => change(i, { unit: e.target.value })}><option value="">À l'unité</option>{c.units.map((x) => <option key={x} value={x}>{unitLabel(x)}</option>)}</select></label>}
                  </div>
                  {serial(r) ? <p className="text-sm text-warn">Article à numéro de série : scannez-le à la caisse.</p> : <label className="flex items-center gap-3 min-h-11 text-sm"><input type="checkbox" className="size-5" checked={r.on} disabled={!c} onChange={(e) => change(i, { on: e.target.checked })} />Ajouter au panier</label>}
                  {c && stock !== null && stock !== undefined && need > stock && <p className="text-sm text-warn">Stock insuffisant : {formatQty(stock)} en stock.</p>}
                </>
              </article>
            );
          })}
          {ignored.length > 0 && <details className="text-sm"><summary className="min-h-10 flex items-center cursor-pointer text-muted">Lignes ignorées ({ignored.length})</summary><ul className="text-muted">{ignored.map((l, i) => <li key={i} className="flex items-center justify-between gap-2"><span>« {l} »</span>{readSegment(l).tokens.length > 0 && <button type="button" className="btn-ghost text-xs" onClick={() => restore(l)}>C'est un article</button>}</li>)}</ul></details>}
          {error && <p className="text-sm text-bad" role="alert">{error}</p>}
          {customers.length > 0 && <label className="flex flex-col gap-1 text-sm">Client (facultatif)<select className="input" value={customer} onChange={(e) => setCustomer(e.target.value)}><option value="">Aucun</option>{customers.map((x) => <option key={x.$id} value={x.$id}>{x.name}{x.phone ? ` · ${x.phone}` : ""}</option>)}</select></label>}
          <button type="button" className="btn" disabled={!chosen.length} onClick={() => confirm(false)}>Ajouter {chosen.length} ligne(s) au panier</button>
          <button type="button" className="btn-ghost" disabled={!chosen.length} onClick={() => confirm(true)}>Mettre en attente</button>
          <button type="button" className="btn-ghost" disabled={!rows.length} onClick={answer}>Préparer la réponse</button>
          {reply && <div className="flex flex-col gap-1">
            <label className="flex flex-col gap-1 text-sm">Réponse à envoyer<textarea className="input min-h-48" readOnly value={reply} onFocus={(e) => e.currentTarget.select()} /></label>
            <p className="text-xs text-muted" role="status">{copied ? "Copiée. " : "Touchez le texte pour le sélectionner, puis copiez-le. "}Rien n'est envoyé par l'application. Le prix définitif est celui de la Caisse (promotions comprises).</p>
          </div>}
          <button type="button" className="btn-ghost" onClick={() => setRows(null)}>Modifier le message</button>
        </div>
      )}
    </Sheet>
  );
}
