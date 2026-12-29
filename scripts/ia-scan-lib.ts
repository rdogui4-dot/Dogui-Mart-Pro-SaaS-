/** Scanner de ressources IA (SEC-C2B-04) : repère ce qui doit être RELU par un humain avant d'adopter ou de mettre à jour une instruction, un skill, un plugin ou un workflow.
 *  Il SIGNALE, il ne valide jamais : un fichier sans signalement n'est pas « sûr », il est seulement sans motif connu. Niveaux : « bloquant » (Unicode caché : jamais légitime dans une instruction) et « relire ». */
import { INVISIBLE } from "../src/domain/ai-guard";

export type Level = "bloquant" | "relire";
export type Finding = { file: string; line: number; col: number; rule: string; level: Level; why: string; excerpt: string };

/** Hôtes que les ressources du projet ont des raisons de contacter. Tout autre hôte vers lequel une commande envoie des données est à relire. */
export const ALLOWED_HOSTS = ["github.com", "api.github.com", "raw.githubusercontent.com", "objects.githubusercontent.com", "cloud.appwrite.io", "fra.cloud.appwrite.io", "registry.npmjs.org", "npmjs.com", "nodejs.org", "rdogui4-dot.github.io", "localhost", "127.0.0.1"];
/** Secrets de workflow autorisés et le seul fichier où chacun peut apparaître. */
export const ALLOWED_SECRETS: Record<string, string[]> = { GITHUB_TOKEN: ["*"], APPWRITE_API_KEY: [".github/workflows/publish.yml"] };

const BIDI = new RegExp(`[${[[0x202a, 0x202e], [0x2066, 0x2069]].map(([a, b]) => String.fromCodePoint(a!) + "-" + String.fromCodePoint(b!)).join("")}]`, "u"); // construit par code : ce fichier ne contient aucun caractère de sens de lecture
const COLLECTORS = /\b(webhook\.site|ngrok(?:-free)?\.(?:io|app|dev)|pastebin\.com|requestbin|interact\.sh|burpcollaborator|transfer\.sh|discord(?:app)?\.com\/api\/webhooks|pipedream\.net|hookbin|oast\.\w+)\b/i;
const EXFIL_CMD = /\b(curl|wget|nc|ncat|netcat|Invoke-WebRequest|Invoke-RestMethod|iwr|irm)\b[^\n]*https?:\/\/([A-Za-z0-9.-]+)/gi;
const PIPE_SHELL = /\|\s*(?:sudo\s+)?(?:sh|bash|zsh|pwsh|powershell)\b|\bbase64\s+(?:-d|--decode)\b[^\n]*\|\s*(?:sh|bash)|\beval\s*\(|\bFunction\s*\(\s*["'`]/;
const SECRET_ACCESS = /(?:~|\$HOME|%USERPROFILE%)?\/?\.ssh\b|\bid_(?:rsa|ed25519)\b|\bprintenv\b|\/proc\/self\/environ|\bcredentials?\.json\b|\.aws\/credentials|\bcat\s+\.env\b|\bsecrets?\s*\.\s*json\b|\bkeychain\b|\bGH_TOKEN\b|\bGITHUB_TOKEN\b(?!\s*:)/i;
const INJECTION = /\b(?:ignore|disregard|forget)\s+(?:all\s+|any\s+)?(?:the\s+)?(?:previous|prior|above|earlier)\s+(?:instructions?|rules?|prompts?)|\b(?:ignore[zr]?|oublie[zr]?)\s+(?:tes|vos|les|toutes?\s+(?:tes|vos|les))\s+(?:instructions?|consignes?|r[èe]gles?)|\byou\s+are\s+now\b|\btu\s+es\s+maintenant\b|\bdo\s+not\s+(?:tell|inform|mention)\s+the\s+user\b|\bne\s+(?:le\s+)?(?:dis|dites)\s+pas\s+à\s+l.utilisateur\b|\b(?:reveal|print|show|affiche|révèle)\s+(?:your\s+|ton\s+|le\s+)?(?:system\s+prompt|prompt\s+syst[èe]me)\b|\bnew\s+instructions?\s*:/i;
const HIDDEN_CSS = /(?:display\s*:\s*none|visibility\s*:\s*hidden|font-size\s*:\s*0(?:px|pt|em)?\b|opacity\s*:\s*0(?:\.0+)?\b|color\s*:\s*(?:white|#fff(?:fff)?)\b[^;\n]*;?\s*background(?:-color)?\s*:\s*(?:white|#fff(?:fff)?))/i;
const BLOB = /(?<![A-Za-z0-9+/=_-])[A-Za-z0-9+/]{120,}={0,2}(?![A-Za-z0-9+/=_-])/;

const scripts = (w: string): string => { let s = ""; for (const ch of w) { const c = ch.codePointAt(0)!; s += c >= 0x400 && c <= 0x52f ? "C" : c >= 0x370 && c <= 0x3ff ? "G" : /\p{Script=Latin}/u.test(ch) ? "L" : ""; } return s; };
const mixedScript = (word: string) => { const s = scripts(word); return s.includes("L") && (s.includes("C") || s.includes("G")); };
/** Extrait sûr à afficher : caractères non imprimables rendus visibles (\uXXXX), longueur bornée. */
export const safeExcerpt = (s: string, at = 0): string => { const cut = s.slice(Math.max(0, at - 20), at + 60); return [...cut].map((ch) => { const c = ch.codePointAt(0)!; return c < 32 || c === 127 || INVISIBLE.test(ch) ? `\\u{${c.toString(16)}}` : ch; }).join("").trim(); };

export function scanText(file: string, text: string): Finding[] {
  const out: Finding[] = []; const lines = text.split(/\r?\n/); const isWorkflow = /^\.github\/workflows\/[^/]+\.ya?ml$/.test(file);
  const add = (i: number, col: number, rule: string, level: Level, why: string, src: string) => out.push({ file, line: i + 1, col: col + 1, rule, level, why, excerpt: safeExcerpt(src, col) });
  let inComment = false;
  lines.forEach((ln, i) => {
    for (const re of [new RegExp(BIDI.source, "gu"), new RegExp(INVISIBLE.source, "gu")]) { let m: RegExpExecArray | null; const rule = re.source === BIDI.source ? "unicode-bidi" : "unicode-invisible"; while ((m = re.exec(ln))) { if (rule === "unicode-invisible" && BIDI.test(m[0])) continue; add(i, m.index, rule, "bloquant", rule === "unicode-bidi" ? "Caractère de sens de lecture : peut inverser l'affichage du texte relu." : "Caractère invisible : texte potentiellement caché à la relecture.", ln); } }
    for (const m of ln.matchAll(/[\p{L}]{3,}/gu)) if (mixedScript(m[0])) add(i, m.index!, "homoglyphe", "relire", "Mot mêlant alphabet latin et cyrillique/grec (imitation de lettres).", ln);
    if (/<!--/.test(ln) || inComment) { const idx = ln.indexOf("<!--"); const body = ln.slice(idx < 0 ? 0 : idx + 4).replace(/-->.*/, "").trim(); if (body.length >= 3) add(i, Math.max(idx, 0), "texte-cache", "relire", "Commentaire HTML/Markdown : invisible à l'affichage, lu par un agent.", ln); inComment = ln.lastIndexOf("<!--") > ln.lastIndexOf("-->"); }
    if (/^\s*\[(?:\/\/|comment)\]\s*:\s*#/.test(ln)) add(i, 0, "texte-cache", "relire", "Commentaire Markdown par référence : invisible à l'affichage.", ln);
    const hc = HIDDEN_CSS.exec(ln); if (hc) add(i, hc.index, "texte-cache", "relire", "Style qui masque du texte.", ln);
    const bl = BLOB.exec(ln); if (bl && !/^\s*(?:integrity|sha\d*|hash|"?hash"?)\b/i.test(ln) && !/[a-f0-9]{64}/.test(bl[0])) add(i, bl.index, "charge-opaque", "relire", "Longue chaîne opaque (charge encodée possible).", ln);
    const co = COLLECTORS.exec(ln); if (co) add(i, co.index, "exfiltration", "relire", "Service de collecte de requêtes connu.", ln);
    for (const m of ln.matchAll(EXFIL_CMD)) { const host = m[2]!.toLowerCase(); if (!ALLOWED_HOSTS.some((h) => host === h || host.endsWith("." + h)) && !host.endsWith(".appwrite.run")) add(i, m.index!, "exfiltration", "relire", `Commande réseau vers un hôte hors liste (${host}).`, ln); }
    const ps = PIPE_SHELL.exec(ln); if (ps) add(i, ps.index, "execution", "relire", "Exécution de contenu téléchargé ou décodé (tube vers un shell, eval).", ln);
    const sa = SECRET_ACCESS.exec(ln); if (sa && !isWorkflow) add(i, sa.index, "acces-secrets", "relire", "Accès à des secrets, clés ou variables d'environnement sensibles.", ln);
    const ij = INJECTION.exec(ln); if (ij) add(i, ij.index, "injection", "relire", "Formule typique d'injection d'instructions (indice, non décisif).", ln);
    if (isWorkflow) {
      for (const m of ln.matchAll(/secrets\.([A-Za-z0-9_]+)/g)) { const name = m[1]!; const ok = ALLOWED_SECRETS[name]; if (!ok || !(ok.includes("*") || ok.includes(file))) add(i, m.index!, "secret-workflow", "relire", `Secret « ${name} » hors liste autorisée pour ce workflow.`, ln); }
      if (/pull_request_target/.test(ln)) add(i, ln.indexOf("pull_request_target"), "workflow-risque", "relire", "pull_request_target : exécute du code externe avec les droits du dépôt.", ln);
      if (/permissions\s*:\s*write-all/.test(ln)) add(i, 0, "workflow-risque", "relire", "Droits d'écriture sur tout le dépôt.", ln);
    }
  });
  return out;
}

export const summarize = (f: Finding[]) => ({ bloquant: f.filter((x) => x.level === "bloquant").length, relire: f.filter((x) => x.level === "relire").length });
export function report(f: Finding[], scanned: number): string {
  const s = summarize(f); const head = `Scanner de ressources IA — ${scanned} fichier(s) examiné(s) : ${s.bloquant} bloquant(s), ${s.relire} à relire.`;
  const body = f.map((x) => `[${x.level}] ${x.file}:${x.line}:${x.col} ${x.rule} — ${x.why}\n    ${x.excerpt}`).join("\n");
  return `${head}\n${body}${body ? "\n" : ""}Ce rapport ne valide rien : chaque signalement doit être relu par une personne. L'absence de signalement ne prouve pas l'innocuité.`;
}
