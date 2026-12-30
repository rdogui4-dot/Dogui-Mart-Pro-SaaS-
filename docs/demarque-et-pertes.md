# « Démarque et pertes » (demande validée, non commencé)

À commencer après le lot 5 du nouveau design, avec audit et plan avant tout code. Lié à `docs/gestion-tarifaire.md`.

Base existante à auditer : alertes de péremption, prélèvement du lot qui expire en premier, blocage possible des lots périmés, mouvement de stock « perte », articles abîmés à la réception et au retour.

## Objectif
Vendre avant de perdre, déclarer chaque perte, garder un stock et des comptes justes.

## Trois cas
| Cas | Exemples | Traitement |
|---|---|---|
| Démarque de prix (vendable) | Péremption proche, emballage abîmé | Prix réduit avant la perte |
| Démarque connue (invendable) | Casse, périmé, avarie, don, consommation interne | Sortie de stock déclarée |
| Démarque inconnue | Vol, erreur, écart de comptage | Constatée à l'inventaire |

## Péremption proche
- Alertes par paliers réglables (ex. 30, 15, 7 jours).
- Démarque conseillée (ex. −20 %, −35 %, −50 %), à confirmer.
- Le prix réduit vise le lot concerné et s'arrête quand il est épuisé ou périmé.
- Un produit périmé ne peut plus être vendu.

## Produit abîmé ou cassé
- Saisie rapide au téléphone : article, quantité, motif, photo facultative.
- Décision : prix réduit, retour fournisseur, don ou destruction.
- Couvre réception, magasin et retours clients.

## Droits
Le vendeur signale, le gérant ou le délégué valide ; accord du propriétaire au-delà d'un montant fixé. Une erreur s'annule par écriture inverse, sans effacer l'historique.

## Comptabilité
- Perte valorisée au coût.
- Écriture proposée dans ICompta, confirmée par le commerçant.
- Retour fournisseur : attente d'un avoir, pas compté comme perte.
- Traitement fiscal des destructions et dons à confirmer avec le comptable.

## Répartition sans conflit
- Gestion Tarifaire : décide des prix réduits.
- Stock : casses et sorties.
- Promotions et bundles : pas de cumul avec la démarque sans accord ; bundle contenant le lot concerné signalé.
- Caisse : applique le prix, étiquette « Démarque ».
- Chiffres et Rapports : pertes par motif, montant récupéré, articles à moins commander.
