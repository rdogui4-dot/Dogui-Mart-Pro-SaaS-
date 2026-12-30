import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { listAll, type Product, type Supplier } from "@/lib/data";
import { useSession } from "@/lib/session";
import { useQuery } from "@tanstack/react-query";
import { formatFcfa } from "@/domain/money";

type Item = { productId: string; variantId: string; name: string; price: number; next: number; margin: number | null; promoBefore?: number; promoAfter?: number; belowCost: boolean; promo: boolean; special: boolean };
type Preview = { items: Item[]; total: number; skipped: number };
const keyOf = (i: Item) => `${i.productId}|${i.variantId}`;

export function BulkTab({ onDone }: { onDone: (text: string) => void }) {
  const { session } = useSession(); const s = session!;
  const products = useQuery({ queryKey: ["products-all", s.shopId], queryFn: () => listAll<Product & { supplierId?: string }>("products", s) });
  const suppliers = useQuery({ queryKey: ["suppliers-pick", s.shopId], queryFn: () => listAll<Supplier>("suppliers", s), retry: 0 });
  const [category, setCategory] = useState(""); const [supplierId, setSupplierId] = useState(""); const [mode, setMode] = useState<"percent" | "margin">("percent"); const [value, setValue] = useState("");
  const [reason, setReason] = useState(""); const [off, setOff] = useState<Set<string>>(new Set()); const [err, setErr] = useState("");
  const preview = useMutation({
    mutationFn: () => api<Preview>(s, "price.bulk.preview", { category, supplierId, mode, value: Number(value.replace(",", ".")) }),
    // articles en promotion, à tarif spécial ou sous le coût : décochés, à choisir un par un
    onSuccess: (d) => { setErr(""); setOff(new Set(d.items.filter((i) => i.promo || i.special || i.belowCost).map(keyOf))); }, onError: (e) => setErr((e as Error).message),
  });
  const data = preview.data; const chosen = data?.items.filter((i) => !off.has(keyOf(i))) ?? [];
  const apply = useMutation({
    mutationFn: () => api<{ changed: number }>(s, "price.bulk.apply", { reason, items: chosen.map((i) => ({ productId: i.productId, variantId: i.variantId, price: i.next, expected: i.price })) }),
    onSuccess: (r) => { preview.reset(); setReason(""); onDone(`${r.changed} prix modifié${r.changed > 1 ? "s" : ""}.`); }, onError: (e) => setErr((e as Error).message),
  });
  const categories = [...new Set((products.data ?? []).map((p) => p.category).filter((c): c is string => !!c))].sort();
  const change = <T,>(set: (v: T) => void) => (v: T) => { set(v); preview.reset(); setErr(""); };
  return (
    <div className="flex flex-col gap-3">
      <section className="card flex flex-col gap-2">
        <label className="flex flex-col gap-1 text-sm">Catégorie<select className="input" value={category} onChange={(e) => change(setCategory)(e.target.value)}><option value="">Toutes</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
        {(suppliers.data?.length ?? 0) > 0 && <label className="flex flex-col gap-1 text-sm">Fournisseur<select className="input" value={supplierId} onChange={(e) => change(setSupplierId)(e.target.value)}><option value="">Tous</option>{suppliers.data!.map((x) => <option key={x.$id} value={x.$id}>{x.name}</option>)}</select></label>}
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-sm">Méthode<select className="input" value={mode} onChange={(e) => change(setMode)(e.target.value as "percent" | "margin")}><option value="percent">Variation en %</option><option value="margin">Marge visée</option></select></label>
          <label className="flex flex-col gap-1 text-sm">{mode === "percent" ? "Variation en %" : "Marge visée en %"}<input className="input" inputMode="decimal" value={value} onChange={(e) => change(setValue)(e.target.value)} placeholder={mode === "percent" ? "Ex. 5 ou -5" : "Ex. 20"} /></label>
        </div>
        <button type="button" className="btn" disabled={preview.isPending || !value.trim()} onClick={() => preview.mutate()}>Voir l'aperçu</button>
        <p className="text-xs text-muted">Rien ne change avant « Appliquer ». Les bundles et les promotions se règlent dans leurs modules.</p>
      </section>
      {err && <p className="text-sm text-bad" role="alert">{err}</p>}
      {data && (
        <section className="card flex flex-col gap-2" aria-label="Aperçu des nouveaux prix">
          <p className="text-sm">{data.items.length ? `${data.total} prix concerné(s)${data.total > data.items.length ? ` : les ${data.items.length} premiers` : ""}.` : "Aucun prix ne changerait."}{data.skipped ? ` ${data.skipped} article(s) sans coût ou sans prix, ignoré(s).` : ""}</p>
          <ul className="max-h-96 overflow-y-auto divide-y divide-line">
            {data.items.map((i) => (
              <li key={keyOf(i)}><label className="flex items-center gap-3 py-2">
                <input type="checkbox" className="size-5 shrink-0" checked={!off.has(keyOf(i))} onChange={() => setOff((o) => { const n = new Set(o); if (!n.delete(keyOf(i))) n.add(keyOf(i)); return n; })} />
                <span className="min-w-0 flex-1"><span className="block font-semibold text-sm">{i.name}</span><span className="block text-sm">{formatFcfa(i.price)} → <b>{formatFcfa(i.next)}</b>{i.margin !== null ? ` · marge ${i.margin} %` : ""}</span>
                  {i.promo && <span className="block text-xs text-muted">Après promotion : {formatFcfa(i.promoBefore ?? 0)} → {formatFcfa(i.promoAfter ?? 0)}</span>}
                  {(i.promo || i.special || i.belowCost) && <span className="block text-xs font-semibold text-warn">{[i.belowCost ? "Sous le coût" : "", i.promo ? "En promotion" : "", i.special ? "Tarif spécial" : ""].filter(Boolean).join(" · ")}</span>}</span>
              </label></li>
            ))}
          </ul>
          {data.items.length > 0 && <>
            <label className="flex flex-col gap-1 text-sm">Motif de la modification<input className="input" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
            <button type="button" className="btn" disabled={apply.isPending || !chosen.length || !reason.trim()} onClick={() => apply.mutate()}>Appliquer à {chosen.length} article{chosen.length > 1 ? "s" : ""}</button>
          </>}
        </section>
      )}
    </div>
  );
}
