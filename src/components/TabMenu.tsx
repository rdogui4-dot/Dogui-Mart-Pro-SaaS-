import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

const PHONE = "(max-width: 767px)";
const onPhoneChange = (cb: () => void) => { const m = window.matchMedia(PHONE); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); };

/**
 * Au téléphone, une longue série d'onglets se range dans une liste déroulante qui affiche la section ouverte.
 * Sur grand écran, ce composant disparaît (`md:contents`) : les rangées gardent leur présentation habituelle.
 * Jusqu'à trois onglets, ils restent affichés tels quels.
 */
export function TabMenu({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null); const [open, setOpen] = useState(false); const [state, setState] = useState({ label: "", count: 0 });
  // la section ouverte est lue dans les onglets eux-mêmes : aucune liste à tenir en double
  useEffect(() => {
    const items = box.current?.querySelectorAll('[role="tab"], nav a, nav button') ?? [];
    const on = box.current?.querySelector('[aria-selected="true"], [aria-current="true"], [aria-current="page"]');
    const label = on ? Array.from(on.childNodes, (n) => n.textContent?.trim()).filter(Boolean).join(" ") : "";
    if (label !== state.label || items.length !== state.count) setState({ label, count: items.length });
  });
  const phone = useSyncExternalStore(onPhoneChange, () => window.matchMedia(PHONE).matches, () => false);
  const long = state.count > 3;
  const pick = (e: MouseEvent) => { if ((e.target as HTMLElement).closest('[role="tab"], a, nav button')) setOpen(false); };
  const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); } };
  return (
    <div className="contents" onKeyDown={onKey}>
      {long && phone && <button type="button" role="combobox" aria-label="Section" data-tabmenu aria-expanded={open} onClick={() => setOpen(!open)} className="md:hidden no-print flex items-center justify-between gap-2 min-h-11 rounded-xl border border-line bg-surface px-4 text-sm font-semibold shadow-[var(--shadow-card)]">
        <span className="truncate"><span className="text-muted font-normal">Section : </span>{state.label || "Choisir"}</span><ChevronDown size={18} aria-hidden="true" className={`shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>}
      <div ref={box} onClick={pick} className={`md:contents ${!long ? "contents" : open ? "tabmenu-list" : "max-md:hidden"}`}>{children}</div>
    </div>
  );
}
