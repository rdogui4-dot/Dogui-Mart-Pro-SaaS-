/** S8-b — Régression des constats 3 et 10 de la revue S7 : montants de paiement négatifs ou nuls, points négatifs, fuite d'une vente d'un autre commerce. */
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore } from "./memory-store";
import { handle } from "./main";

const T = "tenants8b1", S = "shops8b1";
let st: MemoryStore;
const call = (user: string, action: string, payload: unknown, tenant = T, shop = S) => handle(st, user, { action, tenantId: tenant, shopId: shop, payload }) as Promise<{ status: number; body: any }>;
const sale = (extra: object = {}) => ({ clientId: `client-${Math.random().toString(36).slice(2, 12)}`, lines: [{ productId: "p1", qty: 1 }], payments: [{ method: "cash", amount: 1000 }], ...extra });

beforeEach(async () => {
  st = new MemoryStore();
  await st.addShop(T, S); await st.grant(T, "cash1", ["cashier"], [S]); await st.grant(T, "owner1", ["owner"], []);
  await st.addShop("tenants8b2", "shops8b2"); await st.grant("tenants8b2", "ownB", ["owner"], []);
  await st.create("products", "p1", T, { tenantId: T, shopId: S, name: "Riz", price: 1000, minStock: 1 });
  await st.create("stock_moves", "m0", T, { tenantId: T, shopId: S, productId: "p1", qty: 50, kind: "purchase" });
  await st.create("customers", "c1", T, { tenantId: T, shopId: S, name: "Awa", creditLimit: 50000, creditBalance: 30000, points: 100, annualSpend: 0 });
});

describe("S8-b — montants de paiement", () => {
  it("un crédit négatif ne peut plus effacer la dette d'un client", async () => {
    const r = await call("cash1", "checkout", sale({ customerId: "c1", payments: [{ method: "cash", amount: 31000 }, { method: "credit", amount: -30000 }] }));
    expect(r.status).toBe(400); expect((await st.get("customers", "c1"))?.creditBalance).toBe(30000); expect(st.rows("sales")).toHaveLength(0);
  });
  it("un paiement Mobile Money négatif, nul, non numérique ou infini est refusé", async () => {
    for (const amount of [-5000, 0, "abc", null, Infinity, NaN]) {
      const r = await call("cash1", "checkout", sale({ payments: [{ method: "wave", amount, reference: "ABCDEF" }, { method: "cash", amount: 6000 }] }));
      expect(r.status, String(amount)).toBe(400);
    }
    expect(st.rows("sales")).toHaveLength(0);
  });
  it("un bon d'achat négatif est refusé avant toute écriture", async () => {
    const r = await call("cash1", "checkout", sale({ payments: [{ method: "voucher", amount: -4000, reference: "BON1" }, { method: "cash", amount: 5000 }] }));
    expect(r.status).toBeGreaterThanOrEqual(400); expect(r.status).toBeLessThan(500); expect(st.rows("sales")).toHaveLength(0);
  });
  it("une vente normale (espèces, ou espèces + crédit positifs) passe toujours", async () => {
    expect((await call("cash1", "checkout", sale())).status).toBe(200);
    const r = await call("cash1", "checkout", sale({ customerId: "c1", payments: [{ method: "cash", amount: 400 }, { method: "credit", amount: 600 }] }));
    expect(r.status, JSON.stringify(r.body)).toBe(200); expect((await st.get("customers", "c1"))?.creditBalance).toBe(30600);
  });
});

describe("S8-b — points de fidélité", () => {
  it("des points négatifs sont refusés : ils ne gonflent ni le total ni le solde de points", async () => {
    const r = await call("cash1", "checkout", sale({ customerId: "c1", redeemPoints: -1000 }));
    expect(r.status).toBe(400); expect((await st.get("customers", "c1"))?.points).toBe(100); expect(st.rows("sales")).toHaveLength(0);
  });
});

describe("S8-b — vente d'un autre commerce", () => {
  it("rejouer l'identifiant d'une vente payée d'un autre commerce ne révèle ni numéro ni existence", async () => {
    const mine = sale({ clientId: "client-secret-0001" }); expect((await call("cash1", "checkout", mine)).status).toBe(200);
    await st.create("products", "p2", "tenants8b2", { tenantId: "tenants8b2", shopId: "shops8b2", name: "Sucre", price: 500, minStock: 1 });
    const r = await call("ownB", "checkout", { ...mine, lines: [{ productId: "p2", qty: 1 }] }, "tenants8b2", "shops8b2");
    expect(r.status).toBe(409); expect(JSON.stringify(r.body)).not.toMatch(/number|duplicate|saleId/);
  });
  it("le rejeu légitime d'une vente par le même commerce reste idempotent", async () => {
    const mine = sale({ clientId: "client-idem-0001" }); const a = await call("cash1", "checkout", mine); const b = await call("cash1", "checkout", mine);
    expect(a.status).toBe(200); expect(b.status).toBe(200); expect(b.body.data.duplicate).toBe(true); expect(b.body.data.number).toBe(a.body.data.number);
  });
});
