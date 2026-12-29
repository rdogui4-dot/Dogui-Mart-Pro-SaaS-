/** Usage : npm run ia:scan [-- <fichier|dossier> ...]  (sans argument : ressources IA du dépôt).  Code 1 s'il y a un signalement « bloquant » ; --strict : au moindre signalement. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { report, scanText, summarize, type Finding } from "./ia-scan-lib";
import { trackedApproved } from "./ia-empreintes-lib";

const root = process.cwd(); const SKIP = new Set(["node_modules", ".git", "dist", ".build"]);
export function walk(p: string, out: string[] = []): string[] { const st = statSync(p); if (st.isDirectory()) { for (const n of readdirSync(p)) if (!SKIP.has(n)) walk(join(p, n), out); } else if (st.size < 2_000_000) out.push(p); return out; }
const args = process.argv.slice(2).filter((a) => !a.startsWith("--")); const strict = process.argv.includes("--strict");
const targets = args.length ? args.flatMap((a) => walk(a)) : trackedApproved(root).map((r) => join(root, r));
const findings: Finding[] = []; let n = 0;
for (const f of targets) { let t: string; try { const b = readFileSync(f); if (b.includes(0)) continue; t = b.toString("utf8"); } catch { continue; } n++; findings.push(...scanText(relative(root, f).replace(/\\/g, "/"), t)); }
console.log(report(findings, n)); const s = summarize(findings); process.exit(s.bloquant || (strict && s.relire) ? 1 : 0);
