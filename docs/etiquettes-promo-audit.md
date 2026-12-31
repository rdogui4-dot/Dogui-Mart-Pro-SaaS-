# Audit « Promotion à date de fin »

Date : 2026-12-31. Aucun code écrit ; plan à valider.

## Constat : la fonction demandée existe déjà
Le module Promotions a une date et une heure de début et de fin obligatoires, plusieurs types de remise (dont le prix spécial) et s'arrête seul à la fin : le tarif de l'article n'est jamais modifié. La recommander comme chantier à faire était une erreur.

## Ce qui manque
Aucune étiquette de rayon ne montre le prix promotionnel ni sa date de fin (prévu dans `impression-etiquettes.md`, pas réalisé).

## Plan (un seul lot)
1. Sur une promotion active ou programmée : bouton « Imprimer les étiquettes ».
2. Étiquette : nom, ancien prix barré, prix promo en grand, « Jusqu'au JJ/MM/AAAA » (et « À partir du » si programmée), code-barres ; mêmes formats que les étiquettes de démarque.
3. Seulement pour les promotions dont le prix vaut pour tout client et pour une seule unité (pourcentage, montant ou prix spécial, sur des articles ou une catégorie). Les autres (code, coupon, quantité minimum, panier, clients choisis, offres « achetez… ») sont signalées « sans étiquette de prix », pour ne pas afficher un prix que la Caisse refuserait.
4. Prix calculé par le moteur des promotions de la Caisse, pas par un calcul à part.
5. Rappel de retirer les étiquettes à la fin ou à la suspension.

Sans nouvelle table ni colonne ; mêmes droits et formules que les Promotions.

## Limites
- Une étiquette imprimée ne disparaît pas seule à la fin de la promotion : la date imprimée informe le client.
- Une autre promotion prioritaire ou un tarif spécial peut donner un prix différent à la Caisse.

## Réalisé
Branche `claude/etiquettes-promo` : bouton « Imprimer les étiquettes » sur une promotion active ou programmée (`src/domain/promo-labels.ts`). Essayé à l'écran et en PDF ; impression sur papier à essayer par le commerçant.
