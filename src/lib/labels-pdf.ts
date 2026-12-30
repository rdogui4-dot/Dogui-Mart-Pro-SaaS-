import { layoutLabel, labelSlot, type LabelFormat, type LabelItem, type LabelKind } from "@/domain/labels";

const ORANGE: [number, number, number] = [228, 87, 46];
/** PDF des étiquettes : planche A4 ou une page par étiquette (imprimante à rouleau). Impression à 100 % (« taille réelle »). */
export async function buildLabelsPdf(items: LabelItem[], kind: LabelKind, f: LabelFormat) {
  const { jsPDF } = await import("jspdf");
  const format: [number, number] = f.page ? [f.page[0], f.page[1]] : [f.w, f.h]; const orientation = format[0] > format[1] ? "landscape" : "portrait";
  const doc = new jsPDF({ unit: "mm", format, orientation }); let page = 0;
  items.forEach((item, n) => {
    const slot = labelSlot(n, f); if (slot.page > page) { doc.addPage(format, orientation); page = slot.page; }
    for (const s of layoutLabel(item, kind, f)) {
      const x = slot.x + s.x, y = slot.y + s.y;
      if (s.t === "rect") { doc.setFillColor(0, 0, 0); doc.rect(x, y, s.w, s.h, "F"); }
      else if (s.t === "tag") {
        doc.setFillColor(...(s.color === "orange" ? ORANGE : [0, 0, 0] as [number, number, number])); const p = 3; // pointe à gauche et trou d'attache
        doc.lines([[s.w - p, 0], [0, s.h], [-(s.w - p), 0], [-p, -s.h / 2], [p, -s.h / 2]], x + p, y, [1, 1], "F", true);
        doc.setFillColor(255, 255, 255); doc.circle(x + 2.8, y + s.h / 2, 0.7, "F");
      } else { doc.setFont("helvetica", s.bold ? "bold" : "normal"); doc.setFontSize(s.size * 2.8346); doc.setTextColor(s.color === "white" ? 255 : 0); doc.text(s.text, x, y); }
    }
  });
  return doc;
}
