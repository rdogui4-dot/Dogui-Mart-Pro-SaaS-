import { beforeAll, describe, expect, it } from "vitest";
import { generateKeyPairSync } from "node:crypto";
import { MemoryStore } from "../functions/dmp-api/src/memory-store";
import { handle } from "../functions/dmp-api/src/main";
import { TABLES } from "./schema.mjs";
import { buildBackup, decrypt, encrypt, generateKeys, keyFingerprint, sha256, verifyBackup, type BackupFiles, type Dump } from "./backup-lib";
import { restoreToMemory } from "./backup-restore-lib";

const PASS = "phrase-secrete-de-test-12";
let keys: ReturnType<typeof generateKeys>; let other: ReturnType<typeof generateKeys>;
let dump: Dump; let files: BackupFiles; let src: MemoryStore;
const T = "tenantbak001";
const run = (user: string, action: string, shop: string, payload: unknown = {}) => handle(src, user, { action, tenantId: T, shopId: shop, payload }, { admins: [] }) as Promise<{ status: number; body: any }>;
const clone = (f: BackupFiles): BackupFiles => new Map(f);
const check = (f: BackupFiles, extra: object = {}) => verifyBackup(f, { privatePem: keys.encryptionPrivate, passphrase: PASS, signingPublicPem: keys.signingPublic, now: new Date("2026-12-29T12:00:00Z"), ...extra });

beforeAll(async () => {
  keys = generateKeys({ passphrase: PASS, bits: 2048 }); other = generateKeys({ passphrase: PASS, bits: 2048 });
  src = new MemoryStore(); await src.grant(T, "own", ["owner"], []);
  const shop = (await run("own", "shop.create", "", { name: "Dakar" })).body.data.shopId as string;
  const p = (await run("own", "entity.save", shop, { table: "products", data: { name: "Marqueur-Secret-Zq81937", price: 1000 } })).body.data;
  await run("own", "stock.adjust", shop, { productId: p.id, counted: 20 });
  await run("own", "checkout", shop, { clientId: "sale-bak-000001", lines: [{ productId: p.id, qty: 2 }], payments: [{ method: "cash", amount: 2000 }] });
  await run("stranger", "staff.create", "", {}); // refus journalisé
  dump = Object.fromEntries(Object.keys(TABLES).map((t) => [t, src.rows(t) as Record<string, unknown>[]]));
  files = buildBackup(dump, { publicPem: keys.encryptionPublic, signingPrivatePem: keys.signingPrivate, signingPassphrase: PASS, now: new Date("2026-12-29T10:00:00Z") });
});

describe("chiffrement (primitives standard)", () => {
  it("aller-retour exact ; une autre clé ne déchiffre pas ; un octet modifié est détecté", () => {
    const e = encrypt("données ✓ 123", keys.encryptionPublic); expect(JSON.stringify(e)).not.toContain("données");
    expect(decrypt(e, keys.encryptionPrivate, PASS)).toBe("données ✓ 123");
    expect(() => decrypt(e, other.encryptionPrivate, PASS)).toThrow();
    expect(() => decrypt({ ...e, data: Buffer.from("x" + Buffer.from(e.data, "base64").toString("latin1").slice(1), "latin1").toString("base64") }, keys.encryptionPrivate, PASS)).toThrow();
    expect(() => decrypt({ ...e, tag: Buffer.alloc(16).toString("base64") }, keys.encryptionPrivate, PASS)).toThrow();
  });
  it("deux chiffrements du même texte diffèrent (clé et vecteur aléatoires)", () => { const text = "donnée de sauvegarde à chiffrer"; const a = encrypt(text, keys.encryptionPublic), b = encrypt(text, keys.encryptionPublic); expect(a.data).not.toBe(b.data); });
  it("phrase secrète trop courte refusée ; empreinte de clé stable", () => { expect(() => generateKeys({ passphrase: "court" })).toThrow(); expect(keyFingerprint(keys.encryptionPublic)).toBe(keyFingerprint(keys.encryptionPublic)); expect(keyFingerprint(keys.encryptionPublic)).not.toBe(keyFingerprint(other.encryptionPublic)); });
  it("la clé privée générée est protégée par phrase secrète", () => { expect(keys.encryptionPrivate).toContain("ENCRYPTED PRIVATE KEY"); expect(() => decrypt(encrypt("x", keys.encryptionPublic), keys.encryptionPrivate, "mauvaise-phrase-0000")).toThrow(); });
});

describe("sauvegarde : aucune donnée en clair", () => {
  it("seul le manifeste est lisible ; il ne contient ni ligne ni nom de client", () => {
    for (const [n, t] of files) { if (n === "manifest.json" || n === "manifest.sig") continue; expect(t, n).not.toContain("Marqueur-Secret-Zq81937"); expect(t, n).not.toContain(T); }
    const m = files.get("manifest.json")!; expect(m).not.toContain("Marqueur-Secret-Zq81937"); expect(m).toContain("tables/sales.json.enc");
  });
  it("une entrée du manifeste est une empreinte réelle du fichier", () => { const m = JSON.parse(files.get("manifest.json")!); for (const f of m.files) expect(sha256(files.get(f.name)!)).toBe(f.sha256); expect(m.files.length).toBe(Object.keys(TABLES).length); });
  it("nom de table dangereux refusé à la construction", () => { expect(() => buildBackup({ "../evil": [] }, { publicPem: keys.encryptionPublic, signingPrivatePem: keys.signingPrivate, signingPassphrase: PASS })).toThrow(); });
});

describe("vérification d'une sauvegarde (SEC-C5-07/08)", () => {
  it("sauvegarde intacte : conforme, lignes comptées, aucune alerte de signature", () => { const v = check(files); expect(v.problems).toEqual([]); expect(v.ok).toBe(true); expect(v.tables).toBe(Object.keys(TABLES).length); expect(v.rows).toBeGreaterThan(8); expect(v.createdAt).toBe("2026-12-29T10:00:00.000Z"); expect(v.warnings).toEqual([]); });
  it("sans clé publique de signature : REFUSÉ (S8-c) — une sauvegarde forgée ne passe plus pour conforme", () => { const v = verifyBackup(files, { privatePem: keys.encryptionPrivate, passphrase: PASS, now: new Date("2026-12-29T12:00:00Z") }); expect(v.ok).toBe(false); expect(v.problems.join()).toContain("clé publique de signature obligatoire"); expect(v.dump).toBeNull(); });
  it("construire une sauvegarde sans clé de signature est impossible", () => { expect(() => buildBackup({ shops: [] }, { publicPem: keys.encryptionPublic } as never)).toThrow(/Signature obligatoire/); });
  it("sauvegarde forgée par un tiers (chiffrée avec la clé publique, mais signée par une autre clé ou non signée) : refusée", () => {
    const other = generateKeys({ passphrase: "autre-phrase-secrete" });
    const forged = buildBackup({ shops: [{ $id: "x", tenantId: "t" }] }, { publicPem: keys.encryptionPublic, signingPrivatePem: other.signingPrivate, signingPassphrase: "autre-phrase-secrete", now: new Date("2026-12-29T10:00:00Z") });
    expect(check(forged).ok).toBe(false); const unsigned = clone(files); unsigned.delete("manifest.sig"); expect(check(unsigned).problems).toContain("signature du manifeste absente");
  });
  it("fraîcheur : une sauvegarde de plus de 45 jours est refusée (rejeu), sauf levée explicite ; une date future est refusée", () => {
    const later = new Date("2027-03-01T00:00:00Z"); const old = check(files, { now: later }); expect(old.ok).toBe(false); expect(old.problems.join()).toContain("trop ancienne");
    expect(check(files, { now: later, maxAgeDays: null }).ok).toBe(true); expect(check(files, { now: later, maxAgeDays: 90 }).ok).toBe(true);
    expect(check(files, { now: new Date("2026-12-20T00:00:00Z") }).problems.join()).toContain("futur");
    expect(check(files, { now: new Date("2027-01-20T00:00:00Z") }).ok).toBe(true); // 22 jours : accepté
  });
  it("étiquette d'authentification tronquée : refusée (jamais de GCM à étiquette courte)", () => { const env = encrypt("secret", keys.encryptionPublic); expect(() => decrypt({ ...env, tag: Buffer.from(env.tag, "base64").subarray(0, 4).toString("base64") }, keys.encryptionPrivate, PASS)).toThrow(/invalide/); });
  it("fichier modifié : refusé", () => { const f = clone(files); const n = "tables/sales.json.enc"; f.set(n, f.get(n)!.replace(/.$/, (c) => (c === "}" ? " }" : "}"))); const v = check(f); expect(v.ok).toBe(false); expect(v.problems.join()).toContain("empreinte différente"); expect(v.dump).toBeNull(); });
  it("fichier manquant : refusé en le nommant", () => { const f = clone(files); f.delete("tables/products.json.enc"); expect(check(f).problems).toContain("fichier manquant : tables/products.json.enc"); });
  it("manifeste modifié : signature invalide", () => { const f = clone(files); f.set("manifest.json", f.get("manifest.json")!.replace("cloud", "autre")); expect(check(f).problems.join()).toContain("signature du manifeste invalide"); });
  it("signature absente alors qu'une clé de signature est exigée : refusé", () => { const f = clone(files); f.delete("manifest.sig"); expect(check(f).problems).toContain("signature du manifeste absente"); });
  it("signature d'un autre : refusé", () => { expect(check(files, { signingPublicPem: other.signingPublic }).ok).toBe(false); });
  it("mauvaise clé de déchiffrement : refusé, sans fuite de contenu", () => { const v = check(files, { privatePem: other.encryptionPrivate }); expect(v.ok).toBe(false); expect(v.problems[0]).toContain("déchiffrement impossible"); expect(JSON.stringify(v)).not.toContain("Marqueur-Secret-Zq81937"); });
  it("nombre de lignes falsifié dans le manifeste (avec empreinte recalculée) : refusé", () => {
    const f = clone(files); const m = JSON.parse(f.get("manifest.json")!); m.files.find((x: any) => x.table === "sales").rows += 5; f.set("manifest.json", JSON.stringify(m, null, 2)); f.delete("manifest.sig"); expect(verifyBackup(f, { privatePem: keys.encryptionPrivate, passphrase: PASS }).problems.join()).toContain("nombre de lignes incohérent");
  });
  it("manifeste absent, illisible, ou chemin hostile : refusé", () => {
    const f = clone(files); f.delete("manifest.json"); expect(check(f).problems).toEqual(["manifest.json absent"]);
    const g = clone(files); g.set("manifest.json", "{pas du json"); expect(check(g).problems).toEqual(["manifest.json illisible"]);
    const h = clone(files); const m = JSON.parse(h.get("manifest.json")!); m.files[0].name = "../../etc/passwd"; h.set("manifest.json", JSON.stringify(m)); h.delete("manifest.sig"); expect(verifyBackup(h, { privatePem: keys.encryptionPrivate, passphrase: PASS }).problems.join()).toContain("nom de fichier refusé");
  });
  it("fichier non déclaré : ignoré avec avertissement", () => { const f = clone(files); f.set("tables/inconnu.json.enc", "{}"); const v = check(f); expect(v.ok).toBe(true); expect(v.warnings.join()).toContain("fichier non déclaré"); });
});

describe("restauration à blanc en mémoire", () => {
  it("restaure toutes les lignes ; les compteurs correspondent à la source ; la chaîne du journal est intacte", async () => {
    const v = check(files); const { store, report } = await restoreToMemory(v.dump!);
    expect(report.problems).toEqual([]); expect(report.ok).toBe(true);
    for (const t of Object.keys(TABLES)) expect(store.rows(t).length, t).toBe(src.rows(t).length);
    expect(report.journals.length).toBeGreaterThan(0); expect(report.journals.every((j) => j.intact)).toBe(true);
    const sales = store.rows("sales"); expect(sales.length).toBe(1); expect(sales[0]!.$id).toBe(src.rows("sales")[0]!.$id);
  });
  it("un journal de sécurité falsifié AVANT la sauvegarde est détecté à la restauration à blanc", async () => {
    const bad: Dump = JSON.parse(JSON.stringify(dump)); expect(bad.security_events!.length).toBeGreaterThan(0); bad.security_events![0]!.target = "falsifié";
    const f = buildBackup(bad, { publicPem: keys.encryptionPublic, signingPrivatePem: keys.signingPrivate, signingPassphrase: PASS, now: new Date("2026-12-29T10:00:00Z") }); const v = check(f); expect(v.ok).toBe(true); // intégrité du fichier : oui
    const { report } = await restoreToMemory(v.dump!); expect(report.ok).toBe(false); expect(report.problems.join()).toContain("journal de sécurité rompu"); // contenu altéré : non
  });
  it("identifiant en double ou ligne sans identifiant : signalé", async () => {
    const { report } = await restoreToMemory({ shops: [{ $id: "a", tenantId: T, name: "A" }, { $id: "a", tenantId: T, name: "B" }, { tenantId: T, name: "sans id" }] });
    expect(report.ok).toBe(false); expect(report.problems.join()).toContain("en double"); expect(report.problems.join()).toContain("sans identifiant");
  });
});

describe("ne pas confondre clé de chiffrement et clé de signature", () => {
  it("une paire RSA quelconque ne signe pas le manifeste ; le format ed25519 est requis", () => { const rsa = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } }); const f = buildBackup({ shops: [] }, { publicPem: keys.encryptionPublic, signingPrivatePem: keys.signingPrivate, signingPassphrase: PASS }); expect(check(f, { signingPublicPem: rsa.publicKey }).ok).toBe(false); });
});
