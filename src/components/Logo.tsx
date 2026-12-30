/** Logo Dogui Mart Pro (charte graphique 2026) : tuile verte « D » avec œillet orange, nom « Dogui Mart » et pastille PRO. Fichiers dans public/brand/ (générés par la charte, jamais retouchés). */
const base = () => import.meta.env.BASE_URL;
/** Icône seule (tuile verte à coin coupé, fond transparent) : en-tête mobile, favicon. Taille minimale de la charte : 24 px. */
export function LogoMark({ size = 40 }: { size?: number }) {
  return <img src={`${base()}icon.svg`} width={size} height={size} alt="" aria-hidden="true" className="shrink-0" />;
}
/** Logo horizontal complet. Thème clair : version couleur ; thème sombre : version sur fond vert (la charte interdit un fond sans contraste). `size` = hauteur approximative du symbole. */
export function Logo({ size = 40, tagline = false }: { size?: number; tagline?: boolean }) {
  const h = Math.round(size * 1.25);
  return (
    <span className="inline-flex flex-col items-start">
      <img src={`${base()}brand/logo-horizontal.svg`} height={h} width={Math.round(h * 1220 / 280)} alt="Dogui Mart Pro" className="dmp-logo-light shrink-0" />
      <img src={`${base()}brand/logo-horizontal-fond-vert.svg`} height={h} width={Math.round(h * 1220 / 280)} alt="Dogui Mart Pro" className="dmp-logo-dark shrink-0" />
      {tagline && <span className="text-muted mt-1" style={{ fontSize: size * 0.3 }}>Gestion de commerce</span>}
    </span>
  );
}
/** Tête de la barre latérale (fond vert de la charte dans les deux thèmes) : logo horizontal déplié, icône d'application repliée. */
export function RailBrand({ collapsed }: { collapsed: boolean }) {
  return collapsed
    ? <img src={`${base()}brand/icone-application.svg`} width={44} height={44} alt="" aria-hidden="true" className="shrink-0 rounded-xl" />
    : <img src={`${base()}brand/logo-horizontal-fond-vert.svg`} width={216} height={50} alt="" aria-hidden="true" className="shrink-0 rounded-xl" />;
}
