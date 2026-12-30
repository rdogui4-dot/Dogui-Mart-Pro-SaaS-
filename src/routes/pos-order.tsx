import { useState } from "react";
import { Sheet } from "@/components/ui";
import { qtyOf, variantQty, type Product, type UnitRow, type VariantRow } from "@/lib/data";
import { parseOrder, type Entry, type OrderLine } from "@/domain/order-text";
import { formatFcfa } from "@/domain/money";
import { formatQty, qtyFor, scaleOf } from "@/domain/quantity";
import { unitLabel } from "@/domain/articles";
import { trackingOf } from "@/domain/tracking";

export type OrderItem = { p: Product & { $id: string }; v?: VariantRow; qty: string; unit: string };
type Row = OrderLine & { on: boolean; choice: string; qtyText: string };
const STATUS = { sure: ["Sûr", "text-ok"], choose: ["À choisir", "text-warn"], missing: ["Introuvable", "text-bad"] } as const;

/** « Coller une commande » : lecture par règles sur l'appareil. Le message n'est ni enregistré ni envoyé ; rien n'entre au panier sans confirmation. */
export function OrderPaste({ products, variants, units, levels, onClose, onAdd }: { products: (Product & { $id: string })[]; variants: VariantRow[]; units: UnitRow[]; levels?: Map<string, number>; onClose: () => void; onAdd: (items: OrderItem[]) => void }) {
  const [text, setText] = useState(""); const [rows, setRows] = useState<Row[] | null>(null); const [ignored, setIgnored] = useState<string[]>([]); const [error, setError] = useState("");
  const unitsOf = (id: string) => units.filter((u) => u.productId === id);
  const catalog: (Entry & { p: Product & { $id: string }; v?: VariantRow })[] = products.filter((p) => !p.archived).flatMap((p) => {
    const base = { productId: p.$id, unit: p.unit, units: unitsOf(p.$id).map((u) => u.unit), p };
    return p.hasVariants
      ? variants.filter((v) => v.productId === p.$id && !v.archived).map((v) => ({ ...base, key: v.$id, variantId: v.$id, name: `${p.name} — ${v.label}`, sku: v.sku, barcode: v.barcode, v }))
      : [{ ...base, key: p.$id, name: p.name, sku: p.sku, barcode: p.barcode }];
  });
  const byKey = new Map(catalog.map((c) => [c.key, c]));
  const read = () => {
    const r = parseOrder(text, catalog); setError(""); setIgnored(r.ignored);
    setRows(r.lines.map((l) => ({ ...l, on: l.status === "sure", choice: l.key || (l.candidates.length === 1 ? l.candidates[0]! : ""), qtyText: String(l.qty).replace(".", ",") })));
  };
  const change = (i: number, patch: Partial<Row>) => setRows((all) => all!.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const serial = (r: Row) => { const c = byKey.get(r.choice); return !!c && trackingOf(c.p) === "serial"; };
  const chosen = (rows ?? []).filter((r) => r.on && byKey.has(r.choice) && !serial(r));
  const confirm = () => {
    const items: OrderItem[] = [];
    for (const r of chosen) {
      const c = byKey.get(r.choice)!; const unit = c.units.includes(r.unit) ? r.unit : "";
      try { qtyFor(r.qtyText.trim(), unit ? 3 : scaleOf(c.p)); } catch (e) { return setError(`${c.name} : ${(e as Error).message}`); }
      items.push({ p: c.p, v: c.v, qty: r.qtyText.trim(), unit });
    }
    onAdd(items);
  };
  return (
    <Sheet title="Coller une commande" size="panel" onClose={onClose}>
      {!rows ? (
        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">Message du client<textarea className="input min-h-40" maxLength={5000} value={text} placeholder={"2 riz 5 kg\nhuile x3\nune douzaine d'œufs"} onChange={(e) => setText(e.target.value)} /></label>
          <p className="text-xs text-muted">Le message reste sur cet appareil : il n'est ni enregistré ni envoyé. Les prix sont ceux de votre catalogue.</p>
          <button type="button" className="btn" disabled={!text.trim()} onClick={read}>Lire le message</button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {!rows.length && <p className="text-sm text-muted">Aucun article reconnu dans ce message.</p>}
          {rows.map((r, i) => {
            const c = byKey.get(r.choice); const u = c && c.units.includes(r.unit) ? unitsOf(c.productId).find((x) => x.unit === r.unit) : undefined;
            const stock = c && (c.v ? variantQty(levels, c.v, scaleOf(c.p)) : c.p.kind === "bundle" ? null : qtyOf(levels, c.p));
            const need = Number(r.qtyText.replace(",", ".")) * (u ? u.factor : 1);
            return (
              <article key={i} className="card flex flex-col gap-2" aria-label={`Ligne ${i + 1}`}>
                <div className="flex gap-2"><p className="text-sm font-semibold flex-1 min-w-0 break-words">« {r.raw} »</p><span className={`text-xs font-semibold ${STATUS[r.status][1]}`}>{STATUS[r.status][0]}</span></div>
                {r.note && <p className="text-xs text-muted">{r.note}</p>}
                {r.candidates.length > 0 && <>
                  <label className="flex flex-col gap-1 text-sm">Article<select className="input" aria-label={`Article de la ligne ${i + 1}`} value={r.choice} onChange={(e) => change(i, { choice: e.target.value, on: !!e.target.value })}><option value="">Choisir…</option>{r.candidates.map((k) => <option key={k} value={k}>{byKey.get(k)!.name} · {formatFcfa((byKey.get(k)!.v ?? byKey.get(k)!.p).price)}</option>)}</select></label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex flex-col gap-1 text-sm">Quantité<input className="input" inputMode="decimal" aria-label={`Quantité de la ligne ${i + 1}`} value={r.qtyText} onChange={(e) => change(i, { qtyText: e.target.value })} /></label>
                    {c && c.units.length > 0 && <label className="flex flex-col gap-1 text-sm">Unité<select className="input" aria-label={`Unité de la ligne ${i + 1}`} value={u ? r.unit : ""} onChange={(e) => change(i, { unit: e.target.value })}><option value="">À l'unité</option>{c.units.map((x) => <option key={x} value={x}>{unitLabel(x)}</option>)}</select></label>}
                  </div>
                  {serial(r) ? <p className="text-sm text-warn">Article à numéro de série : scannez-le à la caisse.</p> : <label className="flex items-center gap-3 min-h-11 text-sm"><input type="checkbox" className="size-5" checked={r.on} disabled={!c} onChange={(e) => change(i, { on: e.target.checked })} />Ajouter au panier</label>}
                  {c && stock !== null && stock !== undefined && need > stock && <p className="text-sm text-warn">Stock insuffisant : {formatQty(stock)} en stock.</p>}
                </>}
              </article>
            );
          })}
          {ignored.length > 0 && <details className="text-sm"><summary className="min-h-10 flex items-center cursor-pointer text-muted">Lignes ignorées ({ignored.length})</summary><ul className="text-muted">{ignored.map((l, i) => <li key={i}>« {l} »</li>)}</ul></details>}
          {error && <p className="text-sm text-bad" role="alert">{error}</p>}
          <button type="button" className="btn" disabled={!chosen.length} onClick={confirm}>Ajouter {chosen.length} ligne(s) au panier</button>
          <button type="button" className="btn-ghost" onClick={() => setRows(null)}>Modifier le message</button>
        </div>
      )}
    </Sheet>
  );
}
