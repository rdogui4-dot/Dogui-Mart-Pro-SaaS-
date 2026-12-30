# Module « Gestion Tarifaire » (demande validée, non commencé)

Validé par le propriétaire : nom « Gestion Tarifaire », placement dans la famille « Administration » du menu, formules Business et Pro. À commencer après le lot 5 du nouveau design, avec audit et plan avant tout code.

## Objectif
Éviter de vendre à perte ou avec une marge trop faible quand le coût d'un article change.
L'application ne connaît pas les prix du marché : le signal est le coût réel à la réception (frais compris) ou un prix fournisseur saisi.

## Déclenchement et proposition
- À la validation d'une réception : comparaison au dernier coût d'achat et au prix commandé.
- Alerte si l'écart atteint 3 % (hausse ou baisse) ou si la marge passe sous le minimum.
- Prix conseillé : conserve la marge visée, arrondi à 25 FCFA.
- Choix : appliquer, modifier, ignorer (avec motif), reporter. Aucun prix ne change sans confirmation.

## Droits
| Personne | Droits |
|---|---|
| Propriétaire | Tout, dont désigner ou retirer un délégué |
| Gérant | Valider et modifier les prix, régler les marges |
| Délégué aux prix | Modifier dans les limites fixées (ex. 10 % au maximum) |
| Vendeur | Aucune modification |

Vendre sous le coût exige l'accord du propriétaire ou du gérant.

## Écrans
À revoir · Tarifs (modification par catégorie ou fournisseur après aperçu) · Programmés (date d'effet) · Historique (auteur, date, motif, retour à l'ancien prix) · Règles (marge minimale, seuil, arrondi, délégations).

## Comptabilité
- Ventes passées et écritures validées jamais modifiées ; le nouveau prix vaut pour les ventes suivantes, sans écriture comptable.
- Stock valorisé au coût moyen pondéré.
- Prix de vente possible sous le coût du stock : perte de valeur signalée au comptable, jamais passée automatiquement.
- Écart commande / facture signalé pour réclamation fournisseur.

## Promotions et bundles (règles validées)
La Gestion Tarifaire ne modifie que le **prix de vente normal**. Elle ne crée, ne modifie et n'arrête jamais une promotion ni un bundle.
- La promotion reste active et se calcule sur le nouveau prix normal ; l'aperçu montre le prix après promotion, avant et après.
- Alerte si une promotion à prix fixe ne réduit plus rien ou passe sous le coût ; les articles en promotion sont signalés à part lors d'une modification en masse.
- La fin d'une promotion ne change pas le tarif.
- Le prix d'un bundle ne change pas tout seul ; « À revoir » montre son nouveau coût, sa marge et l'économie client, et signale une vente à perte ou un bundle plus cher que ses articles séparés. Son prix se valide dans Bundles.
- Changement programmé pendant une promotion : avertissement et proposition d'attendre la fin de l'offre.
- Remises cumulées : l'alerte porte sur le prix final payé.
- Tarifs par quantité ou par client affichés à côté, pour repérer un tarif réduit devenu plus cher que le prix normal.
- Test obligatoire : à prix égal, total en caisse identique pour une promotion et un bundle avec et sans le module.

## Modules concernés
Achats, Articles, variantes et conditionnements, Bundles, Caisse (paniers en attente, hors ligne), Promotions, Stock, Chiffres, Rapports, ICompta et FinI (signalements sans écriture automatique), Accueil, MASTER, Sécurité (journal).

## Autres protections
Isolation par commerce ; chaque modification journalisée ; liste des étiquettes à réimprimer. Placement : famille « Administration » ; formules Business et Pro.

## Étapes
1. Détection, écran « À revoir », application confirmée, droits.
2. Bundles, variantes, promotions, caisse hors ligne.
3. Comptabilité, rapports, suivi des pertes évitées.
