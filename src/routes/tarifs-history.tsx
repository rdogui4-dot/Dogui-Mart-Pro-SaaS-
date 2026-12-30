import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Confirm } from "@/components/ui";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { formatFcfa } from "@/domain/money";

type Item = { id: string; name: string; oldPrice: number; newPrice: number; at: string; by: string; reason: string; revertible: boolean };

export function HistoryTab({ onDone }: { onDone: (text: string) => void }) {
  const { session } = useSession(); const s = session!; const qc = useQueryClient();
  const q = useQuery({ queryKey: ["price-history", s.shopId], queryFn: () => api<{ items: Item[] }>(s, "price.history"), retry: 0 });
  const [ask, setAsk] = useState<Item | null>(null);
  const revert = useMutation({ mutationFn: (i: Item) => api(s, "price.revert", { id: i.id }), onSuccess: (_, i) => { onDone(`Prix remis à ${formatFcfa(i.oldPrice)} : ${i.name}.`); void qc.invalidateQueries({ queryKey: ["price-history", s.shopId] }); } });
  return (
    <section className="flex flex-col gap-2" aria-label="Historique des prix">
      {q.isLoading && <p className="text-sm text-muted">Chargement…</p>}
      {(q.isError || revert.isError) && <p className="text-sm text-bad" role="alert">{((q.error ?? revert.error) as Error).message}</p>}
      {q.data && !q.data.items.length && <p className="card text-sm text-muted">Aucun changement de prix enregistré.</p>}
      {q.data?.items.map((i) => (
        <article key={i.id} className="card flex flex-col gap-1">
          <h3 className="font-semibold text-sm">{i.name}</h3>
          <p className="text-sm">{formatFcfa(i.oldPrice)} → <b>{formatFcfa(i.newPrice)}</b></p>
          <p className="text-xs text-muted">{i.at ? `${new Date(i.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} · ` : ""}{i.by}</p>
          {i.reason && <p className="text-xs text-muted">{i.reason}</p>}
          {i.revertible && <button type="button" className="btn-ghost self-start" disabled={revert.isPending} onClick={() => setAsk(i)}>Revenir à {formatFcfa(i.oldPrice)}</button>}
        </article>
      ))}
      {ask && <Confirm text={`Remettre « ${ask.name} » à ${formatFcfa(ask.oldPrice)} ?`} confirmLabel="Confirmer" onNo={() => setAsk(null)} onYes={() => { revert.mutate(ask); setAsk(null); }} />}
    </section>
  );
}
