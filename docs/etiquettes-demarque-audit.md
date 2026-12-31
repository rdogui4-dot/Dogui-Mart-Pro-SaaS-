# Audit « Étiquettes de démarque »

Date : 2026-12-31. Aucun code écrit ; plan à valider.

## Ce qui existe
- Péremption : démarque par lot, confirmée à la main ; la Caisse l'applique au code-barres habituel de l'article (hors ligne compris), sur les unités du lot qui expire en premier.
- Étiquettes : trois formats (A4 24, rouleaux 50 × 30 et 40 × 30 mm), mise en page commune à l'aperçu et au PDF (`src/domain/labels.ts`).
- Aucune étiquette de démarque : le client ne voit pas le prix réduit en rayon.

## Défaut trouvé
L'écran Péremption annonce un prix par `arrondi(prix × (1 − %))`, la Caisse calcule `prix − arrondi(prix × %)`. Exemple : 990 FCFA à −35 % : écran 644, Caisse 643. À corriger dans ce lot : un seul calcul pour l'écran, l'étiquette et la Caisse (celui de la Caisse, inchangé).

## Plan (un seul lot)
1. Bouton « Imprimer les étiquettes » sur chaque lot démarqué de l'onglet Péremption.
2. Étiquette : nom, « −35 % », ancien prix barré, nouveau prix en grand, date « À consommer avant le », code-barres habituel de l'article.
3. Nombre proposé = quantité restante du lot, modifiable ; choix du format ; aperçu puis PDF.
4. Article sans code-barres : étiquette sans code, avec renvoi vers l'écran Étiquettes pour en attribuer un.
5. Au retrait d'une démarque : rappel de retirer les étiquettes du rayon.

Sans nouvelle table ni colonne ; mêmes droits que la démarque (formules avec lots).

## Limites
- Le code-barres est celui de l'article : la Caisse ne distingue pas un exemplaire étiqueté d'un exemplaire d'un autre lot. Elle applique la remise selon l'ordre de sortie, comme aujourd'hui.
- Sur plusieurs unités, l'arrondi se fait sur la ligne : l'écart avec la somme des étiquettes peut atteindre quelques francs.
- Un tarif spécial (client, quantité) change le prix de base : l'étiquette montre le prix catalogue.
- Lecture sur papier à essayer avec l'imprimante du commerçant.

## Réalisé
Branche `claude/etiquettes-demarque` : plan ci-dessus, et prix de l'écran Péremption aligné sur la Caisse (`reducedPrice`). Essayé à l'écran et en PDF ; impression et lecture sur papier à essayer par le commerçant.
