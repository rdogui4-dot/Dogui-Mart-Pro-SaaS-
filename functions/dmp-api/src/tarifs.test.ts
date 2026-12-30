import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore } from "./memory-store";
import { handle } from "./main";

const T = "tenanttarif";
let st: MemoryStore; let shop = "";
const call = (user: string, action: string, payload: object = {}) => handle(st, user, { action, tenantId: T, shopId: shop, payload });
const ok = async (p: Promise<any>) => { const r = await p; if (r.status !== 200) throw new Error(r.body.error); return r.body.data; };
const price = (id: string) => Number(st.rows("products").find((p) => p.$id === id)!.price);
let pid = "";

/** Réception qui renchérit l'article : on écrit l'événement de coût que la réception produit. */
const receipt = async (id: string, costBefore: number, costAfter: number, key = "ev1") => {
  await st.update("products", id, { cost: costAfter });
  await st.create("article_cost_events", key, T, { tenantId: T, shopId: shop, productId: id, variantId: "", supplierId: "s", kind: "receipt", costBefore, costAfter, ref: "BC-1" });
};

beforeEach(async () => {
  st = new MemoryStore(); shop = "";
  await st.grant(T, "own", ["owner"], []);
  await st.create("subscriptions", T, T, { tenantId: T, plan: "pro", period: "month", status: "paid", renewsAt: new Date(Date.now() + 864e6).toISOString() });
  shop = (await ok(call("own", "shop.create", { name: "Test" }))).shopId;
  for (const [id, role] of [["ger", "manager"], ["mag", "stockkeeper"]] as const) {
    await st.grant(T, id, [role], [shop]);
    await st.create("staff", id, T, { tenantId: T, userId: id, name: id, role, shopIds: JSON.stringify([shop]), active: true });
  }
  pid = (await ok(call("own", "article.save", { data: { name: "Riz", price: 1000, cost: 700 } }))).id;
});

describe("droits sur les prix", () => {
  it("magasinier : ni article, ni fiche simple ; les autres champs restent modifiables", async () => {
    expect((await call("mag", "article.save", { id: pid, data: { price: 1100 } })).status).toBe(403);
    expect((await call("mag", "entity.save", { table: "products", id: pid, data: { price: 1100 } })).status).toBe(403);
    await ok(call("mag", "article.save", { id: pid, data: { name: "Riz brisé", price: 1000 } })); expect(price(pid)).toBe(1000);
    await ok(call("ger", "article.save", { id: pid, data: { price: 1500 }, reason: "hausse" })); expect(price(pid)).toBe(1500);
    expect(st.rows("audit_log").some((a) => String(a.detail).includes("motif : hausse"))).toBe(true);
  });
  it("délégué : désigné par le propriétaire seul, 10 % au plus, jamais sous le coût", async () => {
    expect((await call("ger", "price.delegate.set", { userId: "mag", on: true })).status).toBe(403);
    await ok(call("own", "price.delegate.set", { userId: "mag", on: true }));
    await ok(call("mag", "article.save", { id: pid, data: { price: 1100 } }));
    expect((await call("mag", "article.save", { id: pid, data: { price: 1300 } })).status).toBe(403);
    await st.update("products", pid, { cost: 1050 });
    expect((await call("mag", "article.save", { id: pid, data: { price: 1000 } })).status).toBe(403);
    await ok(call("own", "price.delegate.set", { userId: "mag", on: false }));
    expect((await call("mag", "article.save", { id: pid, data: { price: 1101 } })).status).toBe(403);
  });
});

describe("prix à revoir", () => {
  it("apparaît après une hausse du coût, s'applique avec un motif, une seule fois", async () => {
    await receipt(pid, 700, 800);
    const list = (await ok(call("own", "price.review.list"))).items;
    expect(list).toHaveLength(1); expect(list[0]).toMatchObject({ reason: "cost_up", price: 1000, suggested: 1150 });
    expect(price(pid)).toBe(1000); // rien ne change sans décision
    expect((await call("own", "price.review.decide", { eventId: "ev1", decision: "apply", price: 1150 })).status).toBe(400);
    await ok(call("own", "price.review.decide", { eventId: "ev1", decision: "apply", price: 1150, reason: "fournisseur" }));
    expect(price(pid)).toBe(1150); expect((await ok(call("own", "price.review.list"))).items).toHaveLength(0);
    expect((await call("own", "price.review.decide", { eventId: "ev1", decision: "apply", price: 1200, reason: "x" })).status).toBe(409);
  });
  it("reporter masque l'alerte sans changer le prix ; magasinier et autre boutique refusés", async () => {
    await receipt(pid, 700, 800);
    expect((await call("mag", "price.review.list")).status).toBe(403);
    await ok(call("own", "price.review.decide", { eventId: "ev1", decision: "postpone" }));
    expect((await ok(call("own", "price.review.list"))).items).toHaveLength(0); expect(price(pid)).toBe(1000);
    await st.create("article_cost_events", "ev2", "autre", { tenantId: "autre", shopId: shop, productId: pid, kind: "receipt", costBefore: 1, costAfter: 2 });
    expect((await call("own", "price.review.decide", { eventId: "ev2", decision: "ignore", reason: "x" })).status).toBe(404);
  });
});

describe("tarifs groupés, historique, règles", () => {
  it("aperçu sans écriture ; application tout ou rien ; retour à l'ancien prix", async () => {
    const other = (await ok(call("own", "article.save", { data: { name: "Huile", price: 2000, cost: 1500 } }))).id;
    const pre = await ok(call("own", "price.bulk.preview", { mode: "percent", value: 10 }));
    expect(pre.items.map((i: any) => [i.name, i.next])).toEqual([["Huile", 2200], ["Riz", 1100]]); expect(price(pid)).toBe(1000);
    const items = pre.items.map((i: any) => ({ productId: i.productId, price: i.next, expected: i.price }));
    expect((await call("own", "price.bulk.apply", { items, reason: "" })).status).toBe(400);
    expect((await call("own", "price.bulk.apply", { items: [items[0], { ...items[1], expected: 1 }], reason: "x" })).status).toBe(409); expect(price(other)).toBe(2000);
    await ok(call("own", "price.bulk.apply", { items, reason: "tarif 2027" })); expect([price(other), price(pid)]).toEqual([2200, 1100]);
    const h = (await ok(call("own", "price.history"))).items; expect(h).toHaveLength(2); expect(h[0]).toMatchObject({ reason: "tarif 2027", revertible: true });
    const riz = h.find((x: any) => x.name === "Riz");
    const age = (day: string) => { for (const r of st.rows("price_history")) if (!String(r.$createdAt).startsWith("2026-01")) r.$createdAt = `${day}T00:00:00.000Z`; };
    age("2026-01-01"); await ok(call("own", "article.save", { id: pid, data: { price: 1200 } }));
    age("2026-01-02"); await ok(call("own", "article.save", { id: pid, data: { price: 1100 } }));
    expect((await ok(call("own", "price.history"))).items.filter((x: any) => x.name === "Riz" && x.revertible)).toHaveLength(1);
    for (const r of st.rows("price_history")) r.$createdAt = "2027-01-01T00:00:00.000Z"; // même instant
    const same = (await ok(call("own", "price.history"))).items.filter((x: any) => x.name === "Riz" && x.revertible);
    expect(same.length).toBeGreaterThan(0); expect(same.every((x: any) => x.newPrice === 1100)).toBe(true);
    await ok(call("own", "price.revert", { id: riz.id })); expect(price(pid)).toBe(1000);
    expect((await call("own", "price.revert", { id: riz.id })).status).toBe(409);
  });
  it("délégué : la limite s'applique à tout le lot ; magasinier non désigné refusé", async () => {
    expect((await call("mag", "price.bulk.preview", { mode: "percent", value: 5 })).status).toBe(403);
    await ok(call("own", "price.delegate.set", { userId: "mag", on: true }));
    expect((await call("mag", "price.bulk.apply", { items: [{ productId: pid, price: 1200, expected: 1000 }], reason: "x" })).status).toBe(403); expect(price(pid)).toBe(1000);
  });
  it("règles : seuil, arrondi et limite pris en compte ; la limite des délégués est au propriétaire", async () => {
    await receipt(pid, 700, 750);
    expect((await ok(call("own", "price.review.list"))).items).toHaveLength(1);
    await ok(call("ger", "price.settings.save", { thresholdPct: 10, roundStep: 100 }));
    expect((await ok(call("own", "price.review.list"))).items).toHaveLength(0);
    expect((await call("ger", "price.settings.save", { delegateMaxPct: 20 })).status).toBe(403);
    expect((await call("mag", "price.settings.save", { thresholdPct: 2 })).status).toBe(403);
    expect((await call("own", "price.settings.save", { thresholdPct: 0 })).status).toBe(400);
    await ok(call("own", "price.settings.save", { thresholdPct: 3, delegateMaxPct: 20 }));
    expect((await ok(call("own", "price.review.list"))).items[0].suggested).toBe(1100);
  });
});

describe("prix programmés, surveillance, étiquettes", () => {
  const day = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString().slice(0, 10);
  it("rien ne change sans confirmation, ni avant la date ; refus si le prix a bougé", async () => {
    const save = (date: string) => call("own", "price.schedule.save", { productId: pid, price: 1200, date, reason: "fêtes" });
    expect((await save(day(-1))).status).toBe(400);
    const { id } = await ok(save(day(5)));
    expect((await ok(call("own", "price.schedule.list"))).items[0]).toMatchObject({ due: false, current: 1000, price: 1200 });
    expect((await call("own", "price.schedule.decide", { id, decision: "apply", expected: 1000 })).status).toBe(409);
    await ok(save(day(0))); expect(price(pid)).toBe(1000);
    expect((await call("own", "price.schedule.decide", { id, decision: "apply", expected: 900 })).status).toBe(409);
    await ok(call("own", "price.schedule.decide", { id, decision: "apply", expected: 1000 })); expect(price(pid)).toBe(1200);
    expect((await ok(call("own", "price.schedule.list"))).items).toHaveLength(0);
    expect((await call("mag", "price.schedule.save", { productId: pid, price: 1300, date: day(1), reason: "x" })).status).toBe(403);
  });
  it("surveillance : perte, promotion à prix fixe devenue inutile, bundle plus cher que ses articles ; lecture seule", async () => {
    await ok(call("own", "article.save", { data: { name: "Perte", price: 100, cost: 150 } }));
    const promo = (await ok(call("own", "promotion.save", { data: { name: "Fixe", kind: "price", scope: "items", value: 1000, startAt: new Date(Date.now() - 864e5).toISOString(), endAt: new Date(Date.now() + 864e6).toISOString() }, productIds: [pid] }))).id;
    await ok(call("own", "promotion.status", { id: promo, to: "enabled" }));
    await ok(call("own", "article.save", { data: { name: "Pack", price: 2500, kind: "bundle", qtyScale: 0 } }));
    const pack = st.rows("products").find((p) => p.name === "Pack")!.$id;
    await st.create("article_components", "comp1", T, { tenantId: T, shopId: shop, bundleId: pack, componentId: pid, variantId: "", qty: 2 });
    const before = JSON.stringify([st.rows("products"), st.rows("promotions")]);
    const w = (await ok(call("own", "price.watch"))).items;
    expect(w.map((x: any) => `${x.kind}:${x.name}`).sort()).toEqual(["bundle:Pack", "loss:Perte", "promo:Riz"]);
    expect(JSON.stringify([st.rows("products"), st.rows("promotions")])).toBe(before);
  });
  it("étiquettes : un prix changé attend sa réimpression", async () => {
    expect((await ok(call("own", "article.labels.pending"))).keys).toEqual([]);
    await ok(call("own", "article.save", { id: pid, data: { price: 1100 } }));
    expect((await ok(call("own", "article.labels.pending"))).keys).toEqual([pid]);
    await ok(call("own", "article.labels.printed", { keys: [pid] }));
    expect((await ok(call("own", "article.labels.pending"))).keys).toEqual([]);
  });
});

describe("rapport tarifaire", () => {
  it("perte de valeur, écart de facture et supplément réellement vendu ; aucune écriture ; réservé au gérant et au propriétaire", async () => {
    await receipt(pid, 700, 800);
    await ok(call("own", "price.review.decide", { eventId: "ev1", decision: "apply", price: 1150, reason: "fournisseur" }));
    await st.create("stock_moves", "m1", T, { tenantId: T, shopId: shop, productId: pid, kind: "purchase", qty: 10 });
    await ok(call("own", "checkout", { clientId: "vente-00000001", lines: [{ productId: pid, qty: 3 }], payments: [{ method: "cash", amount: 5000 }] }));
    const loss = (await ok(call("own", "article.save", { data: { name: "Perte", price: 100, cost: 150 }, initialQty: 4 }))).id;
    await st.create("purchase_orders", "po1", T, { tenantId: T, shopId: shop, number: "BC-9", supplierId: "s", status: "received", lines: JSON.stringify([{ productId: loss, qty: 10, unitCost: 100 }]) });
    await st.create("invoices", "inv1", T, { tenantId: T, shopId: shop, number: "F", kind: "supplier", partyId: "s", poId: "po1", total: 1200, status: "unpaid" });
    const before = st.rows("journal_entries").length;
    const r = await ok(call("own", "price.report", { days: 30 }));
    expect(r.up).toBe(1); expect(r.lossTotal).toBe(200); expect(r.gaps[0]).toMatchObject({ number: "BC-9", gap: 200 }); expect(r.gains[0]).toMatchObject({ qty: 3, extra: 450 });
    expect(st.rows("journal_entries").length).toBe(before);
    await ok(call("own", "price.delegate.set", { userId: "mag", on: true }));
    expect((await call("mag", "price.report", {})).status).toBe(403);
  });
});
