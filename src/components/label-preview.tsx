import { layoutLabel, type LabelFormat, type LabelItem, type LabelKind } from "@/domain/labels";

/** Aperçu à l'écran, même mise en page que le PDF. */
export function LabelPreview({ item, kind, f }: { item: LabelItem; kind: LabelKind; f: LabelFormat }) {
  return (
    <svg viewBox={`0 0 ${f.w} ${f.h}`} width={f.w * 3.6} className="max-w-full h-auto rounded border border-line bg-white" role="img" aria-label={`Aperçu de l'étiquette ${item.name}`} fontFamily="Helvetica, Arial, sans-serif">
      {layoutLabel(item, kind, f).map((s, i) => s.t === "rect" ? <rect key={i} x={s.x} y={s.y} width={s.w} height={s.h} fill="#000" />
        : s.t === "tag" ? <g key={i}><path d={`M${s.x + 3} ${s.y}h${s.w - 3}v${s.h}h${-(s.w - 3)}l-3 ${-s.h / 2}z`} fill={s.color === "orange" ? "#E4572E" : "#000"} /><circle cx={s.x + 2.8} cy={s.y + s.h / 2} r={0.7} fill="#fff" /></g>
        : <text key={i} x={s.x} y={s.y} fontSize={s.size} fontWeight={s.bold ? 700 : 400} fill={s.color === "white" ? "#fff" : "#000"}>{s.text}</text>)}
    </svg>
  );
}
