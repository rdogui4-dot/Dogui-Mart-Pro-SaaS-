/** Dessin d'une grande affichette (police Dogui Sans, couleurs de la charte) : la même image sert à l'aperçu et au PDF. */
import { plainMoney } from "@/domain/documents";
import { posterSlot, type Poster, type PosterFormat } from "@/domain/poster";
import { encodeBarcode } from "@/domain/barcode";

export const POSTER_W = 1240, POSTER_H = 1754;
const GREEN = "#0E5B43", ORANGE = "#E4572E", CREAM = "#FBF6EE", INK = "#17201C", MUTED = "#59645D";

const load = (src: string) => new Promise<HTMLImageElement>((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = src; });
/** Logo de la boutique s'il est enregistré, sinon le symbole « D » sans texte ; aucun logo plutôt qu'une erreur. */
export async function posterLogo(fileId?: string): Promise<HTMLImageElement | null> {
  if (fileId) {
    try { const { backend } = await import("./backend"); const r = await backend().files.fetch(fileId, "view"); if (r.ok) { const url = URL.createObjectURL(await r.blob()); try { return await load(url); } finally { URL.revokeObjectURL(url); } } } catch { /* symbole par défaut */ }
  }
  try { return await load(`${import.meta.env.BASE_URL}icon.svg`); } catch { return null; }
}
export const posterFont = () => Promise.all([document.fonts.load('700 40px "Dogui Sans"'), document.fonts.load('400 40px "Dogui Sans"')]);

export type PosterBrand = { logo: HTMLImageElement | null; shop: string };
export function drawPoster(canvas: HTMLCanvasElement, p: Poster, brand: PosterBrand): void {
  canvas.width = POSTER_W; canvas.height = POSTER_H; const c = canvas.getContext("2d")!; const W = POSTER_W, H = POSTER_H, mid = W / 2;
  const font = (size: number, bold = true) => { c.font = `${bold ? 700 : 400} ${size}px "Dogui Sans", Arial, sans-serif`; };
  /** Texte ramené à la largeur voulue : un long nom ou un grand montant ne déborde jamais. */
  const fit = (text: string, size: number, max: number, bold = true) => { font(size, bold); const w = c.measureText(text).width; const s = w > max ? Math.floor((size * max) / w) : size; font(s, bold); return s; };
  const text = (t: string, x: number, y: number, size: number, color: string, o: { bold?: boolean; max?: number; align?: CanvasTextAlign } = {}) => { fit(t, size, o.max ?? W - 140, o.bold ?? true); c.fillStyle = color; c.textAlign = o.align ?? "center"; c.fillText(t, x, y); };
  const frame = () => { c.beginPath(); c.roundRect(30, 30, W - 60, H - 60, 48); };

  c.fillStyle = "#fff"; c.fillRect(0, 0, W, H);
  frame(); c.save(); c.clip(); c.fillStyle = CREAM; c.fillRect(0, 0, W, H); c.fillStyle = GREEN; c.fillRect(0, 0, W, 450);
  c.restore(); frame(); c.lineWidth = 14; c.strokeStyle = GREEN; c.stroke(); c.textBaseline = "alphabetic";
  const words = p.title.split(" ");
  words.forEach((w, i) => text(w, 90, words.length === 1 ? 285 : 215 + i * 158, 162, CREAM, { align: "left", max: 700 }));
  c.save(); c.translate(W - 250, 240); c.beginPath(); c.arc(0, 0, 165, 0, Math.PI * 2); c.fillStyle = ORANGE; c.fill(); c.lineWidth = 12; c.strokeStyle = CREAM; c.stroke(); c.rotate(-0.14); c.textBaseline = "middle"; text(p.badge, 0, 6, 128, "#fff", { max: 290 }); c.restore();

  const tag = (y: number, h: number, amount: string, suffix: string) => {
    c.fillStyle = ORANGE; c.beginPath(); c.moveTo(90, y + h / 2); c.lineTo(190, y); c.lineTo(W - 90, y); c.lineTo(W - 90, y + h); c.lineTo(190, y + h); c.closePath(); c.fill();
    font(52); const sw = c.measureText(suffix).width; const size = fit(amount, h * 0.82, W - 340 - sw); const aw = c.measureText(amount).width; const x = 190 + (W - 280 - aw - sw - 20) / 2;
    c.fillStyle = "#fff"; c.textAlign = "left"; c.fillText(amount, x, y + h / 2 + size * 0.35); font(52); c.fillText(suffix, x + aw + 20, y + h / 2 + size * 0.35);
  };
  const number = (n: number) => plainMoney(n).replace(/\s?FCFA$/, "");
  let footRight = W - 90; // le pied (logo et nom) s'arrête avant le code-barres

  if (p.kind === "item") {
    const parts = p.name.split(" "); font(86);
    let first = p.name, second = "";
    while (c.measureText(first).width > W - 140 && parts.length > 1) { second = `${parts.pop()} ${second}`.trim(); first = parts.join(" "); }
    text(first, mid, second ? 560 : 600, 86, INK); if (second) text(second, mid, 650, 86, INK);
    text(plainMoney(p.oldPrice), mid, 760, 82, MUTED, { bold: false });
    const ow = c.measureText(plainMoney(p.oldPrice)).width; c.fillStyle = MUTED; c.fillRect(mid - ow / 2 - 10, 730, ow + 20, 8);
    tag(810, 360, number(p.price), `FCFA${p.per}`);
    text(`Vous économisez ${plainMoney(p.oldPrice - p.price)}`, mid, 1272, 66, GREEN);
    text(p.until, mid, 1350, 50, MUTED, { bold: false });
    const code = p.barcode ? encodeBarcode(p.barcode) : null;
    if (code) {
      const modules = code.modules.length + code.quietLeft + code.quietRight; const mod = Math.min(5, Math.floor(560 / modules));
      if (mod >= 2) { const left = W - 90 - modules * mod; footRight = left - 30; c.fillStyle = "#fff"; c.fillRect(left, 1440, modules * mod, 190); c.fillStyle = INK; [...code.modules].forEach((b, i) => { if (b === "1") c.fillRect(left + (code.quietLeft + i) * mod, 1450, mod, 170); }); text(p.barcode!, left + (modules * mod) / 2, 1672, 40, INK, { bold: false, max: 560 }); }
    }
  } else {
    text("Sur tout votre panier", mid, 640, 92, INK); text("dès", mid, 780, 92, INK, { bold: false });
    tag(840, 320, number(p.minCart), "FCFA");
    text("d'achats", mid, 1270, 82, GREEN); text(p.until, mid, 1360, 54, MUTED, { bold: false });
    p.notes.forEach((n, i) => text(n, mid, 1430 + i * 46, 40, MUTED, { bold: false, max: W - 500 }));
  }
  // pied : logo puis nom de la boutique, sur deux lignes si besoin
  let x = 90; const footY = H - 160;
  if (brand.logo) { const lw = brand.logo.width || 200, lh = brand.logo.height || 200; const k = Math.min(240 / lw, 140 / lh); c.drawImage(brand.logo, x, footY - (lh * k) / 2, lw * k, lh * k); x += lw * k + 24; }
  if (brand.shop) {
    const max = footRight - x; const parts = brand.shop.trim().split(/\s+/); let first = parts.join(" "), second = ""; font(56);
    while (c.measureText(first).width > max && parts.length > 1) { second = `${parts.pop()} ${second}`.trim(); first = parts.join(" "); }
    text(first, x, second ? footY - 12 : footY + 20, 56, GREEN, { align: "left", max }); if (second) text(second, x, footY + 52, 56, GREEN, { align: "left", max });
  }
}

export async function buildPostersPdf(posters: Poster[], copies: number, f: PosterFormat, brand: PosterBrand) {
  const { jsPDF } = await import("jspdf"); await posterFont();
  const doc = new jsPDF({ unit: "mm", format: [f.page[0], f.page[1]], orientation: f.page[0] > f.page[1] ? "landscape" : "portrait" });
  const canvas = document.createElement("canvas"); let n = 0, page = 0;
  for (const p of posters) {
    drawPoster(canvas, p, brand); const image = canvas.toDataURL("image/jpeg", 0.92);
    for (let i = 0; i < copies; i++, n++) {
      const slot = posterSlot(n, f); if (slot.page > page) { doc.addPage([f.page[0], f.page[1]], f.page[0] > f.page[1] ? "landscape" : "portrait"); page = slot.page; }
      doc.addImage(image, "JPEG", slot.x, slot.y, f.w, f.h, `affiche-${p.key}`, "FAST");
    }
  }
  return doc;
}
