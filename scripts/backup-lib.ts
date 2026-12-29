/** Sauvegarde chiffrée du cloud (S6-b, SEC-C5-07/08). Primitives STANDARD uniquement (node:crypto) : RSA-OAEP-SHA256 pour envelopper une clé AES-256-GCM aléatoire par fichier ; Ed25519 pour signer le manifeste.
 *  Aucune donnée en clair n'est écrite : seul le manifeste (noms de tables, comptes, empreintes) est lisible. La clé privée de déchiffrement ne vit JAMAIS dans le dépôt ni sur le serveur de sauvegarde. */
import { constants, createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, generateKeyPairSync, privateDecrypt, publicEncrypt, randomBytes, sign, verify } from "node:crypto";

export type Row = Record<string, unknown>;
export type Dump = Record<string, Row[]>;
export type Envelope = { v: 1; alg: "RSA-OAEP-SHA256+AES-256-GCM"; key: string; iv: string; tag: string; data: string };
export type ManifestFile = { name: string; table: string; rows: number; sha256: string };
export type Manifest = { version: 1; tool: "dmp-sauvegarde"; createdAt: string; source: string; files: ManifestFile[]; note: string };
export type BackupFiles = Map<string, string>; // nom de fichier → contenu (JSON texte)

const b64 = (b: Buffer) => b.toString("base64");
export const sha256 = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");

export function generateKeys(opts: { passphrase: string; bits?: number }) {
  if (!opts.passphrase || opts.passphrase.length < 12) throw new Error("Phrase secrète trop courte (12 caractères minimum)");
  const enc = generateKeyPairSync("rsa", { modulusLength: opts.bits ?? 4096, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: opts.passphrase } });
  const sig = generateKeyPairSync("ed25519", { publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: opts.passphrase } });
  return { encryptionPublic: enc.publicKey, encryptionPrivate: enc.privateKey, signingPublic: sig.publicKey, signingPrivate: sig.privateKey };
}
export const keyFingerprint = (publicPem: string) => sha256(createPublicKey(publicPem).export({ type: "spki", format: "der" })).slice(0, 16);

export function encrypt(plain: string, publicPem: string): Envelope {
  const key = randomBytes(32), iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv); const data = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  const wrapped = publicEncrypt({ key: publicPem, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, key);
  return { v: 1, alg: "RSA-OAEP-SHA256+AES-256-GCM", key: b64(wrapped), iv: b64(iv), tag: b64(c.getAuthTag()), data: b64(data) };
}
export function decrypt(env: Envelope, privatePem: string, passphrase?: string): string {
  if (env?.v !== 1 || env.alg !== "RSA-OAEP-SHA256+AES-256-GCM") throw new Error("Format de fichier chiffré inconnu");
  const priv = createPrivateKey({ key: privatePem, passphrase });
  const key = privateDecrypt({ key: priv, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(env.key, "base64"));
  const tag = Buffer.from(env.tag, "base64"), iv = Buffer.from(env.iv, "base64"); if (tag.length !== 16 || iv.length !== 12) throw new Error("Étiquette ou vecteur d'authentification invalide"); // jamais d'étiquette tronquée
  const d = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 }); d.setAuthTag(tag);
  return Buffer.concat([d.update(Buffer.from(env.data, "base64")), d.final()]).toString("utf8");
}

const fileName = (table: string) => `tables/${table}.json.enc`;
export function buildBackup(dump: Dump, o: { publicPem: string; now?: Date; source?: string; signingPrivatePem: string; signingPassphrase?: string }): BackupFiles {
  if (!o.signingPrivatePem) throw new Error("Signature obligatoire : une sauvegarde non signée ne peut pas prouver son origine (S8-c)");
  const files: BackupFiles = new Map(); const list: ManifestFile[] = [];
  for (const table of Object.keys(dump).sort()) {
    if (!/^[a-z0-9_]{1,64}$/.test(table)) throw new Error(`Nom de table refusé : ${table.slice(0, 40)}`);
    const text = JSON.stringify(dump[table]); const env = JSON.stringify(encrypt(text, o.publicPem));
    files.set(fileName(table), env); list.push({ name: fileName(table), table, rows: dump[table]!.length, sha256: sha256(env) });
  }
  const manifest: Manifest = { version: 1, tool: "dmp-sauvegarde", createdAt: (o.now ?? new Date()).toISOString(), source: o.source ?? "cloud", files: list, note: "Contenu chiffré (RSA-OAEP + AES-256-GCM). Ne jamais restaurer une sauvegarde parce qu'elle est la plus récente : la vérifier d'abord (sauvegarde:verifier)." };
  const text = JSON.stringify(manifest, null, 2); files.set("manifest.json", text);
  files.set("manifest.sig", b64(sign(null, Buffer.from(text), createPrivateKey({ key: o.signingPrivatePem, passphrase: o.signingPassphrase }))));
  return files;
}

export type Verification = { ok: boolean; problems: string[]; warnings: string[]; tables: number; rows: number; createdAt: string | null; dump: Dump | null };
/** Vérifie une sauvegarde : manifeste, signature (si clé fournie), empreintes de chaque fichier, déchiffrement authentifié, nombre de lignes déclaré. Ne lit rien d'autre que ce qu'on lui donne. */
export function verifyBackup(files: BackupFiles, o: { privatePem: string; passphrase?: string; signingPublicPem?: string; now?: Date; maxAgeDays?: number | null }): Verification {
  const problems: string[] = [], warnings: string[] = []; const out: Verification = { ok: false, problems, warnings, tables: 0, rows: 0, createdAt: null, dump: null };
  const mt = files.get("manifest.json"); if (!mt) { problems.push("manifest.json absent"); return out; }
  let m: Manifest; try { m = JSON.parse(mt) as Manifest; } catch { problems.push("manifest.json illisible"); return out; }
  if (m.version !== 1 || m.tool !== "dmp-sauvegarde" || !Array.isArray(m.files)) { problems.push("manifest.json : format inconnu"); return out; }
  out.createdAt = m.createdAt;
  if (!o.signingPublicPem) problems.push("clé publique de signature obligatoire : sans elle, une sauvegarde forgée serait déclarée conforme (S8-c)");
  else {
    const sig = files.get("manifest.sig"); if (!sig) problems.push("signature du manifeste absente");
    else { let good = false; try { good = verify(null, Buffer.from(mt), createPublicKey(o.signingPublicPem), Buffer.from(sig, "base64")); } catch { good = false; } if (!good) problems.push("signature du manifeste invalide : sauvegarde peut-être altérée"); }
  }
  // Fraîcheur : une ancienne sauvegarde signée, rejouée à la place d'une récente, ne doit pas passer inaperçue (maxAgeDays: null = contrôle volontairement levé pour une restauration à une date choisie).
  const created = Date.parse(m.createdAt), nowMs = (o.now ?? new Date()).getTime(), maxDays = o.maxAgeDays === undefined ? 45 : o.maxAgeDays;
  if (!Number.isFinite(created)) problems.push("date de création illisible");
  else if (created > nowMs + 24 * 3600 * 1000) problems.push("date de création dans le futur");
  else if (maxDays !== null && nowMs - created > maxDays * 24 * 3600 * 1000) problems.push(`sauvegarde trop ancienne (${Math.floor((nowMs - created) / 86400000)} jours, maximum ${maxDays}) : vérifiez que ce n'est pas un ancien fichier rejoué`);
  const dump: Dump = {}; const seen = new Set<string>();
  for (const f of m.files) {
    if (!/^tables\/[a-z0-9_]{1,64}\.json\.enc$/.test(f.name) || f.name !== fileName(f.table)) { problems.push(`nom de fichier refusé : ${String(f.name).slice(0, 60)}`); continue; }
    seen.add(f.name); const text = files.get(f.name);
    if (text === undefined) { problems.push(`fichier manquant : ${f.name}`); continue; }
    if (sha256(text) !== f.sha256) { problems.push(`empreinte différente (fichier modifié ou corrompu) : ${f.name}`); continue; }
    try { const rows = JSON.parse(decrypt(JSON.parse(text) as Envelope, o.privatePem, o.passphrase)) as Row[]; if (!Array.isArray(rows) || rows.length !== f.rows) { problems.push(`nombre de lignes incohérent : ${f.table}`); continue; } dump[f.table] = rows; out.rows += rows.length; }
    catch { problems.push(`déchiffrement impossible (mauvaise clé ou fichier altéré) : ${f.table}`); }
  }
  for (const n of files.keys()) if (n !== "manifest.json" && n !== "manifest.sig" && !seen.has(n)) warnings.push(`fichier non déclaré ignoré : ${n.slice(0, 60)}`);
  out.tables = Object.keys(dump).length; out.ok = problems.length === 0; out.dump = out.ok ? dump : null; return out;
}
/** Retire les champs système Appwrite avant de recharger une ligne (l'identifiant est conservé à part). */
export const cleanRow = (r: Row): Row => Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith("$")));
