# Lot Q-a — Charte graphique : police Dogui Sans et palette

- Police : Dogui Sans Regular 400 / Bold 700 (woff2 fournis par le propriétaire) embarquées dans `src/assets/fonts/` et `public/presentation/fonts/`. Secours : Arial. Corps 16 px (charte). Goudy Old Style, Rogbold et Inter supprimés (fichiers, déclarations, dépendance `@fontsource-variable/inter`).
- Palette : vert marché #0E5B43 (accent, boutons, barre latérale), orange étiquette #E4572E (prix, promotions, pastille du module actif), crème #FBF6EE (fond), encre #17201C (texte). Thème sombre dérivé (fond #0F1714, vert éclairci, orange conservé) car la charte n'en définit pas.
- Contrastes : `scripts/contrast.mjs` — 43 paires par thème, minimum 3,68 (clair) et 4,30 (sombre), aucun échec. Conformément à la charte, l'orange n'est utilisé comme fond que pour des éléments larges ou des icônes (jamais de petit texte blanc sur orange).
- Recoloré : application, barre latérale, illustration de boutique, thèmes clair/sombre, `theme-color`, manifeste, page publique `/presentation/`, page réseau du serveur local, graphiques 3D.
- Inchangé volontairement : bloc MASTER DOGUI (identité propre), couleurs sémantiques ok/alerte/erreur/info, polices des reçus et PDF.
- Logos et icônes (application installée, favicon, Windows, PDF) : lot Q-b.
- Vérifications : vitest 1 957, tsc, build, e2e shell/tactile/settings/fx3d/achats-depenses/police-sidebar OK, empreintes IA conformes. Chromium seulement.
