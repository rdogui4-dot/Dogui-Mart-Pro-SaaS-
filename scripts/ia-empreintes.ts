/** `npm run ia:verifier` : compare les ressources IA au fichier d'empreintes (code 1 en cas d'écart).  `npm run ia:empreintes` : RÉGÉNÈRE le fichier — à faire seulement après relecture humaine. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MANIFEST, build, clean, compare, trackedApproved, type Manifest } from "./ia-empreintes-lib";

const root = process.cwd();
const present = new Map<string, string>(); for (const rel of trackedApproved(root)) { if (existsSync(join(root, rel))) present.set(rel, readFileSync(join(root, rel), "utf8")); }
if (process.argv.includes("--ecrire")) { writeFileSync(join(root, MANIFEST), JSON.stringify(build(present, new Date().toISOString().slice(0, 10)), null, 2) + "\n"); console.log(`Empreintes écrites : ${present.size} ressource(s). Relisez le changement avant de le valider.`); process.exit(0); }
if (!existsSync(join(root, MANIFEST))) { console.error(`Fichier d'empreintes absent (${MANIFEST}).`); process.exit(1); }
const d = compare(JSON.parse(readFileSync(join(root, MANIFEST), "utf8")) as Manifest, present);
if (clean(d)) { console.log(`Empreintes conformes : ${present.size} ressource(s) IA inchangée(s) depuis l'approbation.`); process.exit(0); }
for (const [k, l] of [["changed", "MODIFIÉE depuis l'approbation"], ["unlisted", "NOUVELLE, non approuvée"], ["missing", "SUPPRIMÉE"]] as const) for (const p of d[k]) console.error(`${l} : ${p}`);
console.error("Une ressource IA a changé : relire le changement, puis régénérer le fichier d'empreintes (npm run ia:empreintes) dans le même commit."); process.exit(1);
