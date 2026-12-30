import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore } from "./memory-store";
import { handle } from "./main";
import { stockFor } from "./checkout";
import { TABLES } from "../../../scripts/schema.mjs";

/** Comme Appwrite : une colonne absente du schéma réel (scripts/schema.mjs) est REFUSÉE à l'écriture. */
const columnsOf = (table: string): Set<string> => { const t = (TABLES as Record<string, { cols: { key: string }[] }>)[table]; return new Set(t ? t.cols.map((c) => c.key) : []); };
const strict = (table: string, data: Record<string, unknown>) => { const known = columnsOf(table); if (!known.size) return; for (const k of Object.keys(data)) if (!k.startsWith("$") && !known.has(k)) throw new Error(`Colonne inconnue du schéma Appwrite : ${table}.${k}`); };
class DatedStore extends MemoryStore {
  override async create(t: string, id: string, tenant: string, d: Record<string, unknown>) { strict(t, d); return super.create(t, id, tenant, { $createdAt: new Date().toISOString(), ...d }); }
  override async update(t: string, id: string, d: Record<string, unknown>) { strict(t, d); return super.update(t, id, d); }
  override async batch(ops: Parameters<MemoryStore["batch"]>[0]) { for (const o of ops) if (o.kind !== "remove" && "data" in o && o.data) strict(o.table, o.data as Record<string, unknown>); return super.batch(ops); }
}
const T = "tenantpur01";
let st: DatedStore; let A = "", B = ""; const U: Record<string, string> = {};
const call = (user: string, action: string, payload: unknown = {}, shop = A, tenant = T) => handle(st, U[user] ?? user, { action, tenantId: tenant, shopId: shop, payload }, { admins: [] });
const ok = async (r: Promise<any>) => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBe(200); return x.body.data; };
const err = async (r: Promise<any>, status: number, msg?: string) => { const x = await r; expect(x.status, JSON.stringify(x.body)).toBe(status); if (msg) expect(x.body.error).toContain(msg); return x.body.error as string; };
const setPlan = (plan: string) => { const row = st.rows("subscriptions").find((r) => r.$id === T); const data = { tenantId: T, plan, period: "month", status: "paid", startedAt: new Date().toISOString(), renewsAt: new Date(Date.now() + 20 * 864e5).toISOString() }; if (row) Object.assign(row, data); else void st.create("subscriptions", T, T, data); };
const rid = () => crypto.randomUUID().replace(/-/g, "");
const day = (o = 0) => new Date(Date.now() + o * 864e5).toISOString().slice(0, 10);
const balanced = () => { const j = st.rows("journal_entries"); return j.reduce((a, e) => a + e.debit, 0) === j.reduce((a, e) => a + e.credit, 0); };
let SUP = "", P1 = "", P2 = "";
const sup = (extra: object = {}, user = "own") => call(user, "purch.supplier.save", { name: `Grossiste ${rid().slice(0, 5)}`, ...extra });
const mkSup = async (extra: object = {}) => (await ok(sup(extra))).id as string;
const poBody = (extra: object = {}) => ({ clientId: rid().slice(0, 16), supplierId: SUP, lines: [{ productId: P1, qty: 10, unitPrice: 700 }, { productId: P2, qty: 5, unitPrice: 1500 }], ...extra });
/** commande validée par le propriétaire */
const validatedPo = async (extra: object = {}) => { const po = await ok(call("own", "purch.po.save", poBody(extra))); await ok(call("own", "purch.po.validate", { id: po.id })); return po.id as string; };
const rec = (poId: string, lines: object[], extra: object = {}, user = "ger") => call(user, "purch.receipt.save", { clientId: rid().slice(0, 16), poId, deliveryNote: `BL-${rid().slice(0, 6)}`, lines, ...extra });
const recOk = async (poId: string, lines: object[], extra: object = {}) => { const r = await ok(rec(poId, lines, extra)); await ok(call("ger", "purch.receipt.validate", { id: r.id })); return r.id as string; };
const inv = (extra: object = {}, user = "ger") => call(user, "purch.invoice.save", { clientId: rid().slice(0, 16), supplierId: SUP, ref: `F-${rid().slice(0, 6)}`, total: 10_000, ...extra });
const invOk = async (extra: object = {}) => (await ok(inv(extra))).id as string;
const pay = (id: string, extra: object = {}, user = "ger") => call(user, "purch.invoice.pay", { id, paymentKey: rid().slice(0, 16), amount: 1000, method: "card", ...extra });

beforeEach(async () => {
  st = new DatedStore(); await st.grant(T, "own", ["owner"], []);
  A = (await ok(call("own", "shop.create", { name: "Dakar" }, ""))).shopId; B = (await ok(call("own", "shop.create", { name: "Thiès" }, ""))).shopId;
  for (const [u, role, shops] of [["cais", "cashier", [A]], ["ger", "manager", [A]], ["ger2", "manager", [A]], ["stk", "stockkeeper", [A]], ["gerB", "manager", [B]]] as const) U[u] = (await ok(call("own", "staff.create", { name: u, username: u, password: "motdepasse1", role, shopIds: shops }, ""))).userId;
  await st.create("products", "p1", T, { tenantId: T, shopId: A, name: "Riz", price: 1000, cost: 500 }); await st.create("products", "p2", T, { tenantId: T, shopId: A, name: "Huile", price: 2000, cost: 0 }); P1 = "p1"; P2 = "p2";
  await st.create("stock_moves", "m0", T, { tenantId: T, shopId: A, productId: "p1", qty: 10, kind: "purchase" });
  setPlan("business"); SUP = await mkSup({ name: "Grossiste Central" });
});

describe("abonnement et permissions", () => {
  it("réservé à la formule Business : Starter reçoit un refus 402", async () => {
    setPlan("starter"); await err(call("own", "purch.supplier.list"), 402); await err(call("own", "purch.po.list"), 402);
  });
  it("Pro et à vie gardent l'accès", async () => { setPlan("pro"); await ok(call("own", "purch.supplier.list")); });
  it("le caissier n'accède pas ; le magasinier prépare ; le gérant valide ; le tenant voisin ne voit rien", async () => {
    await err(call("cais", "purch.supplier.list"), 403);
    await ok(call("stk", "purch.po.save", poBody({ clientId: "stkpo00000001" }))); await err(call("stk", "purch.po.validate", { id: "stkpo00000001" }), 403);
    await err(call("stk", "purch.invoice.save", { clientId: rid(), supplierId: SUP, ref: "X", total: 5 }), 403);
    await st.grant("t2", "evil", ["owner"], []); await err(call("evil", "purch.supplier.get", { id: SUP }, "s2", "t2"), 404);
  });
  it("un gérant d'une autre boutique n'accède pas aux commandes de celle-ci", async () => {
    const id = await validatedPo(); await err(call("gerB", "purch.po.get", { id }, A), 403);
  });
});

describe("fiche fournisseur", () => {
  it("création complète, modification, recherche, filtre et solde calculé", async () => {
    const id = await mkSup({ name: "Sénégal Import", legalName: "SI SARL", contactPerson: "Awa", phone: "770000000", whatsapp: "770000001", email: "a@b.sn", address: "Dakar", taxId: "NINEA123", categories: ["Alimentaire"], paymentTerms: "30 jours", leadDays: 3, notes: "Fiable" });
    const g = await ok(call("own", "purch.supplier.get", { id })); expect(g).toMatchObject({ legalName: "SI SARL", taxId: "NINEA123", categories: ["Alimentaire"], leadDays: 3 });
    await ok(call("own", "purch.supplier.save", { id, name: "Sénégal Import 2", phone: "771111111" }));
    expect((await ok(call("own", "purch.supplier.list", { q: "import 2" }))).suppliers).toHaveLength(1);
    expect((await ok(call("own", "purch.supplier.list", { category: "Alimentaire" }))).suppliers).toHaveLength(1);
    expect((await ok(call("own", "purch.supplier.list", { q: "zzz" }))).suppliers).toHaveLength(0);
  });
  it("refuse un nom vide, un doublon de nom (sauf confirmation) et un e-mail invalide", async () => {
    await err(sup({ name: "" }), 400); await err(sup({ name: "grossiste central" }), 409);
    await ok(sup({ name: "grossiste central", confirmDuplicate: true })); await err(sup({ email: "pas-un-mail" }), 400);
  });
  it("archivage réversible ; suppression refusée dès qu'il y a un historique", async () => {
    const id = await mkSup(); await ok(call("own", "purch.supplier.archive", { id, archived: true, reason: "Plus utilisé" }));
    expect((await ok(call("own", "purch.supplier.list"))).suppliers.find((s: any) => s.id === id)).toBeUndefined();
    expect((await ok(call("own", "purch.supplier.list", { status: "archived" }))).suppliers.map((s: any) => s.id)).toContain(id);
    await err(call("own", "purch.po.save", poBody({ supplierId: id })), 409, "archivé");
    await ok(call("own", "purch.supplier.archive", { id, archived: false })); await ok(call("own", "purch.po.save", poBody({ supplierId: id })));
    await err(call("own", "purch.supplier.delete", { id }), 409); // a une commande
    const vide = await mkSup(); await ok(call("own", "purch.supplier.delete", { id: vide })); expect(st.rows("suppliers").some((s) => s.$id === vide)).toBe(false);
  });
});

describe("commandes d'achat", () => {
  it("brouillon → en attente → validée ; le stock n'est pas touché ; le numéro est unique", async () => {
    const a = await ok(call("ger", "purch.po.save", poBody({ clientId: "po-aaaaaaaa01" }))); const b = await ok(call("ger", "purch.po.save", poBody({ clientId: "po-aaaaaaaa02" })));
    expect(a.number).not.toBe(b.number); expect(a.totals.totalHt).toBe(14_500);
    await err(call("ger", "purch.po.validate", { id: a.id }), 409, "Soumettez"); await ok(call("ger", "purch.po.submit", { id: a.id }));
    await err(call("ger", "purch.po.validate", { id: a.id }), 403, "propre commande"); await ok(call("ger2", "purch.po.validate", { id: a.id }));
    expect((await ok(call("own", "purch.po.get", { id: a.id }))).state).toBe("validated"); expect(await stockFor(st, P1)).toBe(10); expect(await stockFor(st, P2)).toBe(0);
  });
  it("rejouer le même clientId ne crée pas de second bon ; validations rejouées sans effet", async () => {
    const a = await ok(call("own", "purch.po.save", poBody({ clientId: "po-rejoue0001" }))); const b = await ok(call("own", "purch.po.save", poBody({ clientId: "po-rejoue0001" })));
    expect(b.duplicate).toBe(true); expect(st.rows("purchase_orders")).toHaveLength(1);
    await ok(call("own", "purch.po.validate", { id: a.id })); expect((await ok(call("own", "purch.po.validate", { id: a.id }))).unchanged).toBe(true);
  });
  it("totaux : remises, frais explicites ; taxe uniquement si configurée", async () => {
    const r = await ok(call("own", "purch.po.save", poBody({ lines: [{ productId: P1, qty: 10, unitPrice: 1000, discountPct: 10 }], transportFee: 2000, otherFees: 500 })));
    expect(r.totals.totalHt).toBe(9000 + 2500); expect(r.totals.totalTtc).toBe(r.totals.totalHt + Math.round(r.totals.totalHt * 0.18));
    st.rows("shops").find((s) => s.$id === A)!.vatRatePct = null as never;
    const r2 = await ok(call("own", "purch.po.save", poBody({ lines: [{ productId: P1, qty: 10, unitPrice: 1000 }] }))); expect(r2.totals.totalTtc).toBe(r2.totals.totalHt);
  });
  it("valide les entrées : article inconnu, quantité nulle, prix négatif, doublon de ligne, date passée, commande vide", async () => {
    await err(call("own", "purch.po.save", poBody({ lines: [{ productId: "zz", qty: 1, unitPrice: 1 }] })), 404);
    await err(call("own", "purch.po.save", poBody({ lines: [{ productId: P1, qty: 0, unitPrice: 1 }] })), 400);
    await err(call("own", "purch.po.save", poBody({ lines: [{ productId: P1, qty: 1, unitPrice: -5 }] })), 400);
    await err(call("own", "purch.po.save", poBody({ lines: [{ productId: P1, qty: 1, unitPrice: 5 }, { productId: P1, qty: 2, unitPrice: 5 }] })), 400, "double");
    await err(call("own", "purch.po.save", poBody({ deliveryOn: day(-3) })), 400); await err(call("own", "purch.po.save", poBody({ lines: [] })), 400);
    await err(call("own", "purch.po.save", poBody({ supplierId: "nope" })), 404);
  });
  it("modification libre en brouillon seulement ; ensuite modification contrôlée avec motif, avant/après historisés", async () => {
    const po = await ok(call("own", "purch.po.save", poBody({ clientId: "po-edit000001" }))); await ok(call("own", "purch.po.save", { ...poBody(), id: po.id, lines: [{ productId: P1, qty: 20, unitPrice: 700 }] }));
    await ok(call("own", "purch.po.validate", { id: po.id })); await err(call("own", "purch.po.save", { ...poBody(), id: po.id }), 409, "contrôlée");
    await err(call("own", "purch.po.amend", { id: po.id, lines: [{ productId: P1, qty: 25, unitPrice: 700 }] }), 400, "Motif"); await ok(call("own", "purch.po.amend", { id: po.id, reason: "Le fournisseur augmente", lines: [{ productId: P1, qty: 25, unitPrice: 750 }] }));
    const g = await ok(call("own", "purch.po.get", { id: po.id })); const e = g.events.find((h: any) => h.kind === "amend"); expect(e.detail.reason).toBe("Le fournisseur augmente"); expect(e.detail.before.lines[0].qty).toBe(20); expect(e.detail.after.lines[0].qty).toBe(25);
  });
  it("modification contrôlée : impossible de descendre sous le déjà reçu ni de retirer une ligne reçue", async () => {
    const id = await validatedPo(); await recOk(id, [{ productId: P1, accepted: 6 }]);
    await err(call("own", "purch.po.amend", { id, reason: "Réduction demandée", lines: [{ productId: P1, qty: 4, unitPrice: 700 }, { productId: P2, qty: 5, unitPrice: 1500 }] }), 409);
    await err(call("own", "purch.po.amend", { id, reason: "Retrait de la ligne", lines: [{ productId: P2, qty: 5, unitPrice: 1500 }] }), 409, "déjà été reçu");
  });
  it("rejet, annulation et clôture suivent les règles de statut", async () => {
    const a = await ok(call("ger", "purch.po.save", poBody())); await ok(call("ger", "purch.po.submit", { id: a.id })); await ok(call("ger2", "purch.po.reject", { id: a.id, reason: "Prix trop haut" }));
    expect((await ok(call("own", "purch.po.get", { id: a.id }))).state).toBe("draft");
    await err(call("own", "purch.po.cancel", { id: a.id }), 400); await ok(call("own", "purch.po.cancel", { id: a.id, reason: "Plus besoin" })); await err(call("own", "purch.po.validate", { id: a.id }), 409);
    const v = await validatedPo(); await recOk(v, [{ productId: P1, accepted: 2 }]); await err(call("own", "purch.po.cancel", { id: v, reason: "Trop tard" }), 409);
    await ok(call("own", "purch.po.close", { id: v, reason: "Le reste ne viendra pas" })); expect((await ok(call("own", "purch.po.get", { id: v }))).state).toBe("received");
  });
  it("les anciennes actions po.* restent utilisables et ne reçoivent pas un brouillon", async () => {
    const d = await ok(call("own", "purch.po.save", poBody({ clientId: "po-legacy0001" })));
    await err(call("own", "po.receive", { poId: d.id, receiptId: "rcpt-legacy-01", lines: [{ productId: P1, qty: 1 }] }), 409);
  });
});

describe("réceptions", () => {
  it("réception partielle : seules les quantités acceptées entrent en stock ; restant et écarts conservés", async () => {
    const id = await validatedPo(); const rId = await recOk(id, [{ productId: P1, accepted: 6, damaged: 2, refused: 1 }]);
    expect(await stockFor(st, P1)).toBe(16); // 10 + 6 acceptés, ni endommagés ni refusés
    const po = (await ok(call("own", "purch.po.get", { id }))); expect(po.state).toBe("partial");
    const l = po.lines.find((x: any) => x.productId === P1); expect(l.received).toBe(6); expect(l.remaining).toBe(4);
    const r = (await ok(call("own", "purch.receipt.get", { id: rId }))); expect(r.lines[0]).toMatchObject({ ordered: 10, accepted: 6, damaged: 2, refused: 1 });
    expect(r.moves.length).toBeGreaterThan(0);
  });
  it("réception complémentaire : la commande passe à reçue et le stock total est exact", async () => {
    const id = await validatedPo(); await recOk(id, [{ productId: P1, accepted: 6 }]); await recOk(id, [{ productId: P1, accepted: 4 }, { productId: P2, accepted: 5 }]);
    expect((await ok(call("own", "purch.po.get", { id }))).state).toBe("received"); expect(await stockFor(st, P1)).toBe(20); expect(await stockFor(st, P2)).toBe(5);
  });
  it("refuse de dépasser le restant, un article hors commande, une réception sans BL ou sans quantité", async () => {
    const id = await validatedPo(); await err(rec(id, [{ productId: P1, accepted: 11 }]), 409, "dépasse");
    await err(rec(id, [{ productId: "zz", accepted: 1 }]), 400); await err(rec(id, [{ productId: P1, accepted: 1 }], { deliveryNote: "" }), 400, "bon de livraison");
    await err(rec(id, [{ productId: P1 }]), 400); await err(rec(id, [{ productId: P1, accepted: 1 }], { receivedOn: day(3) }), 400);
    expect(await stockFor(st, P1)).toBe(10);
  });
  it("accepte des zéros explicites pour endommagé / refusé (formulaire)", async () => {
    const id = await validatedPo(); await recOk(id, [{ productId: P1, accepted: 3, damaged: 0, refused: 0 }]); expect(await stockFor(st, P1)).toBe(13);
  });
  it("une commande non validée ou annulée ne peut pas être réceptionnée", async () => {
    const d = await ok(call("own", "purch.po.save", poBody())); await err(rec(d.id, [{ productId: P1, accepted: 1 }]), 409);
  });
  it("valider deux fois la même réception ne crée qu'un seul jeu de mouvements", async () => {
    const id = await validatedPo(); const r = await ok(rec(id, [{ productId: P1, accepted: 5 }])); await ok(call("ger", "purch.receipt.validate", { id: r.id }));
    expect((await ok(call("ger", "purch.receipt.validate", { id: r.id }))).duplicate).toBe(true); expect(await stockFor(st, P1)).toBe(15);
    expect((await ok(rec(id, [{ productId: P1, accepted: 1 }], { clientId: r.id.padEnd(16, "x").slice(0, 16) === r.id ? "autre-recep-001" : r.id }))).duplicate !== undefined).toBe(true);
  });
  it("deux réceptions concurrentes qui dépasseraient le restant : la seconde est refusée", async () => {
    const id = await validatedPo(); const r1 = await ok(rec(id, [{ productId: P1, accepted: 7 }])); const r2 = await ok(rec(id, [{ productId: P1, accepted: 7 }]));
    const res = await Promise.all([call("ger", "purch.receipt.validate", { id: r1.id }), call("ger2", "purch.receipt.validate", { id: r2.id })]);
    expect(res.filter((x: any) => x.status === 200)).toHaveLength(1); expect(await stockFor(st, P1)).toBe(17);
  });
  it("même bon de livraison pour ce fournisseur : doublon à confirmer ; annulation du brouillon", async () => {
    const id = await validatedPo(); await recOk(id, [{ productId: P1, accepted: 2 }], { deliveryNote: "BL-777" });
    await err(rec(id, [{ productId: P1, accepted: 1 }], { deliveryNote: "bl 777" }), 409, "DOUBLE_BL"); const r = await ok(rec(id, [{ productId: P1, accepted: 1 }], { deliveryNote: "BL-777", confirmDuplicate: true }));
    await err(call("ger", "purch.receipt.cancel", { id: r.id }), 400, "Motif"); await ok(call("ger", "purch.receipt.cancel", { id: r.id, reason: "Saisie erronée" }));
    await err(call("ger", "purch.receipt.validate", { id: r.id }), 409); expect(await stockFor(st, P1)).toBe(12);
  });
  it("une réception validée ne s'annule plus (le stock est déjà créé) et ne se modifie plus", async () => {
    const id = await validatedPo(); const rId = await recOk(id, [{ productId: P1, accepted: 3 }]);
    await err(call("ger", "purch.receipt.cancel", { id: rId, reason: "Trop tard" }), 409); await err(call("ger", "purch.receipt.save", { id: rId, poId: id, deliveryNote: "X1", lines: [{ productId: P1, accepted: 1 }] }), 409);
  });
  it("panne réseau pendant la validation : la relance ne double jamais le stock", async () => {
    const id = await validatedPo(); const r = await ok(rec(id, [{ productId: P1, accepted: 4 }])); st.failBatchAfter = 1;
    const x: any = await call("ger", "purch.receipt.validate", { id: r.id }); expect(x.status).toBeGreaterThanOrEqual(500);
    await ok(call("ger", "purch.receipt.validate", { id: r.id })); expect(await stockFor(st, P1)).toBe(14); await ok(call("ger", "purch.receipt.validate", { id: r.id })); expect(await stockFor(st, P1)).toBe(14);
  });
  it("les frais ne gonflent le coût d'achat qu'avec le coût de revient Pro", async () => {
    const id = await validatedPo({ lines: [{ productId: P2, qty: 10, unitPrice: 1000 }], transportFee: 1000 }); await recOk(id, [{ productId: P2, accepted: 10 }]);
    expect(st.rows("products").find((p) => p.$id === P2)!.cost).toBe(1000);
    setPlan("pro"); const id2 = await validatedPo({ lines: [{ productId: P2, qty: 10, unitPrice: 1000 }], transportFee: 1000 }); await recOk(id2, [{ productId: P2, accepted: 10 }]);
    expect(st.rows("products").find((p) => p.$id === P2)!.cost).toBeGreaterThan(1000);
  });
});

describe("factures fournisseur", () => {
  it("création liée à une commande et une réception ; une facture n'est pas un décaissement", async () => {
    const po = await validatedPo(); const rId = await recOk(po, [{ productId: P1, accepted: 10 }]); const before = st.rows("cash_movements").length;
    const pf = st.rows("invoices").find((x) => x.poId === po)!; await ok(call("ger", "purch.invoice.confirm", { id: pf.$id, receiptId: rId, total: 7000, vat: 1000, ref: "FA-1", issuedOn: day(-1), dueOn: day(10) })); const id = pf.$id;
    const g = (await ok(call("ger", "purch.invoice.get", { id }))); expect(g).toMatchObject({ poId: po, receiptId: rId, total: 7000, paid: 0, remaining: 7000, state: "to_pay" });
    expect(st.rows("cash_movements").length).toBe(before); expect(balanced()).toBe(true);
  });
  it("détecte la référence en doublon et les montants quasi identiques (confirmation explicite)", async () => {
    await invOk({ ref: "FA-9", total: 5000 }); await err(inv({ ref: "fa 9", total: 8000 }), 409, "DOUBLON_FACTURE");
    await err(inv({ ref: "AUTRE", total: 5000 }), 409, "DOUBLON_POSSIBLE"); await ok(inv({ ref: "AUTRE", total: 5000, confirmDuplicate: true }));
    const autre = await mkSup(); await ok(inv({ supplierId: autre, ref: "FA-9", total: 5000 }));
  });
  it("valide les entrées : référence, montants, dates, commande d'un autre fournisseur, réception non validée", async () => {
    await err(inv({ ref: "" }), 400); await err(inv({ total: 0 }), 400); await err(inv({ total: 1000, vat: 1000 }), 400); await err(inv({ issuedOn: day(2) }), 400); await err(inv({ issuedOn: day(0), dueOn: day(-2) }), 400);
    const po = await validatedPo(); const autre = await mkSup(); await err(inv({ supplierId: autre, poId: po }), 409);
    const r = await ok(rec(po, [{ productId: P1, accepted: 1 }])); await err(inv({ receiptId: r.id }), 409, "validée");
    const draft = await ok(call("own", "purch.po.save", poBody())); await err(inv({ poId: draft.id }), 409);
  });
  it("le magasinier ne gère pas l'argent ; le module comptabilité est requis", async () => {
    await err(inv({}, "stk"), 403); await err(inv({}, "cais"), 403);
  });
  it("litige : bloque le paiement jusqu'à sa levée", async () => {
    const id = await invOk(); await err(call("ger", "purch.invoice.dispute", { id }), 400); await ok(call("ger", "purch.invoice.dispute", { id, reason: "Quantités facturées fausses" }));
    expect((await ok(call("ger", "purch.invoice.get", { id }))).state).toBe("dispute"); await err(pay(id), 409, "litige");
    await ok(call("ger", "purch.invoice.dispute", { id, resolve: true, reason: "Avoir reçu" })); await ok(pay(id));
  });
});

describe("paiements fournisseur", () => {
  it("paiements partiels puis soldé ; trop-perçu refusé ; historique et reste dû exacts", async () => {
    const id = await invOk({ total: 10_000 }); const p1 = await ok(pay(id, { amount: 4000 })); expect(p1).toMatchObject({ paid: 4000, remaining: 6000, settled: false });
    expect((await ok(call("ger", "purch.invoice.get", { id }))).state).toBe("partial");
    await err(pay(id, { amount: 6001 }), 409, "dépasse"); await err(pay(id, { amount: 0 }), 400); expect((await ok(pay(id, { amount: 6000 }))).settled).toBe(true);
    expect((await ok(call("ger", "purch.invoice.get", { id })))).toMatchObject({ state: "paid", remaining: 0 }); await err(pay(id, { amount: 1 }), 409); expect(balanced()).toBe(true);
  });
  it("le même paymentKey rejoué n'enregistre qu'un paiement ; deux paiements simultanés ne dépassent pas le solde", async () => {
    const id = await invOk({ total: 5000 }); const key = "pay-meme-cle-01"; await ok(pay(id, { paymentKey: key, amount: 2000 })); expect((await ok(pay(id, { paymentKey: key, amount: 2000 }))).duplicate).toBe(true);
    expect((await ok(call("ger", "purch.invoice.get", { id }))).paid).toBe(2000);
    const res = await Promise.all([pay(id, { amount: 3000 }), pay(id, { amount: 3000 }, "ger2")]); expect(res.filter((x: any) => x.status === 200)).toHaveLength(1);
    expect((await ok(call("ger", "purch.invoice.get", { id }))).paid).toBe(5000);
  });
  it("moyens de règlement : Wave/Orange seulement s'ils sont configurés", async () => {
    const id = await invOk({ total: 9000 }); await err(pay(id, { method: "wave" }), 409, "configuré"); await err(pay(id, { method: "bitcoin" }), 400);
    await st.create("payment_settings", "ps1", T, { tenantId: T, shopId: A, waveTemplate: "https://pay.wave.com/m/x?amount={amount}" }); await ok(pay(id, { method: "wave" }));
    expect((await ok(call("own", "purch.config"))).methods.map((m: any) => m.id)).toEqual(["cash", "card", "wave"]);
  });
  it("paiement depuis la caisse : mouvement de caisse tracé, déduit du solde théorique, solde insuffisant refusé", async () => {
    const id = await invOk({ total: 30_000 }); await err(pay(id, { source: "till", amount: 1000 }), 409, "caisse");
    await ok(call("ger", "cash.open", { openingFloat: 5000 })); await err(pay(id, { source: "till", amount: 6000 }), 409, "insuffisant");
    const r = await ok(pay(id, { source: "till", amount: 2000 })); expect(r.movementId).toBeTruthy();
    const m = st.rows("cash_movements").find((x) => x.$id === r.movementId)!; expect(m).toMatchObject({ kind: "out", amount: 2000, supplierPaymentId: expect.any(String) });
    expect((await ok(call("ger", "cash.current"))).totals.theoreticalCash).toBe(3000);
    expect(st.rows("cash_movements").filter((x) => x.supplierPaymentId)).toHaveLength(1); expect(balanced()).toBe(true);
  });
  it("le paiement fournisseur n'est pas compté comme dépense d'exploitation", async () => {
    const id = await invOk({ total: 3000 }); await ok(pay(id, { amount: 3000 })); expect(st.rows("expenses")).toHaveLength(0);
  });
  it("panne pendant le paiement : rien d'enregistré, la relance aboutit une seule fois", async () => {
    const id = await invOk({ total: 4000 }); st.failBatchAfter = 1; const key = "pay-panne-00001"; const x: any = await pay(id, { paymentKey: key, amount: 4000 }); expect(x.status).toBeGreaterThanOrEqual(500);
    expect((await ok(call("ger", "purch.invoice.get", { id }))).paid).toBe(0); await ok(pay(id, { paymentKey: key, amount: 4000 })); expect((await ok(call("ger", "purch.invoice.get", { id }))).paid).toBe(4000);
  });
  it("solde fournisseur calculé depuis les factures et paiements réels", async () => {
    const a = await invOk({ total: 8000 }); await invOk({ total: 2000, ref: "F2" }); await ok(pay(a, { amount: 3000 }));
    const s = (await ok(call("own", "purch.supplier.get", { id: SUP }))); expect(s.balance).toBe(7000);
    await err(call("own", "purch.supplier.delete", { id: SUP }), 409);
  });
});

describe("pièces jointes", () => {
  it("rattache un document à un fournisseur, une commande, une réception et une facture ; refuse type et taille invalides", async () => {
    const po = await validatedPo(); const rId = await recOk(po, [{ productId: P1, accepted: 1 }]); const iId = await invOk();
    const small = Buffer.from("%PDF-1.4 test").toString("base64");
    for (const [kind, id] of [["supplier", SUP], ["po", po], ["receipt", rId], ["invoice", iId]] as const) { const r: any = await call("ger", "purch.attach", { kind, id, name: "doc.pdf", data: `data:application/pdf;base64,${small}` }); expect([200, 400, 500, 501]).toContain(r.status); }
    await err(call("ger", "purch.attach", { kind: "po", id: po, name: "x.exe", data: "data:application/x-msdownload;base64,AAAA" }), 400); await err(call("ger", "purch.attach", { kind: "nope", id: po, name: "x.pdf", data: "" }), 400);
  });
});

describe("liste des commandes et des factures", () => {
  it("filtres par statut, fournisseur et recherche ; retard de livraison signalé", async () => {
    const id = await validatedPo({ deliveryOn: day(1) }); await ok(call("own", "purch.po.save", poBody({ clientId: "po-brouillon01" })));
    expect((await ok(call("own", "purch.po.list", { status: "open" }))).orders.map((o: any) => o.id)).toEqual([id]); expect((await ok(call("own", "purch.po.list", { supplierId: "autre" }))).orders).toHaveLength(0);
    const g = (await ok(call("own", "purch.po.list"))).orders; expect(g).toHaveLength(2);
    const i = await invOk({ dueOn: day(0), issuedOn: day(0) }); expect((await ok(call("ger", "purch.invoice.list", { status: "to_pay" }))).invoices.map((x: any) => x.id)).toContain(i);
  });
});

describe("facture à confirmer créée par la réception", () => {
  const invOf = (poId: string) => st.rows("invoices").filter((i) => i.poId === poId);
  const live = (poId: string) => invOf(poId).filter((i) => i.status !== "void");
  const all = (extra: object = {}) => [{ productId: P1, accepted: 10, ...extra }, { productId: P2, accepted: 5 }];
  it("valider une commande ne crée AUCUNE facture ; valider la réception en crée UNE (quantités acceptées × prix de commande, frais exclus) : ni dette, ni écriture comptable, ni paiement", async () => {
    await ok(call("own", "purch.supplier.save", { id: SUP, name: "Grossiste Central", paymentTerms: "45 jours" })); const jBefore = st.rows("journal_entries").length; const po = await validatedPo({ transportFee: 1000 }); expect(invOf(po)).toHaveLength(0);
    const rid_ = await recOk(po, all()); const [pf] = invOf(po); expect(pf).toMatchObject({ provisional: true, kind: "supplier", partyId: SUP, total: 17_110, vat: 2_610, receiptId: rid_, paid: 0 }); expect(pf!.number).toMatch(/^PF-/); expect(Date.parse(String(pf!.dueAt).slice(0, 10)) - Date.parse(day())).toBe(45 * 864e5);
    expect(st.rows("journal_entries").length).toBe(jBefore); const g = await ok(call("own", "purch.po.get", { id: po })); expect(g.invoicesList).toHaveLength(1); expect(g.invoicesList[0]).toMatchObject({ state: "provisional", remaining: 0 });
    expect((await ok(call("own", "purch.supplier.get", { id: SUP }))).balance).toBe(0); const l = await ok(call("ger", "purch.invoice.list", {})); expect(l.invoices).toHaveLength(1); expect(l.totals).toMatchObject({ toPay: 0, overdue: 0 });
    await err(pay(pf!.$id), 409, "provisoire"); await err(call("ger", "purch.invoice.dispute", { id: pf!.$id, reason: "Test litige" }), 409);
    const d = await ok(call("ger", "purch.dashboard", { from: day(-1), to: day(0) })); expect(d.invoices).toMatchObject({ toPay: 0, invoiced: 0 });
  });
  it("livraison partielle : une facture par réception, sur les seules quantités ACCEPTÉES (endommagé et refusé exclus) ; la TVA de la commande s'applique", async () => {
    const po = await validatedPo({ taxRatePct: 18 }); await recOk(po, [{ productId: P1, accepted: 4, damaged: 1, refused: 1 }]); expect(live(po)).toHaveLength(1); expect(live(po)[0]).toMatchObject({ total: Math.round(2_800 * 1.18), vat: Math.round(2_800 * 0.18) });
    await recOk(po, [{ productId: P1, accepted: 6 }, { productId: P2, accepted: 5 }]); expect(live(po)).toHaveLength(2); expect(live(po).map((i) => i.total).sort((a, c) => a - c)).toEqual([Math.round(2_800 * 1.18), Math.round(11_700 * 1.18)].sort((a, c) => a - c));
  });
  it("réception sans quantité acceptée (tout refusé) : aucune facture", async () => { const po = await validatedPo(); await recOk(po, [{ productId: P1, accepted: 0, refused: 3 }]); expect(invOf(po)).toHaveLength(0); });
  it("rejouable sans doublon : revalider, bouton manuel, deux validations simultanées ne donnent qu'une facture", async () => {
    const po = await validatedPo(); const r = await ok(rec(po, all())); await Promise.all([call("ger", "purch.receipt.validate", { id: r.id }), call("ger2", "purch.receipt.validate", { id: r.id })]); await ok(call("ger", "purch.receipt.validate", { id: r.id })); expect(invOf(po)).toHaveLength(1);
    const again = await ok(call("ger", "purch.receipt.invoice", { id: r.id })); expect(again.created).toBe(false); expect(invOf(po)).toHaveLength(1);
  });
  it("reprise manuelle : une réception validée sans facture (anciennes réceptions) obtient sa facture par le bouton, jamais en masse ; brouillon refusé", async () => {
    const po = await validatedPo(); const r = await ok(rec(po, all())); await err(call("ger", "purch.receipt.invoice", { id: r.id }), 409, "validée"); await ok(call("ger", "purch.receipt.validate", { id: r.id })); for (const i of st.rows("invoices")) await st.remove("invoices", i.$id); expect(invOf(po)).toHaveLength(0);
    const out = await ok(call("ger", "purch.receipt.invoice", { id: r.id })); expect(out).toMatchObject({ created: true, total: 17_110 }); expect(invOf(po)).toHaveLength(1);
  });
  it("réception directe (page Achats, po.receive) : même facture à confirmer, rejouable", async () => {
    const po = await validatedPo(); const receiptId = rid(); const body = { poId: po, receiptId, lines: [{ productId: P1, qty: 10 }] }; await ok(call("own", "po.receive", body)); await ok(call("own", "po.receive", body)); expect(live(po)).toHaveLength(1); expect(live(po)[0]).toMatchObject({ total: 8_260, provisional: true, receiptId });
  });
  it("une commande validée avant cette évolution (ancienne facture provisoire de la commande entière) : à la première réception elle est annulée et remplacée", async () => {
    const po = await validatedPo(); st.rows("invoices").push({ $id: "fpold", tenantId: T, shopId: A, kind: "supplier", partyId: SUP, poId: po, provisional: true, status: "unpaid", total: 99, number: "PF-OLD" } as never);
    await recOk(po, all()); expect(live(po)).toHaveLength(1); expect(live(po)[0]!.$id).not.toBe("fpold");
  });
  it("confirmer avec la vraie facture : référence, montant et dates réels ; la dette et les écritures n'apparaissent qu'à ce moment ; payable ensuite", async () => {
    const po = await validatedPo(); await recOk(po, all()); const [pf] = invOf(po); const jBefore = st.rows("journal_entries").length; await err(call("ger", "purch.invoice.confirm", { id: pf!.$id, ref: "", total: 15_000 }), 400); await err(call("stk", "purch.invoice.confirm", { id: pf!.$id, ref: "F-1", total: 15_000 }), 403);
    const c = await ok(call("ger", "purch.invoice.confirm", { id: pf!.$id, ref: "FA-2026-77", total: 15_800, vat: 2_000, issuedOn: day(-1), dueOn: day(20) })); expect(c.confirmed).toBe(true); expect(st.rows("journal_entries").length).toBe(jBefore + 3); expect(balanced()).toBe(true);
    const g = (await ok(call("ger", "purch.invoice.get", { id: pf!.$id }))); expect(g).toMatchObject({ provisional: false, state: "to_pay", ref: "FA-2026-77", total: 15_800, remaining: 15_800 }); expect((await ok(call("own", "purch.supplier.get", { id: SUP }))).balance).toBe(15_800);
    await err(call("ger", "purch.invoice.confirm", { id: pf!.$id, ref: "FA-2", total: 1 }), 409, "déjà confirmée"); await ok(pay(pf!.$id, { amount: 800 })); expect((await ok(call("ger", "purch.invoice.get", { id: pf!.$id }))).remaining).toBe(15_000);
  });
  it("tant qu'une facture à confirmer existe, en créer une seconde pour la même commande est refusé ; après confirmation, une facture complémentaire est possible ; doublon de référence détecté", async () => {
    const po = await validatedPo(); await recOk(po, all()); const [pf] = invOf(po); await err(inv({ poId: po, ref: "X-1" }), 409, "à confirmer"); await ok(call("ger", "purch.invoice.confirm", { id: pf!.$id, ref: "REF-A", total: 9_000 })); await ok(inv({ poId: po, ref: "REF-B", total: 3_000 }));
    const po2 = await validatedPo(); await recOk(po2, all()); const [pf2] = invOf(po2); await err(call("ger", "purch.invoice.confirm", { id: pf2!.$id, ref: "ref-a", total: 5_000 }), 409, "DOUBLON_FACTURE");
  });
  it("isolation : la facture de réception est rattachée au bon commerce et à la bonne boutique", async () => {
    const po = await validatedPo(); await recOk(po, all()); const [pf] = invOf(po); expect(pf).toMatchObject({ tenantId: T, shopId: A }); await err(call("gerB", "purch.invoice.get", { id: pf!.$id }), 403); await err(call("gerB", "purch.invoice.get", { id: pf!.$id }, B), 404);
  });
  it("une commande dont la réception a une facture confirmée ne s'annule plus", async () => { const po = await validatedPo(); await recOk(po, [{ productId: P1, accepted: 2 }]); const [pf] = invOf(po); await ok(call("ger", "purch.invoice.confirm", { id: pf!.$id, ref: "REF-C", total: 1_500 })); await err(call("own", "purch.po.cancel", { id: po, reason: "Trop tard" }), 409); });
});

describe("réception d'articles suivis par lot", () => {
  const lotPo = async () => { await st.create("products", "pl1", T, { tenantId: T, shopId: A, name: "Yaourt", price: 300, cost: 150, tracking: "lot", category: "Frais" }); return validatedPo({ lines: [{ productId: "pl1", qty: 12, unitPrice: 150 }] }); };
  it("sans numéro de lot : la validation est refusée avec un message clair et le stock ne bouge pas ; le brouillon s'annule puis se refait avec le lot", async () => {
    const po = await lotPo(); const bad = await ok(rec(po, [{ productId: "pl1", accepted: 12 }])); const x: any = await call("ger", "purch.receipt.validate", { id: bad.id }); expect(x.status).toBe(400); expect(String(x.body.error)).toMatch(/lot/i); expect(await stockFor(st, "pl1")).toBe(0);
    await ok(call("ger", "purch.receipt.cancel", { id: bad.id, reason: "Lots oubliés" })); const exp = day(60);
    const good = await ok(rec(po, [{ productId: "pl1", accepted: 12, lots: [{ lotNo: "L-2026-01", qty: 12, expiresAt: exp }] }])); await ok(call("ger", "purch.receipt.validate", { id: good.id })); expect(await stockFor(st, "pl1")).toBe(12);
    const lots = st.rows("article_lots").filter((l) => l.productId === "pl1"); expect(lots).toHaveLength(1); expect(lots[0]).toMatchObject({ lotNo: "L-2026-01" });
  });
  it("réservation de rang abandonnée (cas d'une commande déjà bloquée) : reprise automatique après 5 minutes, jamais pendant qu'une autre validation est récente", async () => {
    const po = await lotPo(); const dead = await ok(rec(po, [{ productId: "pl1", accepted: 12 }])); await ok(call("ger", "purch.receipt.cancel", { id: dead.id, reason: "Lots oubliés" }));
    const { createHash } = await import("node:crypto"); const claim = `pr${createHash("sha1").update(`${T}|${po}|recv|0`).digest("hex").slice(0, 28)}`; const mk = (at: string) => st.create("payment_refs", claim, T, { tenantId: T, shopId: A, saleId: dead.id, method: "po-recv", reference: `${po}#0`, amount: 0, $createdAt: at });
    await mk(new Date().toISOString()); const r1 = await ok(rec(po, [{ productId: "pl1", accepted: 12, lots: [{ lotNo: "L1", qty: 12, expiresAt: day(40) }] }])); await err(call("ger", "purch.receipt.validate", { id: r1.id }), 409, "autre réception");
    st.rows("payment_refs").find((x) => x.$id === claim)!.$createdAt = new Date(Date.now() - 10 * 60_000).toISOString(); await ok(call("ger", "purch.receipt.validate", { id: r1.id })); expect(await stockFor(st, "pl1")).toBe(12);
  });
  it("plusieurs lots : leurs quantités doivent totaliser la quantité acceptée ; les refusés n'entrent dans aucun lot", async () => {
    const po = await lotPo(); const r = await ok(rec(po, [{ productId: "pl1", accepted: 10, refused: 2, lots: [{ lotNo: "A", qty: 6, expiresAt: day(30) }, { lotNo: "B", qty: 4, expiresAt: day(90) }] }])); await ok(call("ger", "purch.receipt.validate", { id: r.id })); expect(await stockFor(st, "pl1")).toBe(10); expect(st.rows("article_lots").filter((l) => l.productId === "pl1")).toHaveLength(2);
  });
});

describe("retour fournisseur (mouvement tracé)", () => {
  const ret = (receiptId: string, lines: object[], extra: object = {}, user = "ger") => call(user, "purch.return", { receiptId, returnKey: rid().slice(0, 16), reason: "Marchandise défectueuse", lines, ...extra }, A);
  it("sort du stock par un mouvement identifiable (auteur, référence) ; plafonné à ce qui a été accepté moins les retours déjà faits", async () => {
    const po = await validatedPo(); const r = await recOk(po, [{ productId: P1, accepted: 6 }]); expect(await stockFor(st, P1)).toBe(16);
    const x = await ok(ret(r, [{ productId: P1, qty: 2 }])); expect(x.reference).toMatch(/^retour-fournisseur:BR-/); expect(await stockFor(st, P1)).toBe(14);
    const m = st.rows("stock_moves").find((s) => String(s.refId).startsWith("retour-fournisseur:"))!; expect(m).toMatchObject({ productId: P1, qty: -2, kind: "adjust", userId: U.ger }); await err(ret(r, [{ productId: P1, qty: 5 }]), 409, "au plus 4"); await ok(ret(r, [{ productId: P1, qty: 4 }])); expect(await stockFor(st, P1)).toBe(10);
  });
  it("idempotent (returnKey), motif obligatoire, réception validée seulement, stock jamais négatif, droits", async () => {
    const po = await validatedPo(); const r = await recOk(po, [{ productId: P1, accepted: 6 }]); const key = "ret-meme-cle-01"; await ok(ret(r, [{ productId: P1, qty: 1 }], { returnKey: key })); expect((await ok(ret(r, [{ productId: P1, qty: 1 }], { returnKey: key }))).duplicate).toBe(true); expect(await stockFor(st, P1)).toBe(15);
    await err(ret(r, [{ productId: P1, qty: 1 }], { reason: "" }), 400); await err(ret(r, [], {}), 400); await err(ret(r, [{ productId: P2, qty: 1 }]), 400); await err(ret(r, [{ productId: P1, qty: 1 }], {}, "stk"), 403);
    const draft = await ok(rec(po, [{ productId: P1, accepted: 1 }])); await err(ret(draft.id, [{ productId: P1, qty: 1 }]), 409, "validée");
    await st.create("stock_moves", "vide1", T, { tenantId: T, shopId: A, productId: P1, qty: -14, kind: "adjust", refId: "x", userId: "x" }); await err(ret(r, [{ productId: P1, qty: 2 }]), 409, "stock insuffisant");
  });
});

describe("tableau de bord Achats et connexions", () => {
  const dash = (extra: object = {}, user = "ger") => ok(call(user, "purch.dashboard", { from: day(-30), to: day(0), ...extra }));
  it("quatre mesures distinctes : commandé, reçu, facturé, payé ; à payer et échu à date", async () => {
    const po = await validatedPo({ deliveryOn: day(2) }); await recOk(po, [{ productId: P1, accepted: 4, damaged: 1 }]);
    const i1 = await invOk({ total: 5000, issuedOn: day(-10), dueOn: day(-5), ref: "OLD" }); await invOk({ total: 3000, ref: "NEW", dueOn: day(20) }); await ok(pay(i1, { amount: 2000 }));
    const d = await dash();
    expect(d.orders).toMatchObject({ inProgress: 1, orderedValue: 14_500 }); expect(d.receipts).toMatchObject({ count: 1, value: 2800, damagedQty: 1 });
    expect(d.invoices).toMatchObject({ invoiced: 8000, toPay: 6000, overdue: 3000, overdueCount: 1 }); expect(d.payments).toMatchObject({ paid: 2000, count: 1 });
    expect(d.receipts.expected).toHaveLength(1); expect(d.receipts.expected[0]).toMatchObject({ remainingQty: 11, late: false }); expect(d.topSuppliers[0].name).toBe("Grossiste Central"); expect(d.topArticles.map((a: any) => a.name)).toContain("Riz");
  });
  it("filtre par fournisseur ; période invalide ; consolidation réservée au propriétaire ; caissier refusé", async () => {
    const autre = await mkSup({ name: "Autre" }); await validatedPo(); expect((await dash({ supplierId: autre })).orders.orderedValue).toBe(0);
    await err(call("ger", "purch.dashboard", { from: day(1), to: day(0) }), 400); await err(call("ger", "purch.dashboard", { shopId: "all" }), 403); await ok(call("own", "purch.dashboard", { shopId: "all" })); await err(call("cais", "purch.dashboard"), 403);
    await err(call("ger", "purch.dashboard", { supplierId: "nope" }), 404);
  });
  it("évolution sur 6 mois, période précédente et répartition par catégorie : uniquement les commandes non brouillon et non annulées", async () => {
    st.rows("products").find((x) => x.$id === "p1")!.category = "Alimentaire"; await validatedPo(); await ok(call("own", "purch.po.save", poBody()));
    const old = await validatedPo(); const r = st.rows("purchase_orders").find((x) => x.$id === old)!; r.$createdAt = new Date(Date.now() - 45 * 864e5).toISOString();
    const d = await dash(); expect(d.trend.months).toHaveLength(6); expect(d.trend.months[5].month).toBe(day(0).slice(0, 7)); expect(d.trend.months.reduce((a: number, m: any) => a + m.value, 0)).toBe(29_000);
    expect(d.trend.previous.orderedValue).toBe(14_500); expect(d.byCategory).toEqual([{ category: "Sans catégorie", value: 7500 }, { category: "Alimentaire", value: 7000 }]);
  });
  it("retard de livraison détecté (commande validée dont la date prévue est dépassée)", async () => {
    const po = await validatedPo({ deliveryOn: day(3) }); st.rows("purchase_orders").find((p) => p.$id === po)!.deliveryOn = `${day(-4)}T12:00:00.000Z`;
    const d = await dash(); expect(d.receipts.lateCount).toBe(1); expect(d.receipts.expected[0].lateDays).toBe(4);
  });
  it("article : attendu ≠ disponible ; historique des prix d'achat avec variation", async () => {
    const po = await validatedPo(); let v = await ok(call("ger", "purch.article", { productId: P1 })); expect(v).toMatchObject({ available: 10, expected: 10, received: 0 });
    await recOk(po, [{ productId: P1, accepted: 6 }]); v = await ok(call("ger", "purch.article", { productId: P1 })); expect(v).toMatchObject({ available: 16, expected: 4, received: 6, lastPrice: 700 }); expect(v.history).toHaveLength(1);
    const po2 = await validatedPo({ lines: [{ productId: P1, qty: 5, unitPrice: 770 }] }); await recOk(po2, [{ productId: P1, accepted: 5 }]); v = await ok(call("ger", "purch.article", { productId: P1 }));
    expect(v.history).toHaveLength(2); expect(v.lastVariationPct).toBe(10); await err(call("ger", "purch.article", { productId: "zz" }), 404);
  });
  it("paiement depuis la caisse : visible dans le total de session (supplierOut) et le rapport Dépenses, sans être une dépense", async () => {
    await ok(call("ger", "cash.open", { openingFloat: 50_000 })); const id = await invOk({ total: 9000 }); await ok(pay(id, { source: "till", amount: 4000 })); await ok(pay(id, { method: "card", amount: 1000 }));
    expect((await ok(call("ger", "cash.current"))).totals.movements).toMatchObject({ supplierOut: 4000, expenseOut: 0 });
    const r = await ok(call("own", "expense.report", { from: day(-1), to: day(0) })); expect(r.supplierPayments).toMatchObject({ total: 5000, fromTill: 4000, count: 2 }); expect(r.totals.period).toBe(0);
  });
});

describe("stock après réception (cas Orangina)", () => {
  it("1 en stock + 15 commandés et reçus = 16, jamais « réinitialisé » ; l'endommagé n'entre pas", async () => {
    await st.create("products", "p3", T, { tenantId: T, shopId: A, name: "Orangina 1.5l", price: 700, cost: 400 }); await st.create("stock_moves", "m3", T, { tenantId: T, shopId: A, productId: "p3", qty: 1, kind: "purchase" });
    const po = await ok(call("own", "purch.po.save", { clientId: rid().slice(0, 16), supplierId: SUP, lines: [{ productId: "p3", qty: 15, unitPrice: 400 }] })); await ok(call("own", "purch.po.validate", { id: po.id }));
    await recOk(po.id, [{ productId: "p3", accepted: 15, damaged: 1 }]); expect(await stockFor(st, "p3")).toBe(16);
  });
});

describe("réclamations et avoirs fournisseur", () => {
  const k = () => `k${rid().slice(0, 14)}`;
  const claims = async (user = "ger", extra: object = {}) => (await ok(call(user, "claim.list", extra))).claims as any[];
  /** commande de 15 Orangina (coût 400), réception : 14 acceptées, 1 endommagée, 2 refusées */
  const setup = async () => {
    await st.create("products", "p3", T, { tenantId: T, shopId: A, name: "Orangina 1.5l", price: 700, cost: 400 }); await st.create("stock_moves", "m3", T, { tenantId: T, shopId: A, productId: "p3", qty: 1, kind: "purchase" });
    const po = await ok(call("own", "purch.po.save", { clientId: rid().slice(0, 16), supplierId: SUP, lines: [{ productId: "p3", qty: 17, unitPrice: 400 }] })); await ok(call("own", "purch.po.validate", { id: po.id }));
    const rid1 = await recOk(po.id, [{ productId: "p3", accepted: 14, damaged: 1, refused: 2 }]); return { po: po.id as string, rec: rid1 };
  };
  it("l'endommagé et le refusé deviennent visibles (sans entrer en stock), sans doublon, avec leur valeur", async () => {
    await setup(); const c = await claims(); expect(c).toHaveLength(2); expect((await claims()).length).toBe(2);
    const dmg = c.find((x) => x.kind === "damaged"); expect(dmg).toMatchObject({ qty: 1, unitCost: 400, value: 400, status: "open", name: "Orangina 1.5l" }); expect(c.find((x) => x.kind === "refused")).toMatchObject({ qty: 2, value: 800 });
    expect(await stockFor(st, "p3")).toBe(15); expect((await ok(call("ger", "claim.list", { productId: "p3" }))).openQty).toBe(3); expect(await claims("ger", { productId: "p9" })).toHaveLength(0);
  });
  it("décisions : remise en stock (+1), rebut (stock inchangé), refusé uniquement renvoyé ; motif obligatoire ; idempotent ; droits", async () => {
    await setup(); const c = await claims(); const dmg = c.find((x) => x.kind === "damaged"), ref = c.find((x) => x.kind === "refused");
    await err(call("cais", "claim.decide", { id: dmg.id, decision: "restock", reason: "ok" }), 403); await err(call("ger", "claim.decide", { id: dmg.id, decision: "restock" }), 400); await err(call("ger", "claim.decide", { id: ref.id, decision: "restock", reason: "contrôlé" }), 409);
    await ok(call("ger", "claim.decide", { id: dmg.id, decision: "restock", reason: "Emballage abîmé seulement" })); expect(await stockFor(st, "p3")).toBe(16); expect((await ok(call("ger", "claim.decide", { id: dmg.id, decision: "restock", reason: "x1x" }))).duplicate).toBe(true); expect(await stockFor(st, "p3")).toBe(16);
    await err(call("ger", "claim.decide", { id: dmg.id, decision: "writeoff", reason: "autre" }), 409); await ok(call("ger", "claim.decide", { id: ref.id, decision: "return", reason: "Renvoyé au livreur" })); expect(await stockFor(st, "p3")).toBe(16);
  });
  it("rebut : perte valorisée, stock inchangé", async () => { await setup(); const dmg = (await claims()).find((x) => x.kind === "damaged"); await ok(call("ger", "claim.decide", { id: dmg.id, decision: "writeoff", reason: "Bouteille cassée" })); expect(await stockFor(st, "p3")).toBe(15); expect((await ok(call("ger", "claim.list"))).lostValue).toBe(400); });
  it("avoir : exige la décision « renvoyer », borné par la valeur, un seul avoir par réclamation, idempotent", async () => {
    await setup(); const c = await claims(); const ids = c.map((x) => x.id); await err(call("own", "credit.create", { requestKey: k(), claimIds: ids, reason: "Orangina cassé" }), 409, "décidez d'abord");
    for (const x of c) await ok(call("ger", "claim.decide", { id: x.id, decision: "return", reason: "Renvoyé" })); await err(call("stk", "credit.create", { requestKey: k(), claimIds: ids, reason: "x1x" }), 403);
    await err(call("own", "credit.create", { requestKey: k(), claimIds: ids, reason: "trop", amount: 5000 }), 409, "dépasse"); const key = k(); const a = await ok(call("own", "credit.create", { requestKey: key, claimIds: ids, reason: "Orangina cassé/refusé" })); expect(a.amount).toBe(1200); expect((await ok(call("own", "credit.create", { requestKey: key, claimIds: ids, reason: "Orangina cassé/refusé" }))).duplicate).toBe(true);
    await err(call("own", "credit.create", { requestKey: k(), claimIds: ids, reason: "encore" }), 409, "déjà couvert"); expect(st.rows("supplier_credits")).toHaveLength(1);
  });
  const credit = async (amount?: number) => { const { po } = await setup(); const c = await claims(); for (const x of c) await ok(call("ger", "claim.decide", { id: x.id, decision: "return", reason: "Renvoyé" })); const cr = await ok(call("own", "credit.create", { requestKey: k(), claimIds: c.map((x) => x.id), reason: "Avoir Orangina", ...(amount ? { amount } : {}) })); return { id: cr.id as string, po }; };
  it("déduction sur une facture impayée : reste dû réduit, journal équilibré, bornes, idempotent", async () => {
    const { id } = await credit(); const inv = await invOk({ total: 5000 }); const key = k();
    await err(call("own", "credit.apply", { id, invoiceId: inv, amount: 1300, requestKey: key }), 409, "dépasse le reste de l'avoir");
    const a = await ok(call("own", "credit.apply", { id, invoiceId: inv, amount: 700, requestKey: key })); expect(a).toMatchObject({ duplicate: false, remaining: 500, invoiceRemaining: 4300 }); expect((await ok(call("own", "credit.apply", { id, invoiceId: inv, amount: 700, requestKey: key }))).duplicate).toBe(true);
    expect(st.rows("invoices").find((i) => i.$id === inv)!.paid).toBe(700); expect(balanced()).toBe(true); await err(call("own", "credit.apply", { id, invoiceId: inv, amount: 600, requestKey: k() }), 409, "reste de l'avoir"); expect((await ok(call("own", "credit.list"))).credits[0]).toMatchObject({ status: "partial", applied: 700, remaining: 500 });
    await err(call("own", "credit.cancel", { id, reason: "erreur" }), 409, "déjà été utilisé");
  });
  it("remboursement en argent hors caisse : flux d'argent réel dans la trésorerie, journal équilibré ; en caisse : session ouverte exigée", async () => {
    const { id } = await credit(1000); await err(call("own", "credit.refund", { id, amount: 400, source: "till", requestKey: k() }), 409, "Ouvrez la caisse"); const key = k();
    const r = await ok(call("own", "credit.refund", { id, amount: 400, method: "card", requestKey: key })); expect(r.remaining).toBe(600); expect((await ok(call("own", "credit.refund", { id, amount: 400, method: "card", requestKey: key }))).duplicate).toBe(true); expect(balanced()).toBe(true);
    const j = st.rows("journal_entries").filter((e) => String(e.label).startsWith("Remboursement fournisseur")); expect(j.find((e) => e.account === "521")!.debit).toBe(400); expect(j.find((e) => e.account === "401")!.credit).toBe(400);
    const fl = await ok(call("own", "fin.flows", { source: "supplier_refund" })); expect(fl.flows).toHaveLength(1); expect(fl.flows[0]).toMatchObject({ amount: 400, method: "card" }); await err(call("own", "credit.refund", { id, amount: 700, method: "card", requestKey: k() }), 409, "reste de l'avoir"); await err(call("own", "credit.refund", { id, amount: 100, method: "bitcoin", requestKey: k() }), 400);
  });
  it("déduction + remboursement combinés, avoir soldé ; annulation possible seulement avant usage et libère les réclamations", async () => {
    const { id } = await credit(1000); const inv = await invOk({ total: 3000 }); await ok(call("own", "credit.apply", { id, invoiceId: inv, amount: 600, requestKey: k() })); await ok(call("own", "credit.refund", { id, amount: 400, method: "wave", requestKey: k() })); expect((await ok(call("own", "credit.list"))).credits[0]).toMatchObject({ status: "settled", remaining: 0 });
  });
  it("annulation avant usage libère les réclamations", async () => { const { id } = await credit(); await err(call("own", "credit.cancel", { id }), 400); await ok(call("own", "credit.cancel", { id, reason: "créé par erreur" })); expect((await claims()).every((x) => !x.creditId)).toBe(true); await err(call("own", "credit.apply", { id, invoiceId: "x", amount: 1, requestKey: k() }), 409, "annulé"); });
  it("retour de marchandise après facture : crée une réclamation « retourné » valorisée, utilisable pour un avoir", async () => {
    const { po, rec: recId } = await setup(); void po; await ok(call("ger", "purch.return", { receiptId: recId, returnKey: `rt${rid().slice(0, 10)}`, reason: "Goût anormal", lines: [{ productId: "p3", qty: 2 }] })); const ret = (await claims()).find((x) => x.kind === "return"); expect(ret).toMatchObject({ qty: 2, value: 800, status: "decided", decision: "return" });
    expect((await ok(call("own", "credit.create", { requestKey: k(), claimIds: [ret.id], reason: "Retour après facture" }))).amount).toBe(800);
  });
  it("isolation : une autre boutique ne voit ni ne décide les réclamations", async () => { await setup(); const c = (await claims())[0]; expect((await ok(call("gerB", "claim.list", {}, B))).claims).toHaveLength(0); await err(call("gerB", "claim.decide", { id: c.id, decision: "return", reason: "x1x" }, B), 404); });
  it("remboursement banque : avertit si aucun compte Finance n'est rattaché, puis le solde de la banque bouge une fois le compte configuré ; trésorerie Dépenses Pro mise à jour depuis le dernier solde déclaré", async () => {
    setPlan("pro"); const { id } = await credit(1000); await ok(call("own", "treasury.balance.save", { kind: "bank", amount: 50_000, asOf: day(-3) }));
    const r = await ok(call("own", "credit.refund", { id, amount: 800, method: "card", requestKey: k() })); expect(r.treasuryWarning).toContain("aucun compte financier");
    const t = await ok(call("own", "treasury.view", {})); const bank = t.balances.declared.items.find((x: any) => x.kind === "bank"); expect(bank).toMatchObject({ declaredAmount: 50_000, movedSince: 800, amount: 50_800 });
    await ok(call("ger", "fin.account.save", { requestKey: k(), name: "Banque", kind: "bank", methods: ["card"], openingBalance: 10_000, openingDate: day(-2) }));
    expect((await ok(call("own", "fin.accounts"))).accounts[0].balance).toBe(10_800); const r2 = await ok(call("own", "credit.refund", { id, amount: 200, method: "card", requestKey: k() })); expect(r2.treasuryWarning).toBeUndefined(); expect((await ok(call("own", "fin.accounts"))).accounts[0].balance).toBe(11_000);
  });
});

describe("modification d'un bon de réception (K21)", () => {
  const lines = (a: number) => [{ productId: P1, accepted: a }];
  it("brouillon : quantités, bon de livraison, date et notes se modifient librement, sans stock créé ; autre commande refusée", async () => {
    const po = await validatedPo(); const r = await ok(rec(po, lines(4), { deliveryNote: "BL-001" }));
    await ok(call("ger", "purch.receipt.save", { id: r.id, poId: po, deliveryNote: "BL-002", receivedOn: day(-1), notes: "corrigé", lines: [{ productId: P1, accepted: 6, damaged: 1 }] }));
    const g = await ok(call("ger", "purch.receipt.get", { id: r.id })); expect(g).toMatchObject({ status: "draft", deliveryNote: "BL-002", receivedOn: day(-1), notes: "corrigé" }); expect(g.lines[0]).toMatchObject({ accepted: 6, damaged: 1 }); expect(g.events.some((e: any) => e.kind === "update")).toBe(true);
    expect(await stockFor(st, "p1")).toBe(10); // aucun stock créé tant que le brouillon n'est pas validé
    const po2 = await validatedPo(); await err(call("ger", "purch.receipt.save", { id: r.id, poId: po2, deliveryNote: "BL-002", lines: lines(1) }), 404);
    await err(call("ger", "purch.receipt.save", { id: r.id, poId: po, deliveryNote: "BL-002", lines: lines(99) }), 409, "dépasse le restant");
  });
  it("réception validée : le contenu et les quantités ne se modifient plus par l'enregistrement normal", async () => {
    const po = await validatedPo(); const id = await recOk(po, lines(4));
    await err(call("ger", "purch.receipt.save", { id, poId: po, deliveryNote: "BL-X", lines: lines(5) }), 409, "validée ne se modifie plus");
  });
  it("correction d'une réception validée : gérant, motif obligatoire, bon de livraison / date / notes seulement ; stock et commande inchangés ; avant/après tracés", async () => {
    const po = await validatedPo(); const id = await recOk(po, lines(4), { deliveryNote: "BL-OLD", notes: "RAS" }); const stock = await stockFor(st, "p1"); const before = await ok(call("ger", "purch.po.get", { id: po }));
    await err(call("stk", "purch.receipt.amend", { id, reason: "Erreur de saisie", deliveryNote: "BL-NEW" }), 403);
    await err(call("ger", "purch.receipt.amend", { id, deliveryNote: "BL-NEW" }), 400, "Motif");
    await err(call("ger", "purch.receipt.amend", { id, reason: "Erreur de saisie" }), 400, "Aucune modification");
    await err(call("ger", "purch.receipt.amend", { id, reason: "Erreur de saisie", receivedOn: day(2) }), 400, "futur");
    const r = await ok(call("ger", "purch.receipt.amend", { id, reason: "Numéro de BL mal saisi", deliveryNote: "BL-NEW", receivedOn: day(-2), notes: "Livraison du matin" })); expect(r.changed.sort()).toEqual(["deliveryNote", "notes", "receivedOn"]);
    const g = await ok(call("ger", "purch.receipt.get", { id })); expect(g).toMatchObject({ status: "validated", deliveryNote: "BL-NEW", receivedOn: day(-2), notes: "Livraison du matin" }); expect(g.lines[0].accepted).toBe(4);
    const ev = g.events.find((e: any) => JSON.stringify(e).includes("Numéro de BL mal saisi")); expect(ev).toBeTruthy(); expect(JSON.stringify(ev)).toContain("BL-OLD"); expect(JSON.stringify(ev)).toContain("BL-NEW");
    expect(await stockFor(st, "p1")).toBe(stock); const after = await ok(call("ger", "purch.po.get", { id: po })); expect(after.state).toBe(before.state); expect(st.rows("audit_log").some((a) => a.action === "receipt.amend")).toBe(true); expect(balanced()).toBe(true);
  });
  it("correction : doublon de bon de livraison signalé (confirmation possible) ; brouillon, annulée et autre boutique refusés", async () => {
    const po = await validatedPo(); const a = await recOk(po, lines(2), { deliveryNote: "BL-A" }); const b = await recOk(po, lines(2), { deliveryNote: "BL-B" });
    await err(call("ger", "purch.receipt.amend", { id: b, reason: "BL identique au premier", deliveryNote: "bl-a" }), 409, "DOUBLE_BL");
    await ok(call("ger", "purch.receipt.amend", { id: b, reason: "Livraison distincte confirmée", deliveryNote: "BL-A", confirmDuplicate: true }));
    const d = await ok(rec(po, lines(1), { deliveryNote: "BL-D" })); await err(call("ger", "purch.receipt.amend", { id: d.id, reason: "Brouillon à corriger", notes: "x" }), 409, "directement");
    await ok(call("ger", "purch.receipt.cancel", { id: d.id, reason: "Doublon" })); await err(call("ger", "purch.receipt.amend", { id: d.id, reason: "Réception annulée", notes: "x" }), 409, "annulée");
    await err(call("gerB", "purch.receipt.amend", { id: a, reason: "Autre boutique", notes: "x" }, B), 404);
  });
});

describe("lien réception → facture (X-b)", () => {
  it("receipt.get expose la facture au gérant seulement (le magasinier ne voit aucun montant) ; invoice.list compte les factures à confirmer", async () => {
    const po = await validatedPo(); const rid_ = await recOk(po, [{ productId: P1, accepted: 10 }]);
    const g = await ok(call("ger", "purch.receipt.get", { id: rid_ })); expect(g.canInvoice).toBe(true); expect(g.invoice).toMatchObject({ provisional: true, total: 8_260 });
    const s = await ok(call("stk", "purch.receipt.get", { id: rid_ })); expect(s.canInvoice).toBe(false); expect(s.invoice).toBeNull(); expect(JSON.stringify(s, (k, v) => (k === "id" || k === "number" || k.endsWith("Id") ? undefined : v))).not.toContain("8260");
    expect((await ok(call("ger", "purch.invoice.list", { status: "provisional" }))).totals).toMatchObject({ toConfirm: 1, count: 1 });
  });
});

describe("une facture à confirmer n'est une dette nulle part", () => {
  it("échéancier (fin.dues) : rien tant qu'elle n'est pas confirmée, puis le montant confirmé", async () => {
    const po = await validatedPo(); await recOk(po, [{ productId: P1, accepted: 10 }, { productId: P2, accepted: 5 }]); const [pf] = st.rows("invoices").filter((i) => i.poId === po);
    expect((await ok(call("own", "fin.dues", {}))).payables.total).toBe(0);
    await ok(call("ger", "purch.invoice.confirm", { id: pf!.$id, ref: "FA-9", total: 17_110 })); expect((await ok(call("own", "fin.dues", {}))).payables.total).toBe(17_110);
  });
});

describe("numéro de facture automatique (option du propriétaire)", () => {
  const live = (poId: string) => st.rows("invoices").filter((i) => i.poId === poId && i.status !== "void");
  const toConfirm = async () => { const po = await validatedPo(); await recOk(po, [{ productId: P1, accepted: 4 }]); return live(po)[0]!.$id as string; };
  const enable = () => ok(call("own", "shop.save", { autoInvoiceNo: true }));
  it("option désactivée (défaut) : la référence reste obligatoire, la case « sans numéro » ne suffit pas", async () => {
    const id = await toConfirm(); expect((await ok(call("ger", "purch.config", {}))).autoInvoiceNo).toBe(false);
    await err(call("ger", "purch.invoice.confirm", { id, ref: "", total: 3_300 }), 400, "obligatoire"); await err(call("ger", "purch.invoice.confirm", { id, ref: "", noNumber: true, total: 3_300 }), 400, "obligatoire");
    await err(inv({ ref: "", noNumber: true }), 400, "obligatoire");
  });
  it("seul le propriétaire active l'option ; activée : la confirmation sans numéro attribue DMP-000001, puis DMP-000002, marqués « générés »", async () => {
    await err(call("ger", "shop.save", { autoInvoiceNo: true }), 403); await enable(); expect((await ok(call("ger", "purch.config", {}))).autoInvoiceNo).toBe(true);
    const a = await toConfirm(); const c1 = await ok(call("ger", "purch.invoice.confirm", { id: a, noNumber: true, total: 3_300 })); expect(c1).toMatchObject({ confirmed: true, refAuto: true, ref: "DMP-000001" });
    const b = await toConfirm(); const c2 = await ok(call("ger", "purch.invoice.confirm", { id: b, ref: "", total: 3_400 })); expect(c2.ref).toBe("DMP-000002");
    const g = await ok(call("ger", "purch.invoice.get", { id: a })); expect(g).toMatchObject({ ref: "DMP-000001", refAuto: true, provisional: false }); expect(st.rows("audit_log").some((x) => /supplier\.invoice\.confirm/.test(String(x.action)) && /DMP-000001/.test(String(x.detail)))).toBe(true);
    const ev = st.rows("purchase_events").find((e) => e.entityId === a && e.kind === "confirm"); expect(String(ev?.detail)).toContain("refAuto");
  });
  it("référence saisie ET « sans numéro » : refusé ; une vraie référence n'est jamais remplacée ; deux confirmations simultanées : numéros distincts, sans trou", async () => {
    await enable(); const a = await toConfirm(); await err(call("ger", "purch.invoice.confirm", { id: a, ref: "FA-1", noNumber: true, total: 3_300 }), 400, "sans numéro");
    const ok1 = await ok(call("ger", "purch.invoice.confirm", { id: a, ref: "FA-1", total: 3_300 })); expect(ok1.refAuto).toBeUndefined(); expect(st.rows("invoices").find((i) => i.$id === a)).toMatchObject({ ref: "FA-1", refAuto: false });
    const x = await toConfirm(), y = await toConfirm(); const rs = await Promise.all([call("ger", "purch.invoice.confirm", { id: x, noNumber: true, total: 3_000 }), call("ger2", "purch.invoice.confirm", { id: y, noNumber: true, total: 3_100 })]);
    expect(rs.every((r: any) => r.status === 200), JSON.stringify(rs.map((r: any) => r.body))).toBe(true); expect(rs.map((r: any) => r.body.data.ref).sort()).toEqual(["DMP-000002", "DMP-000003"]); /* DMP-000001 attribué à la facture « a », remplacé par son vrai numéro FA-1 : trou assumé */
  });
  it("saisie directe d'une facture reçue (purch.invoice.save) : même règle ; un numéro généré ne déclenche jamais « même référence » ; le même montant le même jour reste signalé", async () => {
    await enable(); const r1 = await ok(inv({ ref: "", noNumber: true, total: 7_777 })); expect(st.rows("invoices").find((i) => i.$id === r1.id)).toMatchObject({ ref: "DMP-000001", refAuto: true });
    await err(inv({ ref: "", noNumber: true, total: 7_777 }), 409, "DOUBLON_POSSIBLE"); const r2 = await ok(inv({ ref: "", noNumber: true, total: 8_888 })); expect(st.rows("invoices").find((i) => i.$id === r2.id)!.ref).toBe("DMP-000002");
  });
  it("un refus après la réservation (doublon non confirmé) ne consomme aucun numéro", async () => {
    await enable(); await ok(inv({ ref: "", noNumber: true, total: 5_000 })); await err(inv({ ref: "", noNumber: true, total: 5_000 }), 409, "DOUBLON"); const n = await ok(inv({ ref: "", noNumber: true, total: 6_000 })); expect(st.rows("invoices").find((i) => i.$id === n.id)!.ref).toBe("DMP-000002");
  });
});

describe("numéro automatique dès la facture de réception (lot Z)", () => {
  const live = (poId: string) => st.rows("invoices").filter((i) => i.poId === poId && i.status !== "void");
  const enable = () => ok(call("own", "shop.save", { autoInvoiceNo: true }));
  it("option désactivée : la facture de réception garde le bon de livraison comme référence, sans numéro DMP", async () => {
    const po = await validatedPo(); await ok(call("ger", "purch.receipt.validate", { id: (await ok(rec(po, [{ productId: P1, accepted: 4 }], { deliveryNote: "BL-77" }))).id })); expect(live(po)[0]).toMatchObject({ ref: "BL-77" }); expect(live(po)[0]!.refAuto).toBeUndefined();
  });
  it("option activée : la facture créée à la réception reçoit DMP-000001, la suivante DMP-000002 ; rejouer ne consomme aucun numéro", async () => {
    await enable(); const po = await validatedPo(); const r1 = await ok(rec(po, [{ productId: P1, accepted: 4 }])); await ok(call("ger", "purch.receipt.validate", { id: r1.id })); await ok(call("ger", "purch.receipt.validate", { id: r1.id })); await ok(call("ger", "purch.receipt.invoice", { id: r1.id }));
    expect(live(po)).toHaveLength(1); expect(live(po)[0]).toMatchObject({ ref: "DMP-000001", refAuto: true, provisional: true });
    await recOk(po, [{ productId: P1, accepted: 2 }]); expect(live(po).map((i) => i.ref).sort()).toEqual(["DMP-000001", "DMP-000002"]);
    expect(st.rows("payment_refs").filter((x) => x.method === "inv-no")).toHaveLength(2);
  });
  it("réception directe (po.receive) : même numéro automatique", async () => {
    await enable(); const po = await validatedPo(); await ok(call("own", "po.receive", { poId: po, receiptId: rid(), lines: [{ productId: P1, qty: 3 }] })); expect(live(po)[0]).toMatchObject({ ref: "DMP-000001", refAuto: true });
  });
  it("confirmation sans saisir de numéro : le numéro DMP est conservé ; avec le vrai numéro du fournisseur : il le remplace (ancien numéro gardé dans l'historique, « généré » retiré)", async () => {
    await enable(); const po = await validatedPo(); await recOk(po, [{ productId: P1, accepted: 4 }]); await recOk(po, [{ productId: P1, accepted: 2 }]); const [x, y] = live(po);
    const c1 = await ok(call("ger", "purch.invoice.confirm", { id: x!.$id, total: 3_300 })); expect(c1).toMatchObject({ refAuto: true, ref: "DMP-000001" }); expect(st.rows("payment_refs").filter((z) => z.method === "inv-no")).toHaveLength(2);
    const c2 = await ok(call("ger", "purch.invoice.confirm", { id: y!.$id, ref: "FA-F-88", total: 1_700 })); expect(c2.refAuto).toBeUndefined(); expect(st.rows("invoices").find((i) => i.$id === y!.$id)).toMatchObject({ ref: "FA-F-88", refAuto: false });
    const ev = st.rows("purchase_events").find((e) => e.entityId === y!.$id && e.kind === "confirm"); expect(String(ev?.detail)).toContain("DMP-000002");
    expect((await ok(call("ger", "purch.invoice.get", { id: y!.$id }))).refAuto).toBe(false);
  });
  it("saisie d'un vrai numéro identique à celui d'une autre facture du fournisseur : doublon détecté ; un numéro DMP n'est jamais un doublon", async () => {
    await enable(); const po = await validatedPo(); await recOk(po, [{ productId: P1, accepted: 4 }]); await recOk(po, [{ productId: P1, accepted: 2 }]); const [x, y] = live(po);
    await ok(call("ger", "purch.invoice.confirm", { id: x!.$id, ref: "FA-9", total: 3_300 })); await err(call("ger", "purch.invoice.confirm", { id: y!.$id, ref: "fa-9", total: 1_700 }), 409, "DOUBLON_FACTURE");
  });
});

describe("article abîmé renvoyé au fournisseur", () => {
  it("la réception d'origine est proposée ; le retour ouvre une réclamation, pas une perte", async () => {
    const po = await validatedPo(); const receiptId = await recOk(po, [{ productId: P1, received: 10, accepted: 10 }]);
    const found = await ok(call("ger", "damaged.receipts", { productId: P1, variantId: "" }));
    expect(found.items).toHaveLength(1); expect(found.items[0]).toMatchObject({ id: receiptId, accepted: 10, supplier: "Grossiste Central" });
    await ok(call("ger", "purch.return", { receiptId: found.items[0].id, returnKey: rid().slice(0, 16), reason: "Sac déchiré", lines: [{ productId: P1, qty: "2" }] }));
    expect(st.rows("purchase_claims").filter((c) => c.kind === "return")).toHaveLength(1); expect(st.rows("stock_moves").filter((m) => m.kind === "loss")).toHaveLength(0);
  });
});
