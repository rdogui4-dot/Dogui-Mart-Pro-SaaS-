# Lot W-b — Cibles tactiles sur téléphone (rapport)

Date : 2026-12-29. Traite W3 de `docs/AUDIT-WEBAPP-2026-12.md`. W-a est publié. **Statut W-b : commité, NON publié.**

## Correctifs (sans changer le dessin)
| Cible | Correctif |
|---|---|
| Boutons-liens soulignés (« Voir tout », « Masquer », « Lire la suite », « Gérer », « Voir le détail », « Tout voir », « Voir le journal », « Ouvrir ») | La zone cliquable déborde de 14 px en haut et en bas (pseudo-élément), sur écran tactile ou étroit |
| Icônes « Définition » (27 px) | Même technique (`tap-ext`) |
| Boutons œil/téléchargement de Pilotage (30×44) | Largeur minimale 44 px |
| Cases à cocher et radios (13 px) | Taille 20 px ; l'étiquette qui les entoure fait au moins 40 px de haut |
Fichiers : `src/index.css`, `src/routes/activite.tsx`, `src/routes/pilotage.tsx`.

## Preuves
- Nouveau test navigateur `e2e/tactile.cjs` (ajouté à `run.sh all`) : vise réellement des points autour de chaque bouton/case/radio de 18 pages à 390 px, zone élargie comprise. **Avant : 25 contrôles trop petits (CSS retiré). Après : 368 contrôles examinés, 0 trop petit.**
- Captures vérifiées (Pilotage, Tableau de bord) : aucune dégradation visible.
- Suite unitaire : 154 fichiers, 1 935 tests verts ; `tsc` propre. Scénarios navigateur rejoués : shell, caisse, stock, achats-dépenses, clients-promotions, compta-finance, réglages, recette, master : 0 erreur.

## Limites
- Exemptés (hors texte courant) : liens au milieu d'une phrase (« FinI », « Équipe » dans Réglages) et champs de fichier masqués (`sr-only`).
- Mesure faite dans Chromium, pas sur un vrai téléphone. Les zones élargies peuvent chevaucher un voisin très proche : le test tolère ce cas si le contrôle fait déjà 32 px.
- Seules les 18 pages testées sont couvertes ; une nouvelle page avec un petit bouton non souligné ne sera pas élargie automatiquement (le test le signalera).
