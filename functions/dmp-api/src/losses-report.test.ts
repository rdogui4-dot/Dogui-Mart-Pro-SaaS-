import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore } from "./memory-store";
import { handle } from "./main";

const T = "tenantrapport";
let st: MemoryStore; let shop = ""; let pid = ""; let n = 0;
const call = (user: string, action: string, payload: object = {}) => handle(st, user, { action, tenantId: T, shopId: shop, payload });
const ok = async (p: Promise<any>) => { const r = await p; expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body.data; };
const declare = (qty: number, motif: string) => ok(call("own", "loss.declare", { requestId: `rapport-${++n}-abcd`, productId: pid, qty, motif }));

beforeEach(async () => {
  st = new MemoryStore(); shop = ""; n = 0;
  await st.grant(T, "own", ["owner"], []);
  await st.create("subscriptions", T, T, { tenantId: T, plan: "pro", period: "month", status: "paid", renewsAt: new Date(Date.now() + 864e6).toISOString() });
  shop = (await ok(call("own", "shop.create", { name: "Test" }))).shopId;
  await st.grant(T, "cais", ["cashier"], [shop]);
  await st.create("staff", "cais", T, { tenantId: T, userId: "cais", name: "cais", role: "cashier", shopIds: JSON.stringify([shop]), active: true });
  pid = (await ok(call("own", "article.save", { data: { name: "Lait", price: 1000, cost: 600 }, initialQty: 50 }))).id;
});

describe("rapport de démarque", () => {
  it("par motif, sans les annulations ; récupéré à prix réduit ; commander moins ; réservé aux validateurs", async () => {
    await declare(3, "casse"); const gone = await declare(5, "perime");
    await ok(call("own", "loss.decide", { id: gone.id, decision: "cancel", reason: "erreur" }));
    const sheet = await ok(call("own", "damaged.create", { requestId: "fiche-rapport-01", productId: pid, qty: 2, price: 400 }));
    await ok(call("own", "checkout", { clientId: "vente-rapport-01", soldAt: new Date().toISOString(), lines: [{ productId: pid, qty: 2, damaged: sheet.id }, { productId: pid, qty: 5 }], payments: [{ method: "cash", amount: 5800 }] }));
    const r = await ok(call("own", "loss.report", { days: 30 }));
    expect(r.total).toBe(1800); expect(r.motifs).toEqual([{ motif: "Casse", count: 1, value: 1800 }]);
    expect(r.recovered.damaged).toEqual({ lines: 1, amount: 800, given: 1200 });
    expect(r.orderLess).toEqual([{ name: "Lait", lost: 3, sold: 7, pct: 30 }]);
    expect((await call("cais", "loss.report", { days: 30 })).status).toBe(403);
  });
});
