import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import { formatFcfa } from "@/domain/money";
import { LABEL_FORMATS } from "@/domain/labels";

export type Choice = { key: string; productId: string; variantId: string; name: string };
type Item = { id: string; productId: string; variantId: string; name: string; price: number; code: string; left: number; note: string };
type Receipt = { id: string; number: string; supplier: string; accepted: number };
const rid = () => crypto.randomUUID().replace(/-/g, "");

export function Damaged({ choices, onLoss, onDone }: { choices: Choice[]; onLoss: (key: string, qty: number) => void; onDone: (text: string) => void }) {
  const { session } = useSession(); const s = session!; const qc = useQueryClient();
  const list = useQuery({ queryKey: ["damaged", s.shopId], queryFn: () => api<{ items: Item[] }>(s, "damaged.list"), retry: 0 });
  const [key, setKey] = useState(""); const [qty, setQty] = useState(""); const [decision, setDecision] = useState<"price" | "return" | "loss">("price");
  const [price, setPrice] = useState(""); const [receipt, setReceipt] = useState(""); const [reason, setReason] = useState(""); const request = useRef(rid());
  const chosen = choices.find((c) => c.key === key); const n = Number(qty.replace(",", "."));
  const receipts = useQuery({ queryKey: ["damaged-receipts", s.shopId, key], enabled: decision === "return" && !!chosen, retry: 0, queryFn: () => api<{ items: Receipt[] }>(s, "damaged.receipts", { productId: chosen!.productId, variantId: chosen!.variantId }) });
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["damaged", s.shopId] }); void qc.invalidateQueries({ queryKey: ["damaged-till", s.shopId] }); };
  const reset = () => { setKey(""); setQty(""); setPrice(""); setReceipt(""); setReason(""); request.current = rid(); };
  const run = useMutation({
    mutationFn: async () => {
      if (decision === "price") { await api(s, "damaged.create", { requestId: request.current, productId: chosen!.productId, variantId: chosen!.variantId, qty: qty.trim(), price: Number(price), note: reason }); return `${chosen!.name} : mis en vente à ${formatFcfa(Number(price))}. Imprimez son étiquette.`; }
      await api(s, "purch.return", { receiptId: receipt, returnKey: request.current, reason, lines: [{ productId: chosen!.productId, ...(chosen!.variantId ? { variantId: chosen!.variantId } : {}), qty: qty.trim() }] });
      return `${chosen!.name} : retour enregistré, avoir du fournisseur attendu (ce n'est pas une perte).`;
    },
    onSuccess: (text) => { onDone(text); reset(); refresh(); },
  });
  const close = useMutation({ mutationFn: (id: string) => api(s, "damaged.close", { id }), onSuccess: () => { onDone("Retiré de la vente à prix réduit."); refresh(); } });
  const print = async (i: Item) => {
    const { buildLabelsPdf } = await import("@/lib/labels-pdf");
    const items = Array.from({ length: Math.min(100, Math.max(1, Math.ceil(i.left))) }, () => ({ key: i.id, name: `${i.name} (abîmé)`, price: i.price, barcode: i.code }));
    (await buildLabelsPdf(items, "price", LABEL_FORMATS[0])).save(`etiquettes-abimes-${i.code}.pdf`);
  };
  const ready = !!chosen && n > 0 && (decision === "loss" || (decision === "price" ? Number(price) > 0 : !!receipt && reason.trim().length >= 3));
  return (
    <>
      <form className="card flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); onDone(""); if (decision === "loss") onLoss(key, n); else run.mutate(); }}>
        <h2 className="font-semibold">Article abîmé</h2>
        <label className="flex flex-col gap-1 text-sm">Article abîmé<select className="input" value={key} onChange={(e) => { setKey(e.target.value); setReceipt(""); }}><option value="">Choisir…</option>{choices.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1 text-sm">Exemplaires abîmés<input className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
          <label className="flex flex-col gap-1 text-sm">Décision<select className="input" value={decision} onChange={(e) => setDecision(e.target.value as typeof decision)}><option value="price">Prix réduit</option><option value="return">Retour fournisseur</option><option value="loss">Don ou destruction</option></select></label>
        </div>
        {decision === "price" && <label className="flex flex-col gap-1 text-sm">Prix réduit (FCFA)<input className="input" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} /></label>}
        {decision === "return" && <label className="flex flex-col gap-1 text-sm">Réception d'origine<select className="input" value={receipt} onChange={(e) => setReceipt(e.target.value)}><option value="">Choisir…</option>{receipts.data?.items.map((r) => <option key={r.id} value={r.id}>{r.number}{r.supplier ? ` · ${r.supplier}` : ""} ({r.accepted} reçus)</option>)}</select></label>}
        {decision === "return" && receipts.data && !receipts.data.items.length && <p className="text-sm text-muted">Aucune réception validée pour cet article : le retour se rattache à une réception.</p>}
        {decision !== "loss" && <label className="flex flex-col gap-1 text-sm">{decision === "return" ? "Motif du retour" : "Défaut (facultatif)"}<input className="input" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></label>}
        {run.isError && <p className="text-sm text-bad" role="alert">{(run.error as Error).message}</p>}
        <button className="btn" disabled={!ready || run.isPending}>{decision === "price" ? "Mettre en vente" : decision === "return" ? "Enregistrer le retour" : "Continuer vers la déclaration"}</button>
      </form>
      <h2 className="font-semibold">En vente à prix réduit</h2>
      {list.isError && <p className="text-sm text-bad" role="alert">{(list.error as Error).message}</p>}
      {list.data && !list.data.items.length && <p className="card text-sm text-muted">Aucun article abîmé en vente.</p>}
      {list.data?.items.map((i) => (
        <article key={i.id} className="card flex flex-col gap-1">
          <h3 className="font-semibold text-sm">{i.name} × {i.left}</h3>
          <p className="text-sm">{formatFcfa(i.price)}{i.note ? ` · ${i.note}` : ""}</p>
          <p className="text-xs text-muted">Code {i.code}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-ghost flex items-center gap-2" onClick={() => void print(i)}><Printer size={16} aria-hidden="true" />Étiquette</button>
            <button type="button" className="btn-ghost" disabled={close.isPending} onClick={() => close.mutate(i.id)}>Retirer</button>
          </div>
        </article>
      ))}
    </>
  );
}
