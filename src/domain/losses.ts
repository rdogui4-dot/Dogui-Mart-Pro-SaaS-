/** Démarque connue : motifs de sortie et seuil au-delà duquel l'accord du propriétaire est demandé. */
export const LOSS_MOTIFS = [
  { id: "casse", label: "Casse" }, { id: "perime", label: "Périmé" }, { id: "avarie", label: "Avarie" },
  { id: "don", label: "Don" }, { id: "conso", label: "Consommation interne" },
] as const;
export type LossMotif = (typeof LOSS_MOTIFS)[number]["id"];
export const motifLabel = (id: string): string => LOSS_MOTIFS.find((m) => m.id === id)?.label ?? "Perte";
export const isMotif = (id: unknown): id is LossMotif => LOSS_MOTIFS.some((m) => m.id === id);
export const DEFAULT_OWNER_THRESHOLD = 25_000;
