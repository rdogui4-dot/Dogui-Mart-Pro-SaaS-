import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PackageX } from "lucide-react";
import { ModuleHeader } from "@/components/kit";
import { TabMenu } from "@/components/TabMenu";
import { Report } from "./pertes-rapport";
import { useSubscription } from "./subscription-core";
import { planAllows } from "@/domain/features";
import { Expiry, type Spoiled } from "./pertes-peremption";
import { Damaged } from "./pertes-abimes";
import { Thumb } from "@/components/ui";
import { compressImage } from "@/lib/articles";
import { api } from "@/lib/api";
import { listAll, type Product, type VariantRow } from "@/lib/data";
import { useSession } from "@/lib/session";
import { formatFcfa } from "@/domain/money";
import { LOSS_MOTIFS } from "@/domain/losses";
import { trackingOf } from "@/domain/tracking";

type Item = { id: string; status: "pending" | "done" | "refused" | "cancelled"; at: string; name: string; qty: number; motif: string; note: string; by: string; reason: string; photo: string; value?: number };
type Data = { items: Item[]; canValidate: boolean; threshold: number | null };
type Lot = { $id: string; productId: string; variantId?: string; lotNo: string; expiresAt?: string };
const STATUS = { pending: "À valider", done: "Validée", refused: "Refusée", cancelled: "Annulée" } as const;
const rid = () => crypto.randomUUID().replace(/-/g, "");

export function PertesPage() {
  const { session } = useSession(); const s = session!; const qc = useQueryClient(); const owner = s.role === "owner";
  const losses = useQuery({ queryKey: ["losses", s.shopId], queryFn: () => api<Data>(s, "loss.list"), retry: 0 });
  const products = useQuery({ queryKey: ["products-all", s.shopId], queryFn: () => listAll<Product>("products", s) });
  const variants = useQuery({ queryKey: ["variants-all-b", s.shopId], queryFn: () => listAll<VariantRow>("article_variants", s) });
  const [key, setKey] = useState(""); const [lotId, setLotId] = useState(""); const [qty, setQty] = useState(""); const [motif, setMotif] = useState(""); const [note, setNote] = useState(""); const [msg, setMsg] = useState("");
  const request = useRef(rid()); const [tab, setTab] = useState<"pertes" | "peremption" | "abimes" | "rapport">("pertes"); const [photo, setPhoto] = useState<File | null>(null); const photoInput = useRef<HTMLInputElement>(null);
  const lotsPlan = planAllows(useSubscription().data?.entitlement.plan.id, "lots");
  const spoil = (x: Spoiled) => { setKey(x.variantId || x.productId); setLotId(x.lotId); setQty(String(x.qty).replace(".", ",")); setMotif("perime"); setMsg(""); setTab("pertes"); };
  const choices = (products.data ?? []).filter((p) => !p.archived && !(p.kind === "bundle" && p.bundleMode !== "kit") && trackingOf(p) !== "serial").flatMap((p) => (p.hasVariants
    ? (variants.data ?? []).filter((v) => v.productId === p.$id && !v.archived).map((v) => ({ key: v.$id, productId: p.$id, variantId: v.$id, lot: trackingOf(p) === "lot", name: `${p.name} — ${v.label}` }))
    : [{ key: p.$id, productId: p.$id, variantId: "", lot: trackingOf(p) === "lot", name: p.name }])).sort((a, b) => a.name.localeCompare(b.name, "fr"));
  const chosen = choices.find((c) => c.key === key);
  const lots = useQuery({ queryKey: ["loss-lots", s.shopId], enabled: !!chosen?.lot, queryFn: () => listAll<Lot>("article_lots", s) });
  const mine = (lots.data ?? []).filter((l) => l.productId === chosen?.productId && (l.variantId ?? "") === (chosen?.variantId ?? ""));
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["losses", s.shopId] }); void qc.invalidateQueries({ queryKey: ["labels-stock", s.shopId] }); };
  const declare = useMutation({
    mutationFn: async () => api<{ status: string }>(s, "loss.declare", { ...(photo ? { photo: await compressImage(photo) } : {}), requestId: request.current, productId: chosen!.productId, variantId: chosen!.variantId, lotId: chosen!.lot ? lotId : "", qty: qty.trim(), motif, note }),
    onSuccess: (r) => { setMsg(r.status === "done" ? `Perte enregistrée : ${chosen!.name}.` : "Signalement envoyé : il attend la validation."); setKey(""); setLotId(""); setQty(""); setMotif(""); setNote(""); setPhoto(null); if (photoInput.current) photoInput.current.value = ""; request.current = rid(); refresh(); },
  });
  const pending = losses.data?.items.filter((i) => i.status === "pending") ?? []; const past = losses.data?.items.filter((i) => i.status !== "pending") ?? [];
  const can = losses.data?.canValidate ?? false;
  return (
    <div className="flex flex-col gap-4">
      <ModuleHeader icon={PackageX} title="Pertes" subtitle="Casse, périmés, avaries, dons" />
      {msg && <p className="text-sm text-ok" role="status">{msg}</p>}
      {losses.data?.canValidate && <TabMenu><nav aria-label="Vue des pertes" className="flex rounded-xl border border-line bg-subtle p-1 gap-1">
        {([["pertes", "Pertes"], ["abimes", "Abîmés"], ...(lotsPlan ? [["peremption", "Péremption"] as const] : []), ["rapport", "Rapport"]] as const).map(([k, l]) => <button key={k} type="button" aria-current={tab === k ? "true" : undefined} onClick={() => { setTab(k); setMsg(""); }} className={`flex-1 min-h-10 rounded-lg px-3 text-sm font-semibold ${tab === k ? "bg-surface shadow-sm" : "text-muted"}`}>{l}</button>)}
      </nav></TabMenu>}
      {tab === "rapport" ? <Report /> : tab === "peremption" ? <Expiry onSpoiled={spoil} onDone={setMsg} /> : tab === "abimes" ? <Damaged choices={choices.filter((c) => !c.lot)} onDone={setMsg} onLoss={(c, n) => { setKey(c); setLotId(""); setQty(String(n).replace(".", ",")); setMotif("avarie"); setMsg(""); setTab("pertes"); }} /> : <>
      {losses.isError ? <p className="text-sm text-bad" role="alert">{(losses.error as Error).message}</p> : (
        <form className="card flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); setMsg(""); declare.mutate(); }}>
          <h2 className="font-semibold">Déclarer une perte</h2>
          <label className="flex flex-col gap-1 text-sm">Article perdu<select className="input" value={key} onChange={(e) => { setKey(e.target.value); setLotId(""); }}><option value="">Choisir…</option>{choices.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}</select></label>
          {chosen?.lot && <label className="flex flex-col gap-1 text-sm">Lot<select className="input" value={lotId} onChange={(e) => setLotId(e.target.value)}><option value="">Choisir…</option>{mine.map((l) => <option key={l.$id} value={l.$id}>{l.lotNo}{l.expiresAt ? ` — expire le ${l.expiresAt.slice(0, 10).split("-").reverse().join("/")}` : ""}</option>)}</select></label>}
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-sm">Quantité perdue<input className="input" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} /></label>
            <label className="flex flex-col gap-1 text-sm">Motif<select className="input" value={motif} onChange={(e) => setMotif(e.target.value)}><option value="">Choisir…</option>{LOSS_MOTIFS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
          </div>
          <label className="flex flex-col gap-1 text-sm">Précision (facultatif)<input className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <label className="flex flex-col gap-1 text-sm">Photo (facultative)<input ref={photoInput} className="input" type="file" accept="image/*" capture="environment" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} /></label>
          {declare.isError && <p className="text-sm text-bad" role="alert">{(declare.error as Error).message}</p>}
          <button className="btn" disabled={declare.isPending || !chosen || !qty.trim() || !motif || (chosen.lot && !lotId)}>{can ? "Enregistrer la perte" : "Signaler la perte"}</button>
        </form>
      )}
      {pending.length > 0 && <section className="flex flex-col gap-2" aria-label="Pertes à valider"><h2 className="font-semibold">À valider ({pending.length})</h2>{pending.map((i) => <Loss key={i.id} item={i} can={can} onDone={(t) => { setMsg(t); refresh(); }} />)}</section>}
      <section className="flex flex-col gap-2" aria-label="Historique des pertes">
        <h2 className="font-semibold">{can ? "Historique (90 jours)" : "Mes signalements"}</h2>
        {losses.data && !past.length && <p className="card text-sm text-muted">Aucune perte enregistrée.</p>}
        {past.map((i) => <Loss key={i.id} item={i} can={can} onDone={(t) => { setMsg(t); refresh(); }} />)}
      </section>
      {owner && losses.data && <OwnerRules threshold={losses.data.threshold ?? 0} onDone={(t) => { setMsg(t); refresh(); }} />}
      </>}
    </div>
  );
}

function Loss({ item, can, onDone }: { item: Item; can: boolean; onDone: (text: string) => void }) {
  const { session } = useSession(); const s = session!;
  const [ask, setAsk] = useState<"" | "refuse" | "cancel">(""); const [reason, setReason] = useState("");
  const decide = useMutation({
    mutationFn: (decision: "approve" | "refuse" | "cancel") => api(s, "loss.decide", { id: item.id, decision, reason }),
    onSuccess: (_, d) => { setAsk(""); onDone(d === "approve" ? `${item.name} : perte validée.` : d === "refuse" ? `${item.name} : signalement refusé.` : `${item.name} : perte annulée, stock rétabli.`); },
  });
  return (
    <article className="card flex flex-col gap-1">
      <div className="flex gap-2"><h3 className="font-semibold text-sm flex-1 min-w-0">{item.name} × {item.qty}</h3><span className={`text-xs font-semibold ${item.status === "pending" ? "text-warn" : "text-muted"}`}>{STATUS[item.status]}</span></div>
      <p className="text-sm">{item.motif}{item.note ? ` · ${item.note}` : ""}{item.value !== undefined ? ` · ${formatFcfa(item.value)} au coût` : ""}</p>
      {item.photo && <Thumb id={item.photo} size={160} />}
      <p className="text-xs text-muted">{item.at ? `${new Date(item.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} · ` : ""}{item.by}{item.reason ? ` · ${item.reason}` : ""}</p>
      {decide.isError && <p className="text-sm text-bad" role="alert">{(decide.error as Error).message}</p>}
      {can && item.status === "pending" && !ask && <div className="flex flex-wrap gap-2 mt-1"><button type="button" className="btn" disabled={decide.isPending} onClick={() => decide.mutate("approve")}>Valider</button><button type="button" className="btn-ghost" onClick={() => setAsk("refuse")}>Refuser</button></div>}
      {can && item.status === "done" && !ask && <button type="button" className="btn-ghost self-start" onClick={() => setAsk("cancel")}>Annuler la perte</button>}
      {ask && <div className="flex flex-col gap-2 mt-1">
        <label className="flex flex-col gap-1 text-sm">{ask === "refuse" ? "Motif du refus" : "Motif de l'annulation"}<input className="input" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
        {ask === "cancel" && <p className="text-xs text-muted">Le stock est rétabli. Une écriture déjà validée dans ICompta se corrige dans ICompta.</p>}
        <div className="flex gap-2"><button type="button" className="btn" disabled={decide.isPending || !reason.trim()} onClick={() => decide.mutate(ask)}>Confirmer</button><button type="button" className="btn-ghost" onClick={() => setAsk("")}>Retour</button></div>
      </div>}
    </article>
  );
}

function OwnerRules({ threshold, onDone }: { threshold: number; onDone: (text: string) => void }) {
  const { session } = useSession(); const s = session!; const qc = useQueryClient();
  const [value, setValue] = useState(String(threshold)); useEffect(() => setValue(String(threshold)), [threshold]);
  const [clicked, setClicked] = useState<Record<string, boolean>>({});
  const delegates = useQuery({ queryKey: ["loss-delegates", s.shopId], queryFn: () => api<{ staff: { userId: string; name: string; delegate: boolean }[] }>(s, "loss.delegate.list"), retry: 0 });
  const save = useMutation({ mutationFn: () => api(s, "loss.threshold.save", { threshold: Number(value) }), onSuccess: () => onDone("Seuil enregistré.") });
  const set = useMutation({ mutationFn: (d: { userId: string; on: boolean }) => api(s, "loss.delegate.set", d), onSettled: async (_, __, d) => { await qc.invalidateQueries({ queryKey: ["loss-delegates", s.shopId] }); setClicked(({ [d.userId]: _x, ...rest }) => rest); } });
  return (
    <section className="card flex flex-col gap-2" aria-label="Règles des pertes">
      <h2 className="font-semibold">Règles</h2>
      <label className="flex flex-col gap-1 text-sm">Votre accord est demandé au-delà de (FCFA au coût)<input className="input" inputMode="numeric" value={value} onChange={(e) => setValue(e.target.value.replace(/\D/g, ""))} /></label>
      <button type="button" className="btn-ghost self-start" disabled={save.isPending || !value} onClick={() => save.mutate()}>Enregistrer le seuil</button>
      <p className="text-sm font-semibold mt-2">Délégués aux pertes</p>
      {delegates.data && !delegates.data.staff.length && <p className="text-sm text-muted">Aucun employé à désigner.</p>}
      {delegates.data?.staff.map((d) => <label key={d.userId} className="flex items-center gap-3 min-h-11 text-sm"><input type="checkbox" className="size-5" checked={clicked[d.userId] ?? d.delegate} disabled={set.isPending} onChange={(e) => { setClicked((c) => ({ ...c, [d.userId]: e.target.checked })); set.mutate({ userId: d.userId, on: e.target.checked }); }} />{d.name}</label>)}
      {(save.isError || set.isError) && <p className="text-sm text-bad" role="alert">{((save.error ?? set.error) as Error).message}</p>}
    </section>
  );
}
