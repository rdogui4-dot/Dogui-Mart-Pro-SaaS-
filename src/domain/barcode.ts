/** Codes-barres des étiquettes : EAN-13 quand le code est un EAN-13 valide, sinon Code 128 (jeu B). Résultat : suite de modules « 1 » (barre) / « 0 » (vide). */
export type Barcode = { symbology: "ean13" | "code128"; modules: string; quietLeft: number; quietRight: number };

const C128 = ("212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 " +
  "212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 " +
  "314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 " +
  "214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112").split(" ");
const bars = (widths: string) => [...widths].map((w, i) => (i % 2 ? "0" : "1").repeat(Number(w))).join("");

export function code128(text: string): Barcode | null {
  if (!text || text.length > 64 || [...text].some((c) => c < " " || c > "~")) return null;
  const values = [...text].map((c) => c.charCodeAt(0) - 32); const check = values.reduce((a, v, i) => a + v * (i + 1), 104) % 103;
  return { symbology: "code128", modules: [104, ...values, check, 106].map((v) => bars(C128[v]!)).join(""), quietLeft: 10, quietRight: 10 };
}

/** Clé de contrôle EAN-13 des 12 premiers chiffres. */
export const ean13Check = (d12: string): number => (10 - ([...d12].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0) % 10)) % 10;
export const isEan13 = (s: string): boolean => /^\d{13}$/.test(s) && ean13Check(s.slice(0, 12)) === Number(s[12]);
/** Code interne au magasin : préfixe « 20 » (plage GS1 réservée à l'usage interne), 10 chiffres, clé de contrôle. */
export function internalEan13(n: number): string { const d = `20${String(Math.abs(Math.trunc(n)) % 1e10).padStart(10, "0")}`; return d + ean13Check(d); }

const L = ["0001101", "0011001", "0010011", "0111101", "0100011", "0110001", "0101111", "0111011", "0110111", "0001011"];
const PARITY = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
const R = L.map((c) => [...c].map((b) => (b === "1" ? "0" : "1")).join(""));
const G = R.map((c) => [...c].reverse().join(""));

export function ean13(code: string): Barcode | null {
  if (!isEan13(code)) return null; const d = [...code].map(Number); const p = PARITY[d[0]!]!;
  const left = d.slice(1, 7).map((x, i) => (p[i] === "L" ? L[x]! : G[x]!)).join("");
  return { symbology: "ean13", modules: `101${left}01010${d.slice(7).map((x) => R[x]!).join("")}101`, quietLeft: 11, quietRight: 7 };
}
export const encodeBarcode = (code: string): Barcode | null => ean13(code) ?? code128(code);
