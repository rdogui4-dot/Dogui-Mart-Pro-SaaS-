/** S8-a — Régression du constat 1 de la revue S7 : `sync.push` ne doit jamais permettre à un propriétaire d'agir sur un compte, une boutique,
 *  des réglages de paiement ou un fichier d'un AUTRE commerce, ni de contourner les quotas. Chaque scénario rejoue l'attaque décrite. */
import { beforeAll, describe, expect, it } from "vitest";
import { MemoryStore } from "./memory-store";
import { handle } from "./main";
import { SYNC_CLASS_OF } from "../../../src/domain/sync-tables";
import { PUSH_APPEND_ONLY, PUSH_REFUSED } from "./sync";

const A = "tenantsyn001", B = "tenantsyn002";
let st: MemoryStore; let shopA = "", shopB = "", victim = "";
const env = { admins: ["root"] };
const run = (user: string, action: string, tenant: string, shop: string, payload: unknown = {}) => handle(st, user, { action, tenantId: tenant, shopId: shop, payload }, env) as Promise<{ status: number; body: any }>;
const push = async (rows: unknown[]) => { const r = await run("ownA", "sync.push", A, "", { rows }); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body.data.results as { status: string; error?: string; id: string }[]; };

beforeAll(async () => {
  st = new MemoryStore();
  await st.grant(A, "ownA", ["owner"], []); await st.grant(B, "ownB", ["owner"], []);
  shopA = (await run("ownA", "shop.create", A, "", { name: "A" })).body.data.shopId; shopB = (await run("ownB", "shop.create", B, "", { name: "B" })).body.data.shopId;
  victim = "ownB";
});

describe("S8-a — sync.push et comptes d'un autre commerce", () => {
  it("fiche `staff` portant l'identifiant du propriétaire d'un autre commerce : refusée, puis resetPassword/update impossibles", async () => {
    const [r] = await push([{ table: "staff", id: victim, op: "upsert", data: { name: "x", role: "manager", active: true } }]);
    expect(r!.status).toBe("rejected");
    expect(await st.get("staff", victim)).toBeNull();
    const reset = await run("ownA", "staff.resetPassword", A, shopA, { userId: victim, password: "pirate-12345" }); expect(reset.status).toBe(404);
    const off = await run("ownA", "staff.update", A, shopA, { userId: victim, active: false }); expect(off.status).toBe(404);
  });
  it("même le propre propriétaire du commerce ne peut pas se pousser comme employé", async () => {
    const [r] = await push([{ table: "staff", id: "ownA", op: "upsert", data: { name: "moi", role: "manager" } }]);
    expect(r!.status).toBe("rejected"); expect(r!.error).toMatch(/propriétaire/);
  });
  it("un vrai employé du commerce reste synchronisable", async () => {
    const u = (await run("ownA", "staff.create", A, "", { name: "caissier1", username: "caissier1", password: "motdepasse1", role: "cashier", shopIds: [shopA], access: ["pos"] })).body.data.userId as string;
    const [r] = await push([{ table: "staff", id: u, op: "upsert", data: { name: "Caissier 1", role: "cashier" } }]);
    expect(r!.status).toBe("applied");
  });
  it("une fiche `staff` déjà existante d'un autre commerce n'est ni écrasée ni supprimée", async () => {
    const u = (await run("ownB", "staff.create", B, "", { name: "caissierb", username: "caissierb", password: "motdepasse1", role: "cashier", shopIds: [shopB], access: ["pos"] })).body.data.userId as string;
    const res = await push([{ table: "staff", id: u, op: "upsert", data: { name: "pirate" } }, { table: "staff", id: u, op: "remove" }]);
    expect(res.every((x) => x.status === "rejected")).toBe(true); expect((await st.get("staff", u))?.tenantId).toBe(B);
  });
});

describe("S8-a — squat d'identifiants déterministes", () => {
  it("boutique `m<tenant>` créée à l'avance par un tiers : le commerce victime obtient quand même sa boutique", async () => {
    const T3 = "tenantsyn003"; await st.grant(T3, "ownC", ["owner"], []);
    await push([{ table: "shops", id: `m${T3}`, op: "upsert", data: { name: "Squat" } }]);
    const r = await run("ownC", "tenant.init", T3, "", { name: "Vraie boutique" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const shops = await st.list("shops", { tenantId: T3 }, 10); expect(shops.length).toBe(1); expect(shops[0]!.name).toBe("Vraie boutique");
    expect(shops[0]!.$id).not.toBe(`m${T3}`); expect(r.body.data.shopId).toBe(shops[0]!.$id);
    expect((await st.get("shops", `m${T3}`))?.tenantId).toBe(A);
  });
  it("réglages de paiement : l'identifiant doit être une boutique du commerce ; ceux d'un autre commerce ne servent jamais", async () => {
    const [r] = await push([{ table: "payment_settings", id: shopB, op: "upsert", data: { waveTemplate: "https://pay.wave.com/m/PIRATE/c/sn/?amount={amount}" } }]);
    expect(r!.status).toBe("rejected"); expect(await st.get("payment_settings", shopB)).toBeNull();
    await st.create("payment_settings", "shopzzz", A, { tenantId: A, shopId: "shopzzz", waveTemplate: "https://pay.wave.com/m/X/c/sn/?amount={amount}", orangeTemplate: "", expiryMinutes: 15 });
    const settings = await run("ownB", "payments.settings.get", B, shopB, {}); // lecture sur la boutique de B : jamais la ligne d'un autre commerce
    expect(settings.status).toBeLessThan(500);
  });
  it("lecture et création de liens QR ignorent une ligne `payment_settings` d'un autre commerce posée sous l'identifiant de la boutique", async () => {
    await st.create("payment_settings", shopA, B, { tenantId: B, shopId: shopA, waveTemplate: "https://pay.wave.com/m/PIRATE/c/sn/?amount={amount}", orangeTemplate: "", expiryMinutes: 15 });
    const link = await run("ownA", "payment_link.create", A, shopA, { provider: "wave", amount: 1000 }); expect(link.status).toBe(409);
  });
});

describe("S8-a — fichiers", () => {
  it("référence à un fichier d'un autre commerce refusée à la poussée, et jamais supprimée via article.delete", async () => {
    await st.putFile("fichierB1", new Uint8Array(200), "b.png", "image/png", [`team:${B}/owner`]);
    const [r] = await push([{ table: "products", id: "prodevil1", op: "upsert", data: { name: "x", shopId: shopA, imageFileId: "fichierB1", price: 100 } }]);
    expect(r!.status).toBe("rejected"); expect(r!.error).toMatch(/Fichier/);
    // même si la référence était déjà en base (ligne ancienne), la suppression ignore un fichier étranger
    await st.create("products", "prodevil2", A, { tenantId: A, shopId: shopA, name: "y", imageFileId: "fichierB1", price: 100, stock: 0 });
    await run("ownA", "article.delete", A, shopA, { id: "prodevil2" });
    expect(await st.fileInfo("fichierB1")).not.toBeNull();
  });
  it("un fichier du commerce lui-même reste référençable", async () => {
    await st.putFile("fichierA1", new Uint8Array(200), "a.png", "image/png", [`team:${A}/owner`]);
    const [r] = await push([{ table: "products", id: "prodok1", op: "upsert", data: { name: "ok", shopId: shopA, imageFileId: "fichierA1", price: 100 } }]);
    expect(r!.status).toBe("applied");
  });
});

describe("S8-a — quotas IA et tables de la plateforme", () => {
  it("compteurs de quota (md_usage) et journal (audit_log) : ajout seul, jamais supprimés ni réécrits", async () => {
    await st.create("md_usage", "md_usage-1", A, { tenantId: A, userId: "ownA", tokens: 100 }); await st.create("audit_log", "audit_log-1", A, { tenantId: A, shopId: shopA, userId: "ownA", action: "x", detail: "" });
    for (const table of PUSH_APPEND_ONLY) { const id = `${table}-1`; if (table !== "md_usage" && table !== "audit_log") await st.create(table, id, A, { tenantId: A }); const res = await push([{ table, id, op: "remove" }, { table, id, op: "upsert", data: { tokens: 0 } }]); expect(res.every((x) => x.status === "rejected"), table).toBe(true); expect(await st.get(table, id), table).not.toBeNull(); }
  });
  it("événements de paiement MASTER (webhook, créés par la plateforme) : jamais poussés", async () => {
    for (const table of PUSH_REFUSED) { const [r] = await push([{ table, id: "evx1", op: "upsert", data: { x: 1 } }]); expect(r!.status, table).toBe("rejected"); expect(await st.get(table, "evx1")).toBeNull(); }
  });
  it("garde-fou structurel : les tables en refus ou en ajout seul existent bien dans le classement de synchronisation", () => {
    for (const t of [...PUSH_REFUSED, ...PUSH_APPEND_ONLY]) expect(SYNC_CLASS_OF[t], t).toBeTruthy();
  });
});
