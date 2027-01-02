/** SEC-C4-11 / SEC-C4-13 — Batterie d'autorisation sur 100 % des actions de dmp-api.
 *  La liste vient de `Object.keys(ACTIONS)` : une action ajoutée plus tard est testée d'office, et le test échoue tant qu'elle n'est pas refusée à au moins une catégorie d'appelant
 *  (ou explicitement justifiée dans EXEMPTES). Scénarios : sans identité, non-membre, autre commerce, boutique non affectée / inexistante, consultant, module manquant, rôle insuffisant. */
import { beforeAll, describe, expect, it } from "vitest";
import { MemoryStore } from "./memory-store";
import { handle } from "./main";
import { ACTIONS, TENANT_LEVEL } from "./handlers";
import { PUBLIC_ACTIONS } from "./invites";
import { READ_ACTIONS } from "./viewer";
import { MODULES } from "../../../src/domain/access";

const T = "tenantmat001", T2 = "tenantmat002";
const ALL = Object.keys(ACTIONS);
const PLATFORM_OPEN = new Set(["platform.me"]); // répond seulement { admin: boolean } : sert à l'interface à savoir si elle doit afficher l'administration
const PLATFORM = ALL.filter((a) => a.startsWith("platform.") && !PLATFORM_OPEN.has(a));
const TENANT_ACTIONS = ALL.filter((a) => !PUBLIC_ACTIONS.has(a) && !a.startsWith("platform."));
const PLATFORM_ALL = ALL.filter((a) => a.startsWith("platform."));
const SHOP_ACTIONS = TENANT_ACTIONS.filter((a) => !TENANT_LEVEL.has(a));
/** Actions qu'aucune sonde générique ne refuse : contrôle fait APRÈS la validation de la charge, ou accès voulu pour tout membre. Chacune a son test dédié plus bas. */
const EXEMPTES: Record<string, string> = {
  "price.summary": "appelée par l'Accueil de tous : sans droit sur les prix elle répond { allowed: false } sans aucune donnée (un 403 remplirait le journal de sécurité) : price-summary.test",
  "loss.declare": "Caisse OU Stock (un vendeur signale une casse) ; refus sans les deux : losses.test", "loss.list": "idem ; un non-validateur ne voit que ses signalements, sans coût",
  "entity.save": "contrôle par table (module) après validation du nom de table",
  "dashboard.report": "contrôle par espace/rapport après validation du type de rapport",
  "subscription.get": "état de l'abonnement lisible par tout membre du commerce (l'interface en a besoin pour se verrouiller)",
};

let st: MemoryStore; let A = "", B = "", C = "";
const U: Record<string, string> = {};
const setAccess = async (userId: string, modules: readonly string[]) => { await okData(run("own", "staff.update", T, "", { userId, access: [...modules] })); };
const env = { admins: ["root"] };
const run = (user: string | undefined, action: string, tenant: string, shop: string, payload: unknown = {}) => handle(st, user, { action, tenantId: tenant, shopId: shop, payload }, env) as Promise<{ status: number; body: any }>;
const okData = async (p: Promise<{ status: number; body: any }>) => { const r = await p; expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body.data; };
const shopFor = (a: string, shop = A) => (TENANT_LEVEL.has(a) ? "" : shop);

beforeAll(async () => {
  st = new MemoryStore();
  await st.grant(T, "own", ["owner"], []); await st.grant(T2, "own2", ["owner"], []); await st.grant(T, "root", ["owner"], []);
  A = (await okData(run("own", "shop.create", T, "", { name: "Dakar" }))).shopId; B = (await okData(run("own", "shop.create", T, "", { name: "Thiès" }))).shopId; C = (await okData(run("own2", "shop.create", T2, "", { name: "Lomé" }))).shopId;
  const mk = async (username: string, role: string, access: string[]) => (await okData(run("own", "staff.create", T, "", { name: username, username, password: "motdepasse1", role, shopIds: [A], access }))).userId as string;
  U.manager = await mk("mgr.all", "manager", [...MODULES]); U.cashier = await mk("cash.pos", "cashier", ["pos"]); U.viewer = await mk("viewer.a", "viewer", ["reports"]);
  U.probe = await mk("probe.mod", "manager", [...MODULES]);
});

describe("couverture mesurée", () => {
  it("le nombre d'actions est connu et chaque action est dans une catégorie", () => {
    expect(ALL.length).toBeGreaterThan(400); expect(PLATFORM_ALL.length + PUBLIC_ACTIONS.size + TENANT_ACTIONS.length).toBe(ALL.length);
    expect([...PUBLIC_ACTIONS].sort()).toEqual(["health.ping", "invite.accept", "invite.peek"]);
  });
});

describe("1. sans identité : refusé (401) sur toute action non publique", () => {
  it(`${ALL.length - 3} actions`, async () => {
    const bad: string[] = [];
    for (const a of ALL.filter((x) => !PUBLIC_ACTIONS.has(x))) { const r = await run(undefined, a, T, shopFor(a)); if (r.status !== 401) bad.push(`${a}=${r.status}`); }
    expect(bad).toEqual([]);
  });
  it("une action inconnue ou héritée du prototype est refusée", async () => {
    for (const a of ["constructor", "toString", "__proto__", "hasOwnProperty", "nope", ""]) expect((await run("own", a, T, A)).status, a).toBe(400);
    expect((await run("own", 42 as any, T, A)).status).toBe(400);
  });
});

describe("2. non-membre du commerce : refusé (403)", () => {
  it("toute action de commerce ; platform.* refusé aussi (non-administrateur)", async () => {
    const bad: string[] = [];
    for (const a of [...TENANT_ACTIONS, ...PLATFORM]) { const r = await run("stranger", a, T, shopFor(a)); if (r.status !== 403) bad.push(`${a}=${r.status}`); }
    expect(bad).toEqual([]);
  });
});

describe("3. propriétaire d'un AUTRE commerce : refusé (403) sur toute action", () => {
  it("jamais d'accès croisé", async () => {
    const bad: string[] = [];
    for (const a of TENANT_ACTIONS) { const r = await run("own2", a, T, shopFor(a, A)); if (r.status !== 403) bad.push(`${a}=${r.status}`); }
    expect(bad).toEqual([]);
  });
  it("une boutique d'un autre commerce, présentée avec notre commerce : introuvable (404), même pour un propriétaire", async () => {
    const bad: string[] = [];
    for (const a of SHOP_ACTIONS) { const r = await run("own", a, T, C); if (r.status !== 404) bad.push(`${a}=${r.status}`); }
    expect(bad).toEqual([]);
  });
});

describe("4. boutique non affectée : refusé (403) pour un employé, toutes les actions de boutique", () => {
  it(`${SHOP_ACTIONS.length} actions`, async () => {
    const bad: string[] = [];
    for (const a of SHOP_ACTIONS) { const r = await run(U.manager!, a, T, B); if (r.status !== 403) bad.push(`${a}=${r.status}`); }
    expect(bad).toEqual([]);
  });
});

describe("5. consultant (lecture seule) : toute action hors consultation est refusée", () => {
  it("refus par défaut, y compris les actions ajoutées plus tard", async () => {
    const bad: string[] = [];
    const writes = TENANT_ACTIONS.filter((a) => !READ_ACTIONS.has(a));
    for (const a of writes) { const r = await run(U.viewer!, a, T, shopFor(a)); if (r.status !== 403) bad.push(`${a}=${r.status}`); }
    expect(bad).toEqual([]); expect(writes.length).toBeGreaterThan(250);
  });
  it("toute action de la liste de consultation existe vraiment (pas de nom mort)", () => { for (const a of READ_ACTIONS) expect(Object.hasOwn(ACTIONS, a), a).toBe(true); });
});

describe("6. module manquant ou rôle insuffisant : chaque action refuse au moins une catégorie d'appelant", () => {
  it("couverture 100 % des actions de commerce (hors exemptions justifiées)", async () => {
    const refused = new Map<string, string>(); const uncovered: string[] = [];
    const todo = TENANT_ACTIONS.filter((a) => !Object.hasOwn(EXEMPTES, a));
    const sweep = async (label: string, u: string) => { for (const a of todo) if (!refused.has(a)) { const r = await run(u, a, T, shopFor(a)); if (r.status === 403) refused.set(a, label); } };
    await sweep("gérant tous modules", U.manager!); await sweep("caissier (caisse seule)", U.cashier!);
    for (const m of MODULES) { await setAccess(U.probe!, MODULES.filter((x) => x !== m)); await sweep(`sans ${m}`, U.probe!); }
    for (const a of todo) if (!refused.has(a)) uncovered.push(a);
    expect(uncovered, "actions qu'aucun appelant non autorisé ne voit refuser : à classer ou à corriger").toEqual([]);
    const tested = refused.size + Object.keys(EXEMPTES).length + 0; expect(tested).toBe(TENANT_ACTIONS.length);
    const ownerOnly = [...refused].filter(([, l]) => l === "gérant tous modules").length; expect(ownerOnly).toBeGreaterThan(30); // actions réservées au propriétaire
  });
  it("les actions du propriétaire seul sont refusées au gérant ET au caissier", async () => {
    for (const a of ["staff.create", "staff.update", "staff.resetPassword", "shop.create", "tenant.init", "security.events", "security.status", "subscription.checkout", "expense.settings", "ic.period.reopen"]) {
      expect((await run(U.manager!, a, T, shopFor(a))).status, `gérant ${a}`).toBe(403); expect((await run(U.cashier!, a, T, shopFor(a))).status, `caissier ${a}`).toBe(403);
    }
  });
  it("platform.* : un propriétaire de commerce non administrateur est refusé", async () => {
    for (const a of PLATFORM) expect((await run("own", a, "", "")).status, a).toBe(403);
    const me = await run("own", "platform.me", "", ""); expect(me.status).toBe(200); expect(me.body.data).toEqual({ admin: false }); // ne révèle rien d'autre
    expect((await run("root", "platform.me", "", "")).body.data).toEqual({ admin: true });
  });
});

describe("7. exemptions justifiées : chacune a son contrôle propre", () => {
  it("entity.save : refus par table selon le module", async () => {
    const want: Record<string, string> = { customers: "customers", suppliers: "purchases", products: "stock" };
    for (const [table, m] of Object.entries(want)) { await setAccess(U.probe!, MODULES.filter((x) => x !== m)); expect((await run(U.probe!, "entity.save", T, A, { table, data: { name: "X" } })).status, `${table} sans ${m}`).toBe(403); }
    expect((await run(U.cashier!, "entity.save", T, A, { table: "suppliers", data: { name: "X" } })).status).toBe(403);
    expect((await run("own", "entity.save", T, A, { table: "sales", data: {} })).status).toBe(400); // table hors liste
    expect((await run("own", "entity.save", T, A, { table: "constructor", data: {} })).status).toBe(400);
  });
  it("dashboard.report : un type inconnu est rejeté ; le rapport commercial est refusé sans le module de caisse (ou sans l'option Pro)", async () => {
    expect((await run("own", "dashboard.report", T, A, { kind: "nope" })).status).toBe(400);
    await setAccess(U.probe!, MODULES.filter((x) => x !== "pos")); expect([402, 403]).toContain((await run(U.probe!, "dashboard.report", T, A, { kind: "commercial" })).status); // 402 : fonction Pro non incluse dans la formule d'essai ; 403 : module manquant
  });
  it("subscription.get : lisible par un membre, jamais par un étranger ou un autre commerce (cf. scénarios 2 et 3)", async () => {
    expect((await run(U.cashier!, "subscription.get", T, "")).status).toBe(200); expect((await run("stranger", "subscription.get", T, "")).status).toBe(403);
  });
});

describe("8. les refus sont journalisés au bon endroit", () => {
  it("événements de refus présents : sans identité, non-membre, boutique, consultant, refus de droit", () => {
    const kinds = new Set(st.rows("security_events").map((r) => String(r.kind)));
    for (const k of ["access.denied.unauthenticated", "access.denied.not_member", "access.denied.shop", "access.denied.readonly", "access.denied.forbidden", "access.denied.platform"]) expect(kinds.has(k), k).toBe(true);
  });
  it("un étranger n'écrit jamais dans le journal du commerce visé", () => {
    const tenantRows = st.rows("security_events").filter((r) => r.tenantId === T && /not_member|unauthenticated/.test(String(r.kind))); expect(tenantRows).toEqual([]);
  });
});

describe("9. fuzz léger (SEC-C4-13) : charges hostiles sur toutes les actions, jamais d'erreur 500", () => {
  const deep = (n: number) => { let o: any = { v: 1 }; for (let i = 0; i < n; i++) o = { a: o }; return o; };
  const HOSTILE: [string, unknown][] = [
    ["null", null], ["tableau", []], ["texte", "x"], ["nombre énorme", 1e308], ["négatif", -1], ["NaN", Number.NaN], ["longue chaîne", "A".repeat(200_000)],
    ["JSON profond", deep(300)], ["Unicode caché", { name: "a\u202e\u200bb", note: "\u{e0041}" }], ["prototype", JSON.parse('{"__proto__":{"admin":true},"constructor":{"prototype":{"x":1}}}')],
    ["champs numériques hostiles", { qty: -5, amount: 1e308, price: "abc", limit: 1e9, from: "pas-une-date", to: {}, days: -1, shopId: [], id: {}, table: [] }],
    ["tableaux géants", { lines: Array.from({ length: 5000 }, () => ({ productId: "x", qty: 1 })), shopIds: Array.from({ length: 5000 }, (_, i) => `s${i}`) }],
  ];
  it("propriétaire (tous droits) : toute réponse est un refus ou un succès propre (< 500)", async () => {
    const bad: string[] = [];
    for (const a of TENANT_ACTIONS) for (const [label, p] of HOSTILE) {
      const r = await run("own", a, T, shopFor(a), p).catch((e) => ({ status: 599, body: { error: String(e) } }));
      if (r.status >= 500) bad.push(`${a} / ${label} = ${r.status} ${String(r.body?.error ?? "").slice(0, 60)}`);
    }
    expect(bad).toEqual([]);
  }, 300_000);
});
