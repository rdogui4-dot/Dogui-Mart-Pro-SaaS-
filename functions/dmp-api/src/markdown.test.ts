import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore } from "./memory-store";
import { handle } from "./main";
import { markdownDiscount, suggestedPct, validPaliers, DEFAULT_PALIERS } from "../../../src/domain/markdown";

const T = "tenantmarque1";
let st: MemoryStore; let shop = ""; let pid = ""; let lotA = ""; let n = 0;
const call = (user: string, action: string, payload: object = {}) => handle(st, user, { action, tenantId: T, shopId: shop, payload });
const ok = async (p: Promise<any>) => { const r = await p; expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body.data; };
const day = (d: number) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
const sell = (qty: number, amount: number, extra: object = {}) => call("own", "checkout", { clientId: `vente-${++n}-abcdefgh`, soldAt: new Date().toISOString(), lines: [{ productId: pid, qty, ...extra }], payments: [{ method: "cash", amount }] });

beforeEach(async () => {
  st = new MemoryStore(); shop = ""; n = 0;
  await st.grant(T, "own", ["owner"], []);
  await st.create("subscriptions", T, T, { tenantId: T, plan: "pro", period: "month", status: "paid", renewsAt: new Date(Date.now() + 864e6).toISOString() });
  shop = (await ok(call("own", "shop.create", { name: "Test" }))).shopId;
  await st.grant(T, "cais", ["cashier"], [shop]);
  await st.create("staff", "cais", T, { tenantId: T, userId: "cais", name: "cais", role: "cashier", shopIds: JSON.stringify([shop]), active: true });
  pid = (await ok(call("own", "article.save", { data: { name: "Yaourt", price: 1000, cost: 600, tracking: "lot", sku: "YAO", barcode: "YAO0" } }))).id;
  lotA = (await ok(call("own", "lot.receive", { productId: pid, lotNo: "A", qty: 2, expiresAt: day(5) }))).lotId;
  await ok(call("own", "lot.receive", { productId: pid, lotNo: "B", qty: 10, expiresAt: day(60) }));
});

describe("démarque de péremption", () => {
  it("paliers et remise par lot", () => {
    expect(suggestedPct(40, DEFAULT_PALIERS)).toBeNull(); expect(suggestedPct(20, DEFAULT_PALIERS)).toBe(20); expect(suggestedPct(3, DEFAULT_PALIERS)).toBe(50);
    expect(markdownDiscount(3000, 3, [{ qty: 2, pct: 50 }, { qty: 10, pct: 0 }])).toBe(1000);
    expect(validPaliers([{ days: 7, pct: 95 }])).toBeNull(); expect(validPaliers([{ days: 7, pct: 10 }, { days: 7, pct: 20 }])).toBeNull();
  });
  it("rien ne change sans confirmation ; la vente ne remise que la part du lot démarqué", async () => {
    const board = await ok(call("own", "markdown.board")); expect(board.items).toHaveLength(1); expect(board.items[0]).toMatchObject({ lotNo: "A", suggested: 50, pct: 0, qty: 2 });
    expect((await ok(call("cais", "markdown.till"))).items).toEqual([]);
    expect((await call("cais", "markdown.set", { lotId: lotA, pct: 50 })).status).toBe(403);
    await ok(call("own", "markdown.set", { lotId: lotA, pct: 50 }));
    expect((await ok(call("cais", "markdown.till"))).items[0].lots).toEqual([{ qty: 2, pct: 50 }, { qty: 10, pct: 0 }]);
    expect((await sell(3, 1000, { seenMarkdown: 3000, discountPct: 0 })).status).toBe(409);
    expect((await sell(1, 450, { seenMarkdown: 500, discountPct: 10 })).status).toBe(400);
    await ok(sell(3, 2000, { seenMarkdown: 1000 }));
    const sale = st.rows("sales").at(-1)!; expect(Number(sale.total)).toBe(2000);
  });
  it("une caisse hors ligne qui affichait le plein tarif n'est pas rejetée ; lot périmé non démarquable", async () => {
    await ok(call("own", "markdown.set", { lotId: lotA, pct: 20 }));
    await ok(sell(1, 1000, { seenMarkdown: 0 })); await ok(call("own", "markdown.set", { lotId: lotA, pct: 0 }));
    await ok(sell(1, 800, { seenMarkdown: 200 })); // retirée après affichage : le prix montré au client est respecté
    const old = (await ok(call("own", "lot.receive", { productId: pid, lotNo: "P", qty: 1, expiresAt: day(-1) }))).lotId;
    expect((await call("own", "markdown.set", { lotId: old, pct: 10 })).status).toBe(409);
    expect((await call("cais", "markdown.paliers.save", { paliers: [{ days: 7, pct: 10 }] })).status).toBe(403);
  });
});
