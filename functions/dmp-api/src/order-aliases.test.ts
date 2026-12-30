import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore } from "./memory-store";
import { handle } from "./main";

const T = "tenantsurnom1";
let st: MemoryStore; let shop = ""; let pid = "";
const call = (user: string, action: string, payload: object = {}) => handle(st, user, { action, tenantId: T, shopId: shop, payload });
const ok = async (p: Promise<any>) => { const r = await p; expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body.data; };

beforeEach(async () => {
  st = new MemoryStore(); shop = "";
  await st.grant(T, "own", ["owner"], []);
  await st.create("subscriptions", T, T, { tenantId: T, plan: "business", period: "month", status: "paid", renewsAt: new Date(Date.now() + 864e6).toISOString() });
  shop = (await ok(call("own", "shop.create", { name: "Test" }))).shopId;
  await st.grant(T, "cais", ["cashier"], [shop]);
  await st.create("staff", "cais", T, { tenantId: T, userId: "cais", name: "cais", role: "cashier", shopIds: JSON.stringify([shop]), active: true });
  pid = (await ok(call("own", "article.save", { data: { name: "Riz parfumé 5 kg", price: 3000, cost: 2000 } }))).id;
});

describe("surnoms d'articles", () => {
  it("appris à la caisse, corrigé par réécriture, effacé par le gérant ou le propriétaire", async () => {
    const a = await ok(call("cais", "order.alias.save", { phrase: "Le Petit Riz", key: pid })); expect(a.phrase).toBe("petit riz");
    await ok(call("cais", "order.alias.save", { phrase: "petit riz", key: pid }));
    expect((await ok(call("cais", "order.alias.list"))).items).toHaveLength(1);
    expect((await call("cais", "order.alias.remove", { id: a.id })).status).toBe(403);
    await ok(call("own", "order.alias.remove", { id: a.id })); expect((await ok(call("own", "order.alias.list"))).items).toEqual([]);
    await ok(call("cais", "order.alias.save", { phrase: "petit riz", key: pid })); expect((await ok(call("own", "order.alias.list"))).items).toHaveLength(1);
  });
  it("article d'ailleurs ou surnom vide refusés", async () => {
    await st.create("products", "ailleurs", "autre", { tenantId: "autre", shopId: shop, name: "X", price: 1 });
    expect((await call("cais", "order.alias.save", { phrase: "truc", key: "ailleurs" })).status).toBe(404);
    expect((await call("cais", "order.alias.save", { phrase: "de la", key: pid })).status).toBe(400);
  });
});
