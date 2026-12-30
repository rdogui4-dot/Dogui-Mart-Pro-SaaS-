import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { listAll, type Product } from "@/lib/data";
import { useSession } from "@/lib/session";
import { ROUND_STEPS, type PriceSettings } from "@/domain/tarifs";

type Loaded = PriceSettings & { minMarginPct: number; canEdit: boolean };

export function RulesTab({ onDone }: { onDone: (text: string) => void }) {
  const { session } = useSession(); const s = session!; const qc = useQueryClient(); const owner = s.role === "owner";
  const q = useQuery({ queryKey: ["price-settings", s.shopId], queryFn: () => api<Loaded>(s, "price.settings.get"), retry: 0 });
  const products = useQuery({ queryKey: ["products-all", s.shopId], queryFn: () => listAll<Product>("products", s) });
  const [f, setF] = useState({ thresholdPct: "", roundStep: "25", delegateMaxPct: "", minMarginPct: "" }); const [cats, setCats] = useState<Record<string, string>>({});
  useEffect(() => { const d = q.data; if (!d) return; setF({ thresholdPct: String(d.thresholdPct), roundStep: String(d.roundStep), delegateMaxPct: String(d.delegateMaxPct), minMarginPct: String(d.minMarginPct) }); setCats(Object.fromEntries(Object.entries(d.categoryMargins).map(([k, v]) => [k, String(v)]))); }, [q.data]);
  const save = useMutation({
    mutationFn: () => api(s, "price.settings.save", { thresholdPct: Number(f.thresholdPct), roundStep: Number(f.roundStep), ...(owner ? { delegateMaxPct: Number(f.delegateMaxPct) } : {}), minMarginPct: Number(f.minMarginPct), categoryMargins: Object.fromEntries(Object.entries(cats).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v)])) }),
    onSuccess: () => { onDone("Règles enregistrées."); void qc.invalidateQueries({ queryKey: ["price-settings", s.shopId] }); void qc.invalidateQueries({ queryKey: ["price-reviews", s.shopId] }); void qc.invalidateQueries({ queryKey: ["shop"] }); },
  });
  if (q.isLoading) return <p className="text-sm text-muted">Chargement…</p>;
  if (!q.data) return <p className="text-sm text-bad" role="alert">{(q.error as Error | null)?.message}</p>;
  const categories = [...new Set([...(products.data ?? []).map((p) => p.category).filter((c): c is string => !!c), ...Object.keys(cats)])].sort();
  const off = !q.data.canEdit;
  const num = (label: string, key: "thresholdPct" | "delegateMaxPct" | "minMarginPct", disabled = off) => <label className="flex flex-col gap-1 text-sm">{label}<input className="input" inputMode="numeric" disabled={disabled} value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value.replace(/\D/g, "") })} /></label>;
  return (
    <form className="card flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <h2 className="font-semibold">Règles de prix</h2>
      {num("Seuil d'alerte (%)", "thresholdPct")}
      {num("Marge minimale de la boutique (%)", "minMarginPct")}
      <label className="flex flex-col gap-1 text-sm">Arrondi des prix conseillés<select className="input" disabled={off} value={f.roundStep} onChange={(e) => setF({ ...f, roundStep: e.target.value })}>{ROUND_STEPS.map((n) => <option key={n} value={n}>{n} FCFA</option>)}</select></label>
      {num("Limite d'un délégué (%)", "delegateMaxPct", off || !owner)}
      {categories.length > 0 && <fieldset className="flex flex-col gap-2"><legend className="text-sm font-semibold">Marge minimale par catégorie (%)</legend>
        {categories.map((c) => <label key={c} className="flex items-center gap-3 text-sm"><span className="flex-1 min-w-0">{c}</span><span className="w-24 shrink-0"><input className="input text-center" inputMode="numeric" disabled={off} placeholder="—" value={cats[c] ?? ""} onChange={(e) => setCats({ ...cats, [c]: e.target.value.replace(/\D/g, "") })} /></span></label>)}
      </fieldset>}
      {save.isError && <p className="text-sm text-bad" role="alert">{(save.error as Error).message}</p>}
      {!off && <button className="btn" disabled={save.isPending}>Enregistrer les règles</button>}
    </form>
  );
}
