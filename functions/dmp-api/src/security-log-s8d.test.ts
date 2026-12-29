/** S8-d — Régression du constat 4 de la revue S7 : le journal de sécurité ne doit pas être saturé ni rendu aveugle par un tiers (y compris sans compte). */
import { beforeEach, describe, expect, it } from "vitest";
import { MemoryStore } from "./memory-store";
import { handle } from "./main";
import { PLATFORM_JOURNAL, _resetThrottle, readJournal, recordSecurityEvent } from "./security-log";

const T = "tenants8d01";
let st: MemoryStore;
const call = (user: string | undefined, action: string, tenant: string, payload: unknown = {}) => handle(st, user, { action, tenantId: tenant, shopId: "", payload }, { admins: ["root"], cloud: true }) as Promise<{ status: number; body: any }>;
const platformRows = async () => (await readJournal(st, PLATFORM_JOURNAL)).rows;

beforeEach(async () => { _resetThrottle(); st = new MemoryStore(); await st.grant(T, "own", ["owner"], []); });

describe("S8-d — refus d'un étranger : regroupés par utilisateur", () => {
  it("un étranger qui invente 40 identifiants de commerce ne crée qu'UN événement (et non 40)", async () => {
    for (let i = 0; i < 40; i++) expect((await call("intrus", "security.events", `faux${i}`)).status).toBe(403);
    const rows = (await platformRows()).filter((r) => r.kind === "access.denied.not_member");
    expect(rows.length).toBe(1);
  });
  it("un appelant sans identité ne crée qu'un événement par fenêtre", async () => {
    for (let i = 0; i < 30; i++) await call(undefined, `action.inconnue${i}`, T);
    expect((await platformRows()).filter((r) => r.kind === "access.denied.unauthenticated").length).toBeLessThanOrEqual(1);
  });
});

describe("S8-d — plafond horaire", () => {
  it("1 000 utilisateurs distincts (sessions anonymes) : au plus 120 événements écrits par heure et par type", async () => {
    for (let i = 0; i < 1000; i++) await recordSecurityEvent(st, { tenantId: "", kind: "access.denied.not_member", outcome: "denied", actorId: `anon${i}`, target: "x", throttleKey: `anon${i}`, source: "cloud" });
    const n = (await platformRows()).filter((r) => r.kind === "access.denied.not_member").length; expect(n).toBe(120);
    const j = await readJournal(st, PLATFORM_JOURNAL); expect(j.chain.ok, j.chain.problems.join()).toBe(true);
  });
  it("le plafond ne touche pas les événements d'un commerce légitime (refus d'un employé, succès)", async () => {
    for (let i = 0; i < 1000; i++) await recordSecurityEvent(st, { tenantId: "", kind: "access.denied.not_member", outcome: "denied", actorId: `anon${i}`, target: "x", throttleKey: `anon${i}`, source: "cloud" });
    const id = await recordSecurityEvent(st, { tenantId: T, kind: "access.denied.forbidden", outcome: "denied", actorId: "emp1", target: "sale.refund", throttleKey: "emp1|sale.refund", source: "cloud" });
    expect(id).not.toBeNull();
  });
});

describe("S8-d — reprise après échec d'écriture", () => {
  it("une écriture en échec ne fige pas le regroupement : le refus suivant est écrit", async () => {
    const real = st.batch.bind(st); let fail = true; st.batch = (async (ops: any) => { if (fail) { fail = false; throw new Error("panne simulée"); } return real(ops); }) as typeof st.batch;
    const ev = { tenantId: T, kind: "access.denied.forbidden" as const, outcome: "denied" as const, actorId: "emp1", target: "x", throttleKey: "emp1|x", source: "cloud" as const };
    expect(await recordSecurityEvent(st, ev)).toBeNull(); expect(await recordSecurityEvent(st, ev)).not.toBeNull();
  });
});

describe("S8-d — journal de plus de 5 000 événements : la fin reste visible et vérifiée", () => {
  const fill = async (n: number) => { for (let i = 0; i < n; i++) await recordSecurityEvent(st, { tenantId: T, kind: "staff.update", outcome: "accepted", actorId: "own", actorRole: "owner", target: `u${i}`, source: "cloud" }); };
  it("au-delà de la limite de lecture, les événements récents sont lus, la chaîne vérifiée et le total exact", async () => {
    const real = st.scan.bind(st); st.scan = ((table: string, where: any, opts: any = {}) => real(table, where, table === "security_events" ? { ...opts, maxRows: 50 } : opts)) as typeof st.scan; // limite abaissée pour le test
    await fill(120);
    const j = await readJournal(st, T); expect(j.truncated).toBe(true); expect(j.total).toBe(120);
    expect(Math.max(...j.rows.map((r) => Number(r.seq)))).toBe(120); expect(j.chain.ok, j.chain.problems.join()).toBe(true);
  });
  it("un événement récent supprimé après la limite de lecture est détecté", async () => {
    const real = st.scan.bind(st); st.scan = ((table: string, where: any, opts: any = {}) => real(table, where, table === "security_events" ? { ...opts, maxRows: 50 } : opts)) as typeof st.scan;
    await fill(120);
    const last = (await readJournal(st, T)).rows.find((r) => Number(r.seq) === 120)!; await st.remove("security_events", String(last.$id));
    const j = await readJournal(st, T); expect(j.chain.ok).toBe(false);
  });
  it("un événement récent falsifié après la limite de lecture est détecté", async () => {
    const real = st.scan.bind(st); st.scan = ((table: string, where: any, opts: any = {}) => real(table, where, table === "security_events" ? { ...opts, maxRows: 50 } : opts)) as typeof st.scan;
    await fill(120);
    const r = (await readJournal(st, T)).rows.find((x) => Number(x.seq) === 118)!; await st.update("security_events", String(r.$id), { target: "falsifié" });
    expect((await readJournal(st, T)).chain.ok).toBe(false);
  });
});
