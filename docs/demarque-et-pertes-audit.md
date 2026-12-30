# Démarque et pertes — audit et plan

Demande validée : `docs/demarque-et-pertes.md`. Aucun code modifié à ce stade.

## Ce qui existe
- Péremption : alertes à 30 jours (palier unique, non réglable), prélèvement du lot qui expire en premier, vente des lots périmés bloquée par défaut (le propriétaire peut l'autoriser).
- Sortie en perte : mise au rebut d'un **lot** (`lot.writeoff`, formules avec lots) ; retour client « abîmé » ; changement d'état d'un numéro de série.
- Réception : unités endommagées ou refusées suivies dans les réclamations fournisseur (renvoi, rebut, remise en stock).
- ICompta (Pro) propose une écriture pour chaque mouvement de perte, à confirmer.

## Manques
1. Un article **sans lot** ne peut pas être déclaré cassé, périmé, donné ou consommé : il ne reste que le comptage de stock, qui perd le motif.
2. Aucun signalement par le vendeur ni validation ; pas de seuil d'accord du propriétaire ; pas d'annulation par écriture inverse.
3. Aucune démarque de prix liée à un lot, ni étiquette « Démarque » à la caisse.
4. Aucun rapport des pertes par motif.

## Défaut trouvé
`icompta-pro.ts` valorise une perte au coût actuel de l'**article**, même quand la perte concerne une variante (le coût de la variante est ignoré), et ne fige pas le coût au moment de la perte.

## Plan proposé (un lot à la fois, sans nouvelle colonne)
| Lot | Contenu |
|---|---|
| 1 | « Déclarer une perte » au téléphone pour tout article : casse, périmé, avarie, don, consommation interne. Signalement, validation, seuil propriétaire, annulation, coût figé. Correction du défaut ci-dessus. |
| 2 | Péremption : paliers réglables, démarque conseillée à confirmer, prix réduit sur le lot à la caisse (hors ligne compris), sans cumul avec les promotions, bundles signalés. |
| 3 | Produit abîmé mais vendable : prix réduit avec étiquette à code-barres ; retour fournisseur relié aux réclamations (attente d'avoir, non compté en perte). Photo facultative. |
| 4 | Rapports : pertes par motif, montant récupéré par la démarque, articles à moins commander ; export comptable. |

## Décisions à confirmer
- Qui valide : propriétaire et gérant, plus un « délégué aux pertes » désigné par le propriétaire.
- Accord du propriétaire au-delà de 25 000 FCFA au coût (réglable).
- Formules : déclaration des pertes à partir de Business ; péremption avec les formules qui ont les lots.

Le traitement fiscal des destructions et des dons reste à confirmer avec le comptable.

## Avancement
- Lot 1 (branche `claude/demarque-lot1`) : écran « Pertes » (Business et Pro). Signalement par la Caisse ou le Stock, validation par le propriétaire, le gérant ou un délégué aux pertes, seuil d'accord du propriétaire réglable (25 000 FCFA au coût), annulation par mouvement inverse, coût figé ; ICompta valorise à ce coût (et au coût de la variante), sans proposer d'écriture pour une perte annulée. Sans nouvelle colonne.
- Limites : photo non prise en charge ; les articles à numéro de série restent gérés dans Séries ; les rapports Stock existants comptent encore une perte annulée (à corriger au lot 4) ; en ligne seulement.
- Lot 2 (branche `claude/demarque-lot2`) : onglet « Péremption » (formules avec lots) : lots périmés ou proches, paliers 30/15/7 jours à −20/−35/−50 % réglables par le propriétaire, démarque appliquée après confirmation, bundles signalés. À la Caisse, seule la quantité prise sur le lot démarqué est réduite, sans cumul avec promotion ni remise ; la vente hors ligne garde le prix affiché. Un lot périmé ne se démarque pas. Sans nouvelle colonne.
- Limites : la tuile de la Caisse affiche le prix normal (la réduction apparaît dans le panier) ; pas de démarque pour les bundles ; pas d'alerte envoyée hors de l'écran.
- Lot 3 (branche `claude/demarque-lot3`) : onglet « Abîmés » : quelques exemplaires mis en vente à prix réduit avec leur propre code-barres et étiquette PDF, vendus à la Caisse à côté du plein tarif (y compris hors ligne), sans remise ni promotion en plus ; retour fournisseur rattaché à une réception (réclamation, pas une perte) ; don ou destruction renvoyés vers la déclaration ; photo facultative sur une perte. Sans nouvelle colonne.
- Limites : pas de prix abîmé pour les bundles ni les articles suivis par lot ou numéro de série ; un article abîmé retourné par le client revient dans le stock normal ; le retour fournisseur exige le droit d'achats (gérant ou propriétaire) ; une vente par le code normal peut aussi sortir un exemplaire abîmé du stock.
- Lot 4 (branche `claude/demarque-lot4`) : onglet « Rapport » (30, 90 jours ou 12 mois) : pertes par motif et par article au coût, encaissé par les ventes à prix réduit, articles à commander en moins (au moins 10 % des sorties perdues), export Excel. Les pertes annulées ne comptent plus dans ce rapport, dans Stock Pro ni dans l'analyse du stock. Réservé aux validateurs, formules Business et Pro.
- Limites : une vente en partie remboursée reste comptée en entier ; les pertes saisies ailleurs sont au coût actuel ; la suggestion de commande est indicative et ne modifie aucune commande.
