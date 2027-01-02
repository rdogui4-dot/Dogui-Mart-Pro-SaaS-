import { describe, expect, it } from "vitest";
import { groupMoves } from "./move-groups";

const m = (article: string, qty: number, ref = "V-20270102-B77FA6", label = "Vente") => ({ article, qty, ref, label, at: "2027-01-02T09:09:00Z" });

describe("mouvements regroupés par document", () => {
  it("une vente : un seul groupe, le même article additionné", () => {
    const g = groupMoves([m("Bière", -5), m("Coca", -1), m("Coca", -1), m("Coca", -1)]);
    expect(g).toHaveLength(1);
    expect(g[0]!.lines.map((l) => [l.article, l.qty])).toEqual([["Bière", -5], ["Coca", -3]]);
  });
  it("deux ventes, un retour et des corrections restent séparés ; les données reçues ne changent pas", () => {
    const rows = [m("Coca", -1), m("Coca", -2, "V-20270102-F888A5"), m("Coca", 1, "V-20270102-B77FA6", "Retour client"), m("Riz", -1, "correction", "Correction"), m("Riz", -1, "correction", "Correction")];
    expect(groupMoves(rows)).toHaveLength(5);
    expect(groupMoves([rows[0]!, rows[0]!])[0]!.lines[0]!.qty).toBe(-2);
    expect(rows[0]!.qty).toBe(-1);
  });
});
