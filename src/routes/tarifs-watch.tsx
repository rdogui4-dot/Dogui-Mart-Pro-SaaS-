import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";

type Watch = { kind: string; name: string; text: string; to: string };
const WHERE: Record<string, string> = { "/articles": "Articles", "/promotions": "Promotions", "/bundles": "Bundles" };

export function WatchList() {
  const { session } = useSession(); const s = session!;
  const q = useQuery({ queryKey: ["price-watch", s.shopId], queryFn: () => api<{ items: Watch[]; total: number }>(s, "price.watch"), retry: 0 });
  if (!q.data?.items.length) return q.isError ? <p className="text-sm text-bad" role="alert">{(q.error as Error).message}</p> : null;
  return (
    <section className="card flex flex-col gap-2" aria-label="À surveiller">
      <h2 className="font-semibold">À surveiller ({q.data.total})</h2>
      <p className="text-xs text-muted">Rien n'est modifié ici : corrigez dans le module indiqué.</p>
      <ul className="divide-y divide-line">
        {q.data.items.map((w, i) => <li key={i} className="py-2"><p className="font-semibold text-sm">{w.name}</p><p className="text-sm text-warn">{w.text}</p><Link to={w.to} className="text-sm text-accent-text inline-flex items-center min-h-11">Ouvrir {WHERE[w.to]}</Link></li>)}
      </ul>
    </section>
  );
}
