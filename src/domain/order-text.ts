/** Lecture d'un message de commande par règles (sans IA, hors ligne). Le texte est une simple donnée : rien n'en est exécuté.
 *  Principe : une ligne n'est « sûre » que si un seul article correspond ; sinon le commerçant choisit, rien n'est deviné. */
export type Entry = { key: string; productId: string; variantId?: string; name: string; sku?: string; barcode?: string; unit?: string; units: string[] };
export type OrderLine = { raw: string; qty: number; unit: string; status: "sure" | "choose" | "missing"; key: string; candidates: string[]; note: string; phrase: string };
export type Alias = { phrase: string; key: string };
export type ParsedOrder = { lines: OrderLine[]; ignored: string[] };

const NUMBERS: Record<string, number> = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, quinze: 15, vingt: 20, douzaine: 12 };
const UNIT_WORDS: Record<string, string> = { carton: "carton", cartons: "carton", sac: "sac", sacs: "sac", boite: "boite", boites: "boite", paquet: "paquet", paquets: "paquet" };
const STOP = new Set(["de", "d", "du", "des", "la", "le", "les", "l"]);
/** Formules de politesse et mots de liaison qui ne désignent jamais un article à eux seuls. */
const CHAT = new Set("bonjour bonsoir salut slt bjr bsr merci svp stp je j veux voudrais prendre commander commande il me faut envoie envoyez moi nous vous donne donnez ajoute ajoutez mets mettez aussi et avec pour s plait ca va ok oui non livrer livraison demain aujourd hui matin soir chez mon ma mes notre patron madame monsieur".split(" "));
const MEASURE = "(kg|g|l|cl|ml)";

export const fold = (s: string): string => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/œ/g, "oe").replace(/[’']/g, " ")
  .replace(/(\d)[,.](\d)/g, "$1.$2").replace(new RegExp(`(\\d)\\s*(?:litres?|${MEASURE})(?![a-z])`, "g"), (_, d, m) => `${d}${m ?? "l"}`)
  .replace(/[^a-z0-9. ]+/g, " ").replace(/(?<!\d)\.|\.(?!\d)/g, " ").replace(/\s+/g, " ").trim();
const singular = (w: string) => (w.length > 3 && !/\d/.test(w) ? w.replace(/[sx]$/, "") : w);
const words = (s: string) => fold(s).split(" ").filter((w) => w && !STOP.has(w)).map(singular);

/** Une faute au plus (lettre changée, manquante, en trop ou deux lettres inversées) sur un mot d'au moins 5 lettres. */
export function almost(a: string, b: string): boolean {
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1 || /\d/.test(a + b)) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  if (i === a.length && i === b.length) return true;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

/** Numéros de téléphone écrits dans le message : ils servent à retrouver le client, jamais à compter des articles. */
const PHONE = /(?:\+\d{2,3}[\s.-]?)?\b\d{2}[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}\b|(?:\+\d{2,3}[\s.-]?)?\b(?:\d{2}[\s.-]){4}\d{2}\b|\+\d{8,14}\b/g;
export const phonesIn = (text: string): string[] => (text.match(PHONE) ?? []).map((n) => n.replace(/\D/g, ""));
/** Client dont le numéro figure dans le message ; aucun choix s'il y en a plusieurs. */
export function customerInText<C extends { $id: string; phone?: string }>(text: string, customers: C[]): C | undefined {
  const tails = new Set(phonesIn(text).map((n) => n.slice(-9)));
  const hits = customers.filter((c) => { const d = String(c.phone ?? "").replace(/\D/g, ""); return d.length >= 8 && tails.has(d.slice(-9)); });
  return hits.length === 1 ? hits[0] : undefined;
}

export type ReplyItem = { name: string; qty: string; unit: string; amount: number };
/** Réponse à copier et envoyer soi-même : montants du catalogue, donnés à titre indicatif. */
export function replyText(shop: string, items: ReplyItem[], missing: string[], short: string[], money: (n: number) => string): string {
  const out = ["Bonjour, voici votre commande :"];
  for (const i of items) out.push(`- ${i.qty} ${i.unit ? `${i.unit.toLowerCase()} de ` : "× "}${i.name} : ${money(i.amount)}`);
  if (items.length) out.push(`Total indicatif : ${money(items.reduce((a, i) => a + i.amount, 0))}`); else out.push("(aucun article confirmé)");
  if (short.length) out.push(`Quantité à confirmer (stock) : ${short.join(", ")}`);
  if (missing.length) out.push(`Non disponible ou à préciser : ${missing.join(", ")}`);
  out.push(shop ? `Merci. ${shop}` : "Merci.");
  return out.join("\n");
}

/** Découpe le message : lignes, points-virgules, « + », puis virgules et « et » (jamais dans « 1,5 kg » ; « et » seulement devant une quantité). */
export function segments(text: string): string[] {
  const numberWord = Object.keys(NUMBERS).join("|");
  return text.slice(0, 5000).replace(PHONE, " ").split(/[\n\r;+]+|,(?!\d)|(?<!\d),|\s+et\s+(?=(?:\d|(?:${numberWord})\b))/i)
    .map((s) => s.replace(/^\s*(?:[-•*–]|\d{1,2}[.)](?=\s))\s*/, "").trim()).filter(Boolean).slice(0, 80);
}

type Read = { qty: number; explicit: boolean; unit: string; tokens: string[]; measure?: { qty: number; unit: string } };
/** Sépare la quantité (et le conditionnement demandé) des mots qui désignent l'article. */
export function readSegment(seg: string): Read {
  // prix écrit par le client : ignoré (seul le catalogue fait foi)
  let s = fold(seg.replace(/(?:\s(?:a|à)\s+)?\d[\d\s.]*\s*(?:f\s?cfa|fcfa|francs?|f)(?![\p{L}\d])/giu, " "));
  let qty = 1, explicit = false; const set = (n: number) => { qty = n; explicit = true; };
  s = s.replace(/\bdemi douzaine\b/, () => { set(6); return " "; });
  s = s.replace(/(?:^| )(\d+(?:\.\d+)?) ?x(?= |$)/, (_, n) => { set(Number(n)); return " "; }).replace(/(?:^| )x ?(\d+(?:\.\d+)?)(?= |$)/, (_, n) => { set(Number(n)); return " "; });
  const list = s.split(" ").filter(Boolean);
  while (list.length && CHAT.has(list[0]!) && !(list[0]! in NUMBERS)) list.shift();
  if (!explicit) {
    const i = list.findIndex((w) => /^\d+(\.\d+)?$/.test(w) || w in NUMBERS);
    // le nombre est une quantité s'il ouvre ou ferme la demande (ou précède un conditionnement) ; au milieu, il fait partie du nom
    if (i === 0 || (i > 0 && (i === list.length - 1 || (list[i + 1] ?? "") in UNIT_WORDS))) {
      const w = list[i]!; set(w in NUMBERS ? NUMBERS[w]! : Number(w)); list.splice(i, 1);
      if (list[i] === "douzaine") { qty *= 12; list.splice(i, 1); }
      if (i === 0 && list[0] === "et" && list[1] === "demi") { qty += 0.5; list.splice(0, 2); }
    }
  }
  let unit = ""; const u = list.findIndex((w) => w in UNIT_WORDS); if (u >= 0) { unit = UNIT_WORDS[list[u]!]!; list.splice(u, 1); }
  const rest = list.join(" "); const m = !explicit && rest.match(new RegExp(`^(\\d+(?:\\.\\d+)?)(kg|l) (?:de |d )?(.+)$`));
  const tokens = words(rest).filter((w) => !CHAT.has(w));
  return { qty, explicit, unit, tokens, ...(m ? { measure: { qty: Number(m[1]), unit: m[2]! } } : {}) };
}

/** Forme comparable d'un surnom : la même à l'écriture et à la lecture. */
export const phraseKey = (s: string): string => words(words(s).join(" ")).join(" ");
type Indexed = { e: Entry; words: string[] };
function find(index: Indexed[], tokens: string[]) {
  const has = (x: Indexed, t: string, fuzzy: boolean) => x.words.some((w) => w === t || (t.length >= 4 && !/\d/.test(t) && w.startsWith(t)) || (fuzzy && almost(w, t)));
  for (const fuzzy of [false, true]) {
    const all = index.filter((x) => tokens.every((t) => has(x, t, fuzzy)));
    if (!all.length) continue;
    const exact = all.filter((x) => x.words.length === tokens.length && x.words.every((w) => tokens.includes(w)));
    return { hits: exact.length === 1 ? exact : all, sure: !fuzzy && (exact.length === 1 || all.length === 1), typo: fuzzy };
  }
  return null;
}

export function parseOrder(text: string, catalog: Entry[], aliases: Alias[] = []): ParsedOrder {
  const known = new Map(aliases.map((a) => [a.phrase, a.key]));
  const index = catalog.map((e) => ({ e, words: words(e.name) })); const lines: OrderLine[] = []; const ignored: string[] = [];
  for (const raw of segments(text)) {
    const code = raw.trim().toLowerCase(); const coded = catalog.find((e) => [e.sku, e.barcode].some((c) => c && c.toLowerCase() === code));
    if (coded) { lines.push({ raw, qty: 1, unit: "", status: "sure", key: coded.key, candidates: [coded.key], note: "", phrase: "" }); continue; }
    const r = readSegment(raw); if (!r.tokens.length) { ignored.push(raw); continue; }
    let { qty, unit } = r; const phrase = phraseKey(r.tokens.join(" "));
    // surnom retenu par la boutique : il l'emporte, tant que l'article existe encore
    const nick = catalog.find((e) => e.key === known.get(phrase));
    if (nick) { lines.push({ raw, qty, unit: nick.units.includes(unit) ? unit : "", status: "sure", key: nick.key, candidates: [nick.key], note: "Surnom retenu", phrase }); continue; }
    let found = find(index, r.tokens);
    // « 2 kg de sucre » pour un article vendu au kilo : la mesure est la quantité
    if (r.measure) { const w = find(index, r.tokens.filter((t) => t !== `${r.measure!.qty}${r.measure!.unit}`)); if (w && w.hits.every((x) => x.e.unit === r.measure!.unit) && !found) { found = w; qty = r.measure.qty; } }
    // « boîte d'allumettes » : le mot fait peut-être partie du nom
    if (!found && unit) { const w = find(index, [...r.tokens, unit]); if (w) { found = w; unit = ""; } }
    if (!found) {
      const near = index.map((x) => ({ x, n: r.tokens.filter((t) => x.words.includes(t)).length })).filter((c) => c.n > 0 && c.n * 2 >= r.tokens.length).sort((a, z) => z.n - a.n).slice(0, 8).map((c) => c.x.e.key);
      if (!near.length && !r.explicit) ignored.push(raw); else lines.push({ raw, qty, unit: "", status: near.length ? "choose" : "missing", key: "", candidates: near, note: near.length ? "Aucun article exact : vérifiez la proposition" : "Article introuvable", phrase });
      continue;
    }
    const candidates = found.hits.slice(0, 8).map((x) => x.e.key); const one = found.hits.length === 1 ? found.hits[0]!.e : undefined;
    let status: OrderLine["status"] = found.sure ? "sure" : "choose"; let note = found.typo ? "Orthographe proche : à confirmer" : found.sure ? "" : "Plusieurs articles possibles";
    if (unit && one) { if (!one.units.includes(unit)) { if (unit === "carton") { status = "choose"; note = "« carton » non défini pour cet article : compté à l'unité"; } unit = ""; } }
    else if (unit && !one && !found.hits.every((x) => x.e.units.includes(unit))) unit = "";
    lines.push({ raw, qty, unit, status, key: status === "sure" ? one!.key : "", candidates, note, phrase });
  }
  return { lines, ignored };
}
