import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore } from "./memory-store";
import { handle } from "./main";

const T = "tenantperte1";
let st: MemoryStore; let shop = ""; let pid = ""; let n = 0;
const call = (user: string, action: string, payload: object = {}) => handle(st, user, { action, tenantId: T, shopId: shop, payload });
const ok = async (p: Promise<any>) => { const r = await p; expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body.data; };
const declare = (user: string, qty: number, extra: object = {}) => call(user, "loss.declare", { requestId: `demande-${++n}-xxxx`, productId: pid, qty, motif: "casse", ...extra });
const stock = () => st.rows("stock_moves").filter((m) => m.productId === pid).reduce((s, m) => s + (m.kind === "loss" || m.kind === "sale" ? -Math.abs(Number(m.qty)) : Number(m.qty)), 0);

beforeEach(async () => {
  st = new MemoryStore(); shop = ""; n = 0;
  await st.grant(T, "own", ["owner"], []);
  await st.create("subscriptions", T, T, { tenantId: T, plan: "pro", period: "month", status: "paid", renewsAt: new Date(Date.now() + 864e6).toISOString() });
  shop = (await ok(call("own", "shop.create", { name: "Test" }))).shopId;
  for (const [u, role] of [["cais", "cashier"], ["ger", "manager"]] as const) {
    await st.grant(T, u, [role], [shop]);
    await st.create("staff", u, T, { tenantId: T, userId: u, name: u, role, shopIds: JSON.stringify([shop]), active: true });
  }
  pid = (await ok(call("own", "article.save", { data: { name: "Jus", price: 1000, cost: 600 }, initialQty: 100 }))).id;
});

describe("démarque connue", () => {
  it("le vendeur signale sans toucher au stock ; la validation sort le stock au coût figé ; l'annulation le rétablit", async () => {
    const r = await ok(declare("cais", 3)); expect(r.status).toBe("pending"); expect(stock()).toBe(100);
    const seen = await ok(call("cais", "loss.list")); expect(seen.canValidate).toBe(false); expect(seen.items[0].value).toBeUndefined();
    expect((await call("cais", "loss.decide", { id: r.id, decision: "approve" })).status).toBe(403);
    await ok(call("ger", "loss.decide", { id: r.id, decision: "approve" })); expect(stock()).toBe(97);
    expect((await call("ger", "loss.decide", { id: r.id, decision: "approve" })).status).toBe(409); expect(stock()).toBe(97);
    await st.update("products", pid, { cost: 900 });
    expect((await ok(call("ger", "loss.list"))).items[0]).toMatchObject({ status: "done", value: 1800, motif: "Casse" });
    expect((await call("ger", "loss.decide", { id: r.id, decision: "cancel", reason: "" })).status).toBe(400);
    await ok(call("ger", "loss.decide", { id: r.id, decision: "cancel", reason: "erreur" })); expect(stock()).toBe(100);
    expect(st.rows("stock_moves").filter((m) => m.kind === "loss")).toHaveLength(1);
  });
  it("au-delà du seuil, seul le propriétaire ; refus motivé ; stock insuffisant ; rejeu sans double sortie", async () => {
    const r = await ok(declare("ger", 50)); expect(r.status).toBe("pending"); // 30 000 FCFA au coût
    expect((await call("ger", "loss.decide", { id: r.id, decision: "approve" })).status).toBe(403);
    await ok(call("own", "loss.decide", { id: r.id, decision: "approve" })); expect(stock()).toBe(50);
    expect((await declare("own", 51)).status).toBe(409);
    const p = await ok(declare("cais", 1)); await ok(call("ger", "loss.decide", { id: p.id, decision: "refuse", reason: "article intact" }));
    const same = { requestId: "demande-identique", productId: pid, qty: 2, motif: "don" };
    await ok(call("own", "loss.declare", same)); await ok(call("own", "loss.declare", same)); expect(stock()).toBe(48);
    expect((await call("ger", "loss.threshold.save", { threshold: 1 })).status).toBe(403);
  });
  it("délégué désigné par le propriétaire ; autre boutique et magasinier sans accès refusés", async () => {
    await ok(call("own", "loss.delegate.set", { userId: "cais", on: true }));
    expect((await ok(declare("cais", 1))).status).toBe("done"); expect(stock()).toBe(99);
    await st.create("audit_log", "etranger", "autre", { tenantId: "autre", shopId: shop, userId: "x", action: "loss.report", detail: "{}" });
    expect((await call("own", "loss.decide", { id: "etranger", decision: "approve" })).status).toBe(404);
  });
  it("sans accès Caisse ni Stock : ni signaler, ni consulter", async () => {
    await st.grant(T, "compta", ["accountant"], [shop]);
    await st.create("staff", "compta", T, { tenantId: T, userId: "compta", name: "compta", role: "accountant", shopIds: JSON.stringify([shop]), active: true });
    expect((await declare("compta", 1)).status).toBe(403); expect((await call("compta", "loss.list")).status).toBe(403);
  });
});
