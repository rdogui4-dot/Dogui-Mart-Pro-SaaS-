/** Empreintes des ressources IA approuvées (SEC-C2B-05). Une modification doit être EXPLICITE : mise à jour du fichier d'empreintes dans le même changement, donc visible à la relecture. */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

export const MANIFEST = "docs/securite/ia/EMPREINTES.json";
/** Fichiers que la politique considère comme ressources IA ou comme code exécuté par la chaîne : leur contenu est approuvé et empreinté. */
export const APPROVED: RegExp[] = [/^CLAUDE\.md$/, /^\.claude\/.+/, /^\.github\/workflows\/[^/]+\.ya?ml$/, /^\.github\/CODEOWNERS$/, /^\.github\/dependabot\.yml$/, /^docs\/securite\/ia\/(?!EMPREINTES\.json$).+/, /^scripts\/ia-[a-z-]+(?:-lib)?\.(?:ts|test\.ts)$/];
export const fingerprint = (text: string): string => createHash("sha256").update(text.replace(/\r\n/g, "\n")).digest("hex");
export type Manifest = { version: 1; approvedAt: string; note: string; files: Record<string, string> };
export const isApproved = (path: string) => APPROVED.some((r) => r.test(path));
export type Drift = { changed: string[]; missing: string[]; unlisted: string[] };
/** `present` : chemin → contenu des fichiers existants qui relèvent des ressources approuvées. */
export function compare(m: Manifest, present: Map<string, string>): Drift {
  const changed: string[] = []; const missing: string[] = []; const unlisted: string[] = [];
  for (const [p, h] of Object.entries(m.files)) { const t = present.get(p); if (t === undefined) missing.push(p); else if (fingerprint(t) !== h) changed.push(p); }
  for (const p of present.keys()) if (!Object.hasOwn(m.files, p)) unlisted.push(p);
  return { changed: changed.sort(), missing: missing.sort(), unlisted: unlisted.sort() };
}
export const clean = (d: Drift) => !d.changed.length && !d.missing.length && !d.unlisted.length;
export const build = (present: Map<string, string>, now: string): Manifest => ({ version: 1, approvedAt: now, note: "Empreintes SHA-256 (fins de ligne normalisées) des ressources IA approuvées. À régénérer (npm run ia:empreintes) UNIQUEMENT après relecture humaine du changement.", files: Object.fromEntries([...present].sort(([a], [b]) => a.localeCompare(b)).map(([p, t]) => [p, fingerprint(t)])) });
/** Ressources approuvées PRÉSENTES dans le dépôt : fichiers suivis par git seulement (les fichiers locaux non suivis — état de session, caches — n'en font pas partie ; une fois ajoutés au dépôt, ils sont vus). */
export const trackedApproved = (root: string): string[] => execFileSync("git", ["ls-files", "-z"], { cwd: root, maxBuffer: 64_000_000 }).toString("utf8").split("\0").filter((p) => p && isApproved(p));
