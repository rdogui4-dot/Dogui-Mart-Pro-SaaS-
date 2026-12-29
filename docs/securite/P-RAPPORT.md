# Lot P — Police Goudy Old Style et nouvelle barre latérale

- Police : `GOUDOS.woff` (fichier fourni par le propriétaire, qui confirme détenir la licence) embarquée dans `src/assets/fonts/GoudyOldStyle.woff` (hors ligne, CSP `font-src 'self'` respectée). Police de toute l'application ; secours : Inter puis polices système. Une seule graisse : `font-synthesis: none` (pas de faux gras, hiérarchie par taille et couleur) ; corps à 1,0625 rem (la police est petite). Reçus et PDF inchangés (polices propres).
- Barre latérale : dégradé et filet de séparation, libellé « MENU », icônes en pastilles, module actif = teinte + barre dorée à gauche + pastille dorée, cibles de 44 px, état replié conservé, focus visible conservé.
- Interprétation retenue pour « Goudy uniquement » : Goudy partout. Retour à Inter ailleurs = une seule variable (`--font-sans`).
- Vérifications : vitest 1 957 OK, build OK, e2e shell / tactile / settings / fx3d OK, nouveau `police-sidebar` OK (police chargée, un seul module actif, barre repliée 72 px). Chromium seulement ; chiffres tabulaires non garantis par la police.

## P2 — Rogbold pour le gras
- Police `Rogbold` (fichier fourni par le propriétaire, `src/assets/fonts/Rogbold.woff`, police condensée grasse, accents couverts) : même famille « Goudy Old Style » déclarée deux fois — graisses 100–500 = Goudy, 600–900 = Rogbold. Tout texte en gras (titres, boutons, totaux, `font-semibold`/`font-bold`) passe donc en Rogbold, sans faux gras ; le texte courant reste en Goudy.
- Licence de Rogbold : non confirmée par le propriétaire (fichier issu de font.download) — à confirmer.
- Retour arrière : supprimer la seconde déclaration `@font-face`.
- Vérifications : tsc, vitest, e2e shell/tactile/settings et police-sidebar (deux fichiers de police chargés).
