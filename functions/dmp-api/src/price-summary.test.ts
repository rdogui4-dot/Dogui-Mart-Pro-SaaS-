import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore } from "./memory-store";
import { handle } from "./main";

const T = "tenantresume";
let st: MemoryStore; let shop = "";
const call = (user: string, action: string, payload: object = {}, shopId = shop) => handle(st, user, { action, tenantId: T, shopId, payload });
const ok = async (p: Promise<any>) => { const r = await p; if (r.status !== 200) throw new Error(r.body.error); return r.body.data; };
const summary = (user = "own") => ok(call(user, "price.summary"));

beforeEach(async () => {
  st = new MemoryStore(); shop = "";
  await st.grant(T, "own", ["owner"], []);
  await st.create("subscriptions", T, T, { tenantId: T, plan: "pro", period: "month", status: "paid", renewsAt: new Date(Date.now() + 864e6).toISOString() });
  shop = (await ok(call("own", "shop.create", { name: "Test" }))).shopId;
  await st.grant(T, "mag", ["stockkeeper"], [shop]);
  await st.create("staff", "mag", T, { tenantId: T, userId: "mag", name: "mag", role: "stockkeeper", shopIds: JSON.stringify([shop]), active: true });
});

describe("résumé des alertes de prix", () => {
  it("rien à signaler : des zéros", async () => {
    await ok(call("own", "article.save", { data: { name: "Riz", price: 1000, cost: 700 } }));
    expect(await summary()).toEqual({ allowed: true, below: 0, review: 0, due: 0, watch: 0 });
  });
  it("un article sous son coût après réception n'est compté qu'une fois, et rien n'est modifié", async () => {
    const id = (await ok(call("own", "article.save", { data: { name: "Huile", price: 1000, cost: 700 } }))).id;
    await st.update("products", id, { cost: 1200 });
    await st.create("article_cost_events", "ev1", T, { tenantId: T, shopId: shop, productId: id, variantId: "", supplierId: "s", kind: "receipt", costBefore: 700, costAfter: 1200, ref: "BC-1" });
    expect(await summary()).toMatchObject({ below: 1, review: 0, watch: 0 });
    expect(st.rows("products").find((p) => p.$id === id)!.price).toBe(1000);
  });
  it("sans droit sur les prix : rien ; autre commerce : refusé", async () => {
    expect(await summary("mag")).toEqual({ allowed: false });
    expect((await handle(st, "intrus", { action: "price.summary", tenantId: T, shopId: shop, payload: {} })).status).toBe(403);
  });
});
