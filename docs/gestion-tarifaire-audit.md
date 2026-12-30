# Gestion Tarifaire — audit et plan (à valider, aucun code écrit)

Demande : `docs/gestion-tarifaire.md`.

## Ce qui existe
- Réception : le coût est recalculé (coût moyen ou méthode de la boutique, frais compris) et chaque réception garde coût avant / après (`article_cost_events`). C'est la base des alertes.
- Historique des prix (`price_history`) : ancien et nouveau prix et coût, auteur. Sans motif ; écrit seulement en formule Business ou Pro pour les articles.
- Marge minimale de boutique (`minMarginPct`).
- Deux mécanismes de prix réduit : règles de prix (promotion, catégorie de client, quantité) et module Promotions.
- Coût des bundles recalculé par le serveur.

## Constats
1. **Défaut existant, reproduit sur le serveur d'essai :** une vente hors ligne est recalculée au prix du jour de la synchronisation. Hausse 1000 → 1200 : la vente payée 1000 est refusée (« Montant insuffisant »). Baisse 1000 → 800 : la vente payée 1000 est enregistrée à 800.
2. **Droits :** modifier un prix de vente (article, variante) demande seulement l'accès au module Stock ; un magasinier peut le faire. L'archivage et les promotions exigent un gérant.
3. Aucun prix programmé ni délégation aux prix.

## Plan
| Lot | Contenu |
|---|---|
| 0 (correctif) | Vente hors ligne au prix en vigueur au moment de la vente ; historique des prix écrit dans toutes les formules. Limite : la date vient du téléphone (45 jours au plus) ; un écart sera signalé |
| 1 | Chemin unique de changement de prix avec motif ; droits propriétaire, gérant, délégué ; écran « À revoir » (appliquer, modifier, ignorer, reporter) |
| 2 | Écrans Tarifs (modification groupée avec aperçu), Historique avec retour, Règles |
| 3 | Prix programmés, alertes promotions / bundles / variantes, étiquettes à réimprimer |
| 4 | Signalements comptables et rapports |

Nouvelles colonnes ou tables (motif, décisions, réglages, délégation) : procédure de mise à jour du schéma Appwrite à vérifier avant publication.

## Avancement
- Lot 0 : publié.
- Lot 1 (branche `claude/tarifs-lot1`) : droits sur les prix (article, variante, tarifs Pro), délégué aux prix (10 % au plus, jamais sous le coût), motif demandé dans les fiches, écran « Gestion Tarifaire » (prix à revoir après réception : appliquer, ignorer, reporter 7 jours ; seuil 3 %, arrondi 25 FCFA). Sans nouvelle colonne : droit rangé dans `staff.posRights`, décisions au journal.
- Lot 2 (branche `claude/tarifs-lot2`) : modification groupée par catégorie ou fournisseur (variation % ou marge visée, aperçu, 200 prix au plus, motif obligatoire), historique des 50 derniers changements avec retour à l'ancien prix, règles réglables (seuil, marge minimale boutique et par catégorie, arrondi, limite des délégués). Sans nouvelle colonne : règles et motifs au journal.
- Lot 3 (branche `claude/tarifs-lot3`) : prix programmés (jamais appliqués seuls : confirmation à la date prévue, règle « aucune action automatique »), « À surveiller » (vente sous le coût, promotions, tarifs spéciaux, bundles), prix après promotion dans l'aperçu groupé, étiquettes à réimprimer (30 jours ; marquées au téléchargement du PDF).
- Lot 4 (branche `claude/tarifs-lot4`) : rubrique « Rapport » (propriétaire et gérant) sur 30 ou 90 jours : changements de prix, stock vendu sous son coût (perte de valeur), commandes facturées au-delà de leur montant, supplément encaissé après les hausses appliquées depuis les alertes ; export Excel. Lecture seule : aucune écriture comptable. Non fait : signalements affichés à l'intérieur d'ICompta, FinI, Accueil et MASTER.
