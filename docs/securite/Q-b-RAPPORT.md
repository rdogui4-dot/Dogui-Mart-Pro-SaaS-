# Lot Q-b — Charte graphique : logos et icônes

- Logos de la charte (SVG, non retouchés) dans `public/brand/` : horizontal, vertical, icône, icône d'application, versions fond vert et noir.
- Application : `Logo.tsx` réécrit (logo horizontal couleur en thème clair, version fond vert en thème sombre — la charte interdit un fond sans contraste) ; barre latérale = logo horizontal fond vert (déplié) / icône d'application (repliée) ; en-tête mobile = icône seule ; écrans connexion, inscription, invitation, mentions légales = logo horizontal ; page publique `/presentation/` = logo horizontal.
- Icônes générées par `scripts/make-brand.cjs` (réécrit, à partir des SVG) : `icon.svg` (favicon), favicon 32/48 + `.ico`, `icon-192/512`, `icon-maskable-512`, `apple-touch-icon`, `logo.png` (aperçu de partage), icône Windows/bureau `desktop/build/icon.png`.
- Supprimés : ancien logo « M » bleu nuit et or (composants `Wordmark`/`MarkInline`, `logo-white-on-navy.svg`, `icon-maskable.svg`, anciens PNG), ancien générateur de marque. Cache du service worker incrémenté (v6) pour remplacer les anciennes icônes.
- Gardé : icône MASTER DOGUI (identité propre), logo d'entreprise téléversé par chaque commerce (reçus, factures), textes « DOGUI MART PRO » (nom du produit).
- Vérifications : vitest 1 957, tsc, e2e logo (clair/sombre, 390 et 1280 px, manifeste, présentation), shell, tactile, settings, police-sidebar OK. Non testé : installation réelle de l'application (Android/Windows) — l'icône s'actualise au rechargement ou à la réinstallation ; l'installateur Windows (v1.0.3) n'est pas reconstruit.
