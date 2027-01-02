/** Mouvements de stock regroupés par document (vente, réception, transfert…) pour l'affichage. Rien n'est modifié ni perdu :
 *  les lignes du même article dans un même document sont additionnées ; un mouvement sans numéro de document reste seul. */
export type GroupableMove = { label: string; ref: string; at: string; qty: number; article: string; productId?: string; variantId?: string; shop?: string; note?: string };
export type MoveGroup<M extends GroupableMove> = { key: string; label: string; ref: string; at: string; lines: M[] };

const DOC_REF = /^[A-Z]{1,5}-/; // « V-20270102-B77FA6 » est un document ; « correction » n'en est pas un

export function groupMoves<M extends GroupableMove>(moves: M[]): MoveGroup<M>[] {
  const groups = new Map<string, MoveGroup<M>>();
  moves.forEach((m, i) => {
    const key = DOC_REF.test(m.ref) ? `${m.shop ?? ""}|${m.label}|${m.ref}` : `#${i}`;
    const g = groups.get(key);
    if (!g) { groups.set(key, { key, label: m.label, ref: m.ref, at: m.at, lines: [{ ...m }] }); return; }
    const line = g.lines.find((l) => l.article === m.article && l.productId === m.productId && l.variantId === m.variantId && l.note === m.note);
    if (line) line.qty = Math.round((line.qty + m.qty) * 1000) / 1000; else g.lines.push({ ...m });
  });
  return [...groups.values()];
}
