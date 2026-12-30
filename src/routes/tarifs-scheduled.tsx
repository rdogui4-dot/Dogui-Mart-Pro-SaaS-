import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { listAll, type Product, type VariantRow } from "@/lib/data";
import { useSession } from "@/lib/session";
import { formatFcfa } from "@/domain/money";

type Item = { id: string; name: string; price: number; current: number; date: string; reason: string; due: boolean; promo: boolean };
const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("fr-FR");

export function ScheduledList({ dueOnly, onDone }: { dueOnly?: boolean; onDone: (text: string) => void }) {
  const { session } = useSession(); const s = session!; const qc = useQueryClient();
  const q = useQuery({ queryKey: ["price-schedules", s.shopId], queryFn: () => api<{ items: Item[] }>(s, "price.schedule.list"), retry: 0 });
  const decide = useMutation({
    mutationFn: (d: { item: Item; decision: "apply" | "cancel" }) => api(s, "price.schedule.decide", { id: d.item.id, decision: d.decision, expected: d.item.current }),
    onSuccess: (_, d) => { onDone(d.decision === "apply" ? `${d.item.name} : nouveau prix ${formatFcfa(d.item.price)}.` : `${d.item.name} : programmation annulée.`); void qc.invalidateQueries({ queryKey: ["price-schedules", s.shopId] }); void qc.invalidateQueries({ queryKey: ["price-watch", s.shopId] }); },
  });
  const items = (q.data?.items ?? []).filter((i) => !dueOnly || i.due);
  if (dueOnly && !items.length) return null;
  return (
    <section className="flex flex-col gap-2" aria-label={dueOnly ? "Prix programmés à confirmer" : "Prix programmés"}>
      <h2 className="font-semibold">{dueOnly ? `Programmés à confirmer (${items.length})` : "Prix programmés"}</h2>
      {(q.isError || decide.isError) && <p className="text-sm text-bad" role="alert">{((q.error ?? decide.error) as Error).message}</p>}
      {q.data && !items.length && <p className="card text-sm text-muted">Aucun prix programmé.</p>}
      {items.map((i) => (
        <article key={i.id} className="card flex flex-col gap-1">
          <h3 className="font-semibold text-sm">{i.name}</h3>
          <p className="text-sm">{formatFcfa(i.current)} → <b>{formatFcfa(i.price)}</b> · {i.due ? "prévu le" : "à partir du"} {day(i.date)}</p>
          <p className="text-xs text-muted">{i.reason}</p>
          {i.promo && <p className="text-xs font-semibold text-warn">En promotion à cette date : mieux vaut attendre la fin de l'offre.</p>}
          <div className="flex flex-wrap gap-2 mt-1">
            {i.due && <button type="button" className="btn" disabled={decide.isPending} onClick={() => decide.mutate({ item: i, decision: "apply" })}>Appliquer maintenant</button>}
            <button type="button" className="btn-ghost" disabled={decide.isPending} onClick={() => decide.mutate({ item: i, decision: "cancel" })}>Annuler</button>
          </div>
        </article>
      ))}
    </section>
  );
}

export function ScheduledTab({ onDone }: { onDone: (text: string) => void }) {
  const { session } = useSession(); const s = session!; const qc = useQueryClient();
  const products = useQuery({ queryKey: ["products-all", s.shopId], queryFn: () => listAll<Product>("products", s) });
  const variants = useQuery({ queryKey: ["variants-all-b", s.shopId], queryFn: () => listAll<VariantRow>("article_variants", s) });
  const [key, setKey] = useState(""); const [price, setPrice] = useState(""); const [date, setDate] = useState(""); const [reason, setReason] = useState("");
  const choices = (products.data ?? []).filter((p) => !p.archived && (p as { kind?: string }).kind !== "bundle").flatMap((p) => (p.hasVariants
    ? (variants.data ?? []).filter((v) => v.productId === p.$id && !v.archived).map((v) => ({ key: v.$id, productId: p.$id, variantId: v.$id, name: `${p.name} — ${v.label}`, price: v.price }))
    : [{ key: p.$id, productId: p.$id, variantId: "", name: p.name, price: p.price }])).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const chosen = choices.find((c) => c.key === key);
  const save = useMutation({
    mutationFn: () => api(s, "price.schedule.save", { productId: chosen!.productId, variantId: chosen!.variantId, price: Number(price), date, reason }),
    onSuccess: () => { onDone(`${chosen!.name} : prix programmé le ${day(date)}.`); setKey(""); setPrice(""); setDate(""); setReason(""); void qc.invalidateQueries({ queryKey: ["price-schedules", s.shopId] }); },
  });
  return (
    <div className="flex flex-col gap-3">
      <form className="card flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
        <h2 className="font-semibold">Programmer un prix</h2>
        <label className="flex flex-col gap-1 text-sm">Article à programmer<select className="input" value={key} onChange={(e) => setKey(e.target.value)}><option value="">Choisir…</option>{choices.map((c) => <option key={c.key} value={c.key}>{c.name} ({formatFcfa(c.price)})</option>)}</select></label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-sm">Prix prévu (FCFA)<input className="input" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} /></label>
          <label className="flex flex-col gap-1 text-sm">Date d'effet<input className="input" type="date" min={new Date().toISOString().slice(0, 10)} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        </div>
        <label className="flex flex-col gap-1 text-sm">Motif du prix programmé<input className="input" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        {save.isError && <p className="text-sm text-bad" role="alert">{(save.error as Error).message}</p>}
        <button className="btn" disabled={save.isPending || !chosen || !price || !date || !reason.trim()}>Programmer</button>
        <p className="text-xs text-muted">Le prix ne change pas tout seul : à la date prévue, il attend votre confirmation dans « Alertes ».</p>
      </form>
      <ScheduledList onDone={onDone} />
    </div>
  );
}
