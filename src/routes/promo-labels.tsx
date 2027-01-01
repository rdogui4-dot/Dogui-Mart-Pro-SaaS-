import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { LabelPreview } from "@/components/label-preview";
import { Segmented } from "@/components/kit";
import { Posters } from "@/components/posters";
import { noPosterReason, promoPosters } from "@/domain/poster";
import { familyOf } from "@/domain/promotions";
import { Sheet } from "@/components/ui";
import { listAll, type Product, type VariantRow } from "@/lib/data";
import { useSession } from "@/lib/session";
import { LABEL_FORMATS, MAX_LABELS, MIN_MODULE_MM, moduleWidth, type LabelFormat } from "@/domain/labels";
import { noLabelReason, promoLabels, type PromoArticle } from "@/domain/promo-labels";
import type { ListData, PromoView } from "./promo-shared";

/** Étiquettes de rayon d'une promotion, avec le code-barres habituel : la Caisse applique la remise au scan. */
export function PromoLabels({ d, p, onClose }: { d: ListData; p: PromoView; onClose: () => void }) {
  const { session } = useSession(); const s = session!;
  const prods = useQuery({ queryKey: ["products-all", s.shopId], queryFn: () => listAll<Product>("products", s) });
  const variants = useQuery({ queryKey: ["variants-all-b", s.shopId], queryFn: () => listAll<VariantRow>("article_variants", s) });
  const [formatId, setFormatId] = useState<string>(LABEL_FORMATS[0].id); const [copies, setCopies] = useState("1"); const [busy, setBusy] = useState(false); const [err, setErr] = useState("");
  const f: LabelFormat = LABEL_FORMATS.find((x) => x.id === formatId) ?? LABEL_FORMATS[0];
  const articles: PromoArticle[] = (prods.data ?? []).filter((x) => !x.archived).flatMap((x) => {
    const base = { productId: x.$id, category: x.category, productSku: x.sku, unit: x.unit };
    if (!x.hasVariants) return [{ ...base, key: x.$id, name: x.name, sku: x.sku, barcode: x.barcode, price: x.price, cost: x.cost }];
    return (variants.data ?? []).filter((v) => v.productId === x.$id && !v.archived).map((v) => ({ ...base, key: v.$id, variantId: v.$id, name: `${x.name} — ${v.label}`, sku: v.sku, barcode: v.barcode, price: v.price, cost: v.cost }));
  }).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const cart = familyOf(p) === "cart"; const [model, setModel] = useState<"label" | "poster">(cart ? "poster" : "label");
  const reason = model === "poster" ? noPosterReason(p, s.shopId) : noLabelReason(p, s.shopId);
  const ctx = { shopId: s.shopId, pro: d.pro, tz: d.tz, minMarginPct: d.settings.minMarginPct, maxLinePct: d.settings.maxLinePct };
  const labels = promoLabels(p, articles, ctx);
  const posters = model === "poster" ? promoPosters(p, articles, { ...ctx, maxCartPct: d.settings.maxCartPct }) : [];
  const n = Number(copies); const total = labels.length * n; const loading = prods.isLoading || variants.isLoading;
  const noCode = labels.filter((l) => !l.barcode || !((moduleWidth(l.barcode, f) ?? 0) >= MIN_MODULE_MM));
  const print = async () => {
    setBusy(true); setErr("");
    try { const { buildLabelsPdf } = await import("@/lib/labels-pdf"); (await buildLabelsPdf(labels.flatMap((l) => Array.from({ length: n }, () => l)), "promo", f)).save(`etiquettes-promo-${f.id}.pdf`); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Sheet title="Étiquettes de promotion" onClose={onClose}>
      <div className="flex flex-col gap-3">
        {!cart && <Segmented label="Modèle" value={model} onChange={setModel} options={[["label", "Petite étiquette"], ["poster", "Grande affichette"]]} />}
        {reason ? <p className="text-sm text-warn">Pas d'étiquette de prix pour cette offre : {reason}. Annoncez-la par une affiche qui précise la condition.</p> : (
          <>
            {loading && <p className="text-sm text-muted">Chargement…</p>}
            {(prods.isError || variants.isError) && <p className="text-sm text-bad" role="alert">Les articles n'ont pas pu être chargés.</p>}
            {model === "poster" && posters.length > 0 && <Posters posters={posters} />}
            {!loading && !cart && !labels.length && <p className="text-sm text-muted">Aucun article ne baisse de prix avec cette promotion.</p>}
            {model === "label" && labels.length > 0 && <>
              <p className="text-sm">{labels.length} article(s) concerné(s).</p>
              <div className="flex flex-wrap gap-3">{labels.slice(0, 4).map((l) => <LabelPreview key={l.key} item={l} kind="promo" f={f} />)}</div>
              <label className="flex flex-col gap-1 text-sm">Format d'impression<select className="input" value={formatId} onChange={(e) => setFormatId(e.target.value)}>{LABEL_FORMATS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
              <label className="flex flex-col gap-1 text-sm">Étiquettes par article<input className="input" inputMode="numeric" value={copies} onChange={(e) => setCopies(e.target.value.replace(/\D/g, ""))} /></label>
              {noCode.length > 0 && <p className="text-sm text-warn">{noCode.length} étiquette(s) sortiront sans code-barres (absent ou trop long pour ce format).</p>}
              {err && <p className="text-sm text-bad" role="alert">{err}</p>}
              <button type="button" className="btn" disabled={busy || !total || total > MAX_LABELS} onClick={print}>Créer le PDF : {total} étiquette(s)</button>
              <p className="text-xs text-muted">Imprimez en « taille réelle » (100 %). Retirez les étiquettes à la fin de l'offre. Une autre promotion ou un tarif spécial peut donner un autre montant à la Caisse.</p>
            </>}
          </>
        )}
      </div>
    </Sheet>
  );
}
