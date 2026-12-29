/** S8-f — Régression des points bas du constat 10 de la revue S7 : garde IA contournée par un caractère invisible, approbation non liée au panier, clés de prototype dans la synchronisation. */
import { describe, expect, it } from "vitest";
import { MemoryStore } from "./memory-store";
import { handle } from "./main";
import { claimApproval } from "./pos-pro";
import { detectSecrets } from "../../../src/domain/ai-guard";
import { syncClass, SYNC_CLASS_OF } from "../../../src/domain/sync-tables";
import type { Ctx } from "./store";

const T = "tenants8f01", S = "shops8f01";
const key = "sk-" + "A".repeat(10) + "B".repeat(10); // fausse clé de test, jamais une vraie

describe("S8-f — garde IA : secret coupé par un caractère invisible", () => {
  it("le secret est détecté même avec des caractères invisibles ou de contrôle du sens de lecture au milieu", () => {
    const hidden = [String.fromCodePoint(0x200b), String.fromCodePoint(0x00ad), String.fromCodePoint(0xfeff), String.fromCodePoint(0x202e), String.fromCodePoint(0xe0041)];
    expect(detectSecrets(`voici ${key}`).length).toBeGreaterThan(0);
    for (const h of hidden) expect(detectSecrets(`voici ${key.slice(0, 6)}${h}${key.slice(6)} merci`).length, `U+${h.codePointAt(0)!.toString(16)}`).toBeGreaterThan(0);
  });
  it("un texte ordinaire n'est pas bloqué", () => { expect(detectSecrets("Combien de ventes cette semaine ?")).toEqual([]); });
});

describe("S8-f — approbation non liée au panier", () => {
  const ctx = { tenantId: T, shopId: S, userId: "cais", roles: ["cashier"], admin: false } as unknown as Ctx;
  const seed = async (refId: string) => { const st = new MemoryStore(); await st.create("pos_approvals", "ap1", T, { tenantId: T, shopId: S, kind: "discount", status: "approved", requestedBy: "cais", refId, expiresAt: new Date(Date.now() + 60_000).toISOString() }); return st; };
  it("une approbation sans référence ne sert plus pour un panier : refusée", async () => { await expect(claimApproval(await seed(""), ctx, "ap1", "discount", "sale1", "fp-panier")).rejects.toThrow(/non liée/); });
  it("une approbation accordée pour un autre panier : refusée", async () => { await expect(claimApproval(await seed("fp-autre"), ctx, "ap1", "discount", "sale1", "fp-panier")).rejects.toThrow(/autre panier/); });
  it("une approbation liée au bon panier : acceptée", async () => { const ops = await claimApproval(await seed("fp-panier"), ctx, "ap1", "discount", "sale1", "fp-panier"); expect(ops.length).toBeGreaterThan(0); });
});

describe("S8-f — clés de prototype dans la synchronisation", () => {
  it("« constructor », « __proto__ », « toString » ne sont pas des tables", () => { for (const t of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"]) { expect(syncClass(t), t).toBeNull(); expect(Object.hasOwn(SYNC_CLASS_OF, t)).toBe(false); } expect(syncClass("sales")).toBe("local"); });
  it("sync.push et sync.pull les rejettent proprement (jamais d'erreur 500)", async () => {
    const st = new MemoryStore(); await st.addShop(T, S); await st.grant(T, "own", ["owner"], []);
    const run = (action: string, payload: unknown) => handle(st, "own", { action, tenantId: T, shopId: "", payload }, { admins: [], cloud: true }) as Promise<{ status: number; body: any }>;
    const push = await run("sync.push", { rows: ["constructor", "__proto__", "toString"].map((table) => ({ table, id: "abc12345", op: "upsert", data: { x: 1 } })) });
    expect(push.status).toBe(200); expect(push.body.data.results.every((r: any) => r.status === "rejected")).toBe(true);
    for (const table of ["constructor", "__proto__", "toString"]) expect((await run("sync.pull", { table })).status, table).toBe(400);
  });
});
