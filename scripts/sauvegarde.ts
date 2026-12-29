/** Sauvegarde chiffrée du cloud — commandes (le propriétaire les exécute LUI-MÊME sur son poste ; aucun agent n'y touche) :
 *   npm run sauvegarde:cles -- <dossier-hors-depot>      génère les paires de clés (phrase secrète : variable BACKUP_PASSPHRASE)
 *   npm run sauvegarde:exporter -- <dossier>             exporte et chiffre (clé Appwrite en LECTURE SEULE : APPWRITE_API_KEY)
 *   npm run sauvegarde:verifier -- <dossier>             vérifie une sauvegarde et la restaure À BLANC en mémoire
 * Aucun secret n'est affiché. La clé privée de déchiffrement ne doit jamais se trouver dans le dépôt ni dans un secret de CI. */
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { buildBackup, generateKeys, keyFingerprint, verifyBackup, type BackupFiles, type Dump } from "./backup-lib";
import { restoreToMemory } from "./backup-restore-lib";

const [cmd, dirArg] = process.argv.slice(2); const env = process.env;
const fail = (m: string): never => { console.error(m); process.exit(1); };
if (!cmd || !dirArg) fail("Usage : sauvegarde <cles|exporter|verifier> <dossier>");
const dir = resolve(dirArg!);
const inRepo = (p: string) => { const r = relative(process.cwd(), p); return r === "" || !(r.startsWith("..") || isAbsolute(r)); };

async function readAllRows(): Promise<{ dump: Dump; auth: unknown }> {
  const { endpoint, project, key } = { endpoint: env.VITE_APPWRITE_ENDPOINT, project: env.VITE_APPWRITE_PROJECT_ID, key: env.APPWRITE_API_KEY };
  if (!endpoint || !project || !key) return fail("Variables manquantes : VITE_APPWRITE_ENDPOINT, VITE_APPWRITE_PROJECT_ID, APPWRITE_API_KEY (clé en lecture seule)");
  const { Client, Query, TablesDB, Teams, Users } = await import("node-appwrite"); const { TABLES } = await import("./schema.mjs");
  const c = new Client().setEndpoint(endpoint).setProject(project).setKey(key); const db = new TablesDB(c); const databaseId = env.VITE_APPWRITE_DATABASE_ID || "dmp";
  const dump: Dump = {};
  for (const table of Object.keys(TABLES)) {
    const rows: Record<string, unknown>[] = []; let cursor: string | undefined;
    for (;;) { const page = await db.listRows({ databaseId, tableId: table, queries: [Query.limit(100), ...(cursor ? [Query.cursorAfter(cursor)] : [])] }); rows.push(...(page.rows as unknown as Record<string, unknown>[])); if (page.rows.length < 100) break; cursor = String(page.rows[page.rows.length - 1]!.$id); }
    dump[table] = rows; console.log(`  ${table} : ${rows.length}`);
  }
  // Comptes et équipes : identifiants, e-mails et rôles SEULEMENT (jamais de mot de passe ni d'empreinte) ; pour la restauration, les accès se recréent par réinitialisation de mot de passe.
  const users = new Users(c), teams = new Teams(c); const authUsers: unknown[] = [], authTeams: unknown[] = [];
  for (let off = 0; ; off += 100) { const p = await users.list({ queries: [Query.limit(100), Query.offset(off)] }); authUsers.push(...p.users.map((u) => ({ $id: u.$id, email: u.email, name: u.name, labels: u.labels, status: u.status }))); if (p.users.length < 100) break; }
  for (let off = 0; ; off += 100) { const p = await teams.list({ queries: [Query.limit(100), Query.offset(off)] }); for (const t of p.teams) { const m = await teams.listMemberships({ teamId: t.$id, queries: [Query.limit(100)] }); authTeams.push({ $id: t.$id, name: t.name, members: m.memberships.map((x) => ({ userId: x.userId, roles: x.roles })) }); } if (p.teams.length < 100) break; }
  dump.auth_users = authUsers as Record<string, unknown>[]; dump.auth_teams = authTeams as Record<string, unknown>[];
  return { dump, auth: null };
}
const readFiles = (d: string): BackupFiles => { const out: BackupFiles = new Map(); const walk = (p: string, base: string) => { for (const e of readdirSync(p, { withFileTypes: true })) { const full = join(p, e.name), rel = base ? `${base}/${e.name}` : e.name; if (e.isDirectory()) walk(full, rel); else out.set(rel, readFileSync(full, "utf8")); } }; walk(d, ""); return out; };
const need = (name: string) => { const v = env[name]; if (!v) fail(`Variable manquante : ${name}`); return v!; };

if (cmd === "cles") {
  if (inRepo(dir)) fail("Refusé : le dossier des clés est dans le dépôt. Choisissez un dossier HORS du dépôt (clé privée = secret).");
  const k = generateKeys({ passphrase: need("BACKUP_PASSPHRASE") }); mkdirSync(dir, { recursive: true });
  const w = (n: string, t: string, priv = false) => { const p = join(dir, n); if (existsSync(p)) fail(`Refusé : ${n} existe déjà (rien n'est écrasé).`); writeFileSync(p, t, { mode: priv ? 0o600 : 0o644 }); if (priv) chmodSync(p, 0o600); };
  w("sauvegarde-chiffrement-privee.pem", k.encryptionPrivate, true); w("sauvegarde-chiffrement-publique.pem", k.encryptionPublic); w("sauvegarde-signature-privee.pem", k.signingPrivate, true); w("sauvegarde-signature-publique.pem", k.signingPublic);
  console.log(`Clés écrites dans ${dir}\nEmpreinte de la clé de chiffrement (publique) : ${keyFingerprint(k.encryptionPublic)}\nConservez les clés PRIVÉES et la phrase secrète HORS LIGNE, séparément (SEC-C5-01).`);
} else if (cmd === "exporter") {
  const pub = readFileSync(need("BACKUP_PUBLIC_KEY_FILE"), "utf8"); const sk = readFileSync(need("BACKUP_SIGNING_KEY_FILE"), "utf8");
  if (inRepo(dir)) fail("Refusé : le dossier de sauvegarde est dans le dépôt. Choisissez un dossier HORS du dépôt.");
  console.log("Lecture du cloud (lecture seule) :"); const { dump } = await readAllRows();
  const files = buildBackup(dump, { publicPem: pub, signingPrivatePem: sk, signingPassphrase: env.BACKUP_PASSPHRASE, source: "cloud" });
  for (const [name, text] of files) { const p = join(dir, name); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, text); }
  console.log(`Sauvegarde chiffrée écrite dans ${dir} (${files.size} fichiers, manifeste signé).`);
} else if (cmd === "verifier") {
  const files = readFiles(dir); const v = verifyBackup(files, { privatePem: readFileSync(need("BACKUP_PRIVATE_KEY_FILE"), "utf8"), passphrase: env.BACKUP_PASSPHRASE, signingPublicPem: readFileSync(need("BACKUP_SIGNING_PUBLIC_KEY_FILE"), "utf8"), maxAgeDays: env.BACKUP_MAX_AGE_DAYS === "illimite" ? null : env.BACKUP_MAX_AGE_DAYS ? Number(env.BACKUP_MAX_AGE_DAYS) : undefined });
  console.log(`Sauvegarde du ${v.createdAt ?? "?"} : ${v.tables} table(s), ${v.rows} ligne(s).`); for (const w of v.warnings) console.log(`  attention : ${w}`);
  if (!v.ok || !v.dump) { for (const p of v.problems) console.error(`  ÉCHEC : ${p}`); fail("Sauvegarde NON conforme : ne pas l'utiliser pour restaurer."); }
  const { report } = await restoreToMemory(v.dump!);
  for (const j of report.journals) console.log(`  journal ${j.tenantId.slice(0, 12)} : ${j.events} événement(s), ${j.detail}`);
  if (!report.ok) { for (const p of report.problems) console.error(`  ÉCHEC : ${p}`); fail("Restauration à blanc NON conforme."); }
  console.log("Sauvegarde conforme : empreintes, déchiffrement, nombre de lignes, restauration à blanc et chaîne des journaux vérifiés.");
} else fail("Commande inconnue : cles, exporter ou verifier");
