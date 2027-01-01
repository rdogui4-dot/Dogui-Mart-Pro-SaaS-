import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MAX_POSTERS, POSTER_FORMATS, type Poster, type PosterFormat } from "@/domain/poster";
import { getShop } from "@/lib/data";
import { useSession } from "@/lib/session";
import { buildPostersPdf, drawPoster, posterFont, posterLogo, type PosterBrand } from "@/lib/poster-canvas";

/** Aperçu et PDF des grandes affichettes (imprimante couleur, feuille A4). */
export function Posters({ posters }: { posters: Poster[] }) {
  const { session } = useSession(); const s = session!;
  const shop = useQuery({ queryKey: ["shop"], queryFn: () => getShop(s), staleTime: 300_000 });
  const logoId = (shop.data as { logoFileId?: string } | null | undefined)?.logoFileId;
  const logo = useQuery({ queryKey: ["poster-logo", logoId ?? ""], enabled: !shop.isLoading, queryFn: () => posterLogo(logoId), staleTime: Infinity, retry: 0, gcTime: 0 });
  const [formatId, setFormatId] = useState<string>(POSTER_FORMATS[0].id); const [copies, setCopies] = useState("1"); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const name = String((shop.data as { name?: string } | null | undefined)?.name ?? "");
  const brand = useMemo<PosterBrand>(() => ({ logo: logo.data ?? null, shop: name }), [logo.data, name]);
  const f: PosterFormat = POSTER_FORMATS.find((x) => x.id === formatId) ?? POSTER_FORMATS[0];
  const n = Number(copies); const total = posters.length * n;
  const print = async () => {
    setBusy(true); setErr("");
    try { (await buildPostersPdf(posters, n, f, brand)).save(`affichettes-${f.id}.pdf`); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2">{posters.slice(0, 4).map((p) => <Preview key={p.key} poster={p} brand={brand} />)}</div>
      <label className="flex flex-col gap-1 text-sm">Taille<select className="input" value={formatId} onChange={(e) => setFormatId(e.target.value)}>{POSTER_FORMATS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
      <label className="flex flex-col gap-1 text-sm">Exemplaires de chaque affichette<input className="input" inputMode="numeric" value={copies} onChange={(e) => setCopies(e.target.value.replace(/\D/g, ""))} /></label>
      {err && <p className="text-sm text-bad" role="alert">{err}</p>}
      <button type="button" className="btn" disabled={busy || logo.isLoading || !total || total > MAX_POSTERS} onClick={print}>Créer le PDF : {total} affichette(s)</button>
      {total > MAX_POSTERS && <p className="text-sm text-bad">Au plus {MAX_POSTERS} affichettes à la fois.</p>}
      <p className="text-xs text-muted">Imprimante couleur, « taille réelle » (100 %). Retirez les affichettes à la fin de l'offre.</p>
    </div>
  );
}

function Preview({ poster, brand }: { poster: Poster; brand: PosterBrand }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { let off = false; void posterFont().catch(() => {}).then(() => { if (!off && ref.current) drawPoster(ref.current, poster, brand); }); return () => { off = true; }; }, [poster, brand]);
  const what = poster.kind === "item" ? `${poster.name}, ${poster.price} FCFA au lieu de ${poster.oldPrice} FCFA` : `remise sur le panier dès ${poster.minCart} FCFA`;
  return <canvas ref={ref} role="img" aria-label={`Affichette ${poster.title} ${poster.badge} : ${what}`} className="w-full h-auto rounded border border-line bg-white" />;
}
