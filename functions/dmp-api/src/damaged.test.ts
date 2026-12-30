import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore } from "./memory-store";
import { handle } from "./main";

const T = "tenantabime1";
let st: MemoryStore; let shop = ""; let pid = ""; let n = 0;
const call = (user: string, action: string, payload: object = {}) => handle(st, user, { action, tenantId: T, shopId: shop, payload });
const ok = async (p: Promise<any>) => { const r = await p; expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body.data; };
const open = (qty: number, price: number, user = "own") => call(user, "damaged.create", { requestId: `fiche-${++n}-abcdefgh`, productId: pid, qty, price });
const sell = (lines: object[], amount: number) => call("own", "checkout", { clientId: `vente-${++n}-abcdefgh`, soldAt: new Date().toISOString(), lines, payments: [{ method: "cash", amount }] });

beforeEach(async () => {
  st = new MemoryStore(); shop = ""; n = 0;
  await st.grant(T, "own", ["owner"], []);
  await st.create("subscriptions", T, T, { tenantId: T, plan: "pro", period: "month", status: "paid", renewsAt: new Date(Date.now() + 864e6).toISOString() });
  shop = (await ok(call("own", "shop.create", { name: "Test" }))).shopId;
  await st.grant(T, "cais", ["cashier"], [shop]);
  await st.create("staff", "cais", T, { tenantId: T, userId: "cais", name: "cais", role: "cashier", shopIds: JSON.stringify([shop]), active: true });
  pid = (await ok(call("own", "article.save", { data: { name: "Riz 5 kg", price: 3000, cost: 2000 }, initialQty: 10 }))).id;
});

describe("articles abîmés", () => {
  it("prix sur fiche, à côté du plein tarif, dans la limite des exemplaires abîmés", async () => {
    expect((await open(2, 1500, "cais")).status).toBe(403);
    expect((await open(2, 3000)).status).toBe(400); expect((await open(11, 1500)).status).toBe(409);
    const r = await ok(open(2, 1500)); expect(r.code).toHaveLength(13);
    expect((await ok(call("cais", "damaged.till"))).items[0]).toMatchObject({ id: r.id, price: 1500, left: 2 });
    expect((await sell([{ productId: pid, qty: 3, damaged: r.id }], 4500)).status).toBe(409);
    expect((await sell([{ productId: pid, qty: 1, damaged: r.id, discountPct: 10 }], 1350)).status).toBe(400);
    await ok(sell([{ productId: pid, qty: 1 }, { productId: pid, qty: 1, damaged: r.id }], 4500));
    expect((await ok(call("own", "damaged.list"))).items[0].left).toBe(1);
    await ok(call("own", "damaged.close", { id: r.id }));
    expect((await ok(call("cais", "damaged.till"))).items).toEqual([]);
    expect((await sell([{ productId: pid, qty: 1, damaged: "inconnu" }], 1500)).status).toBe(409);
  });
  it("photo facultative d'une perte : image vérifiée par son contenu", async () => {
    const jpg = Buffer.from([0xff, 0xd8, 0xff, ...new Array(200).fill(0)]).toString("base64");
    const bad = { requestId: "perte-photo-000", productId: pid, qty: 1, motif: "casse", photo: Buffer.from("x".repeat(200)).toString("base64") };
    expect((await call("own", "loss.declare", bad)).status).toBe(400);
    await ok(call("own", "loss.declare", { ...bad, requestId: "perte-photo-001", photo: jpg }));
    expect((await ok(call("own", "loss.list"))).items[0].photo).not.toBe("");
  });
});
