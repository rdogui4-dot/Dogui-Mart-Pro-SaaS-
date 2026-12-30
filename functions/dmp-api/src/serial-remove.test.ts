import { describe, expect, it } from "vitest";
import { MemoryStore } from "./memory-store";
import { handle } from "./main";

const T = "tenantserie1";
describe("retrait du suivi par numéro de série", () => {
  it("gérant : permis malgré les mouvements ; le stock reste, le pack devient possible ; le remettre reste interdit", async () => {
    const st = new MemoryStore(); let shop = "";
    const call = (user: string, action: string, payload: object = {}) => handle(st, user, { action, tenantId: T, shopId: shop, payload });
    const ok = async (p: Promise<any>) => { const r = await p; expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body.data; };
    await st.grant(T, "own", ["owner"], []);
    await st.create("subscriptions", T, T, { tenantId: T, plan: "pro", period: "month", status: "paid", renewsAt: new Date(Date.now() + 864e6).toISOString() });
    shop = (await ok(call("own", "shop.create", { name: "Test" }))).shopId;
    await st.grant(T, "mag", ["stockkeeper"], [shop]);
    const id = (await ok(call("own", "article.save", { data: { name: "Coca Cola", price: 500, cost: 300, tracking: "serial" } }))).id;
    await st.create("stock_moves", "m1", T, { tenantId: T, shopId: shop, productId: id, kind: "purchase", qty: 24 });
    const pack = () => call("own", "article.units.save", { productId: id, units: [{ unit: "paquet", factor: 6 }] });
    expect(((await pack()).body as { error?: string }).error).toContain("série");
    expect((await call("mag", "article.save", { id, data: { tracking: "" } })).status).toBe(403);
    await ok(call("own", "article.save", { id, data: { tracking: "" } }));
    expect(st.rows("stock_moves").filter((m) => m.productId === id)).toHaveLength(1);
    await ok(pack());
    expect(st.rows("audit_log").some((a) => a.action === "article.serial.remove")).toBe(true);
    const sale: { status: number; body: unknown } = await call("own", "checkout", { clientId: "vente-00000001", lines: [{ productId: id, qty: 1, unit: "paquet" }], payments: [{ method: "cash", amount: 5000 }] });
    expect(sale.status, JSON.stringify(sale.body)).toBe(200);
    expect((await call("own", "article.save", { id, data: { tracking: "serial" } })).status).toBe(409);
  });
});
