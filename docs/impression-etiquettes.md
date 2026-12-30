# « Impression d’étiquettes » (réalisé sur la branche claude/etiquettes, non publié)

À faire après le lot 5 du nouveau design, en premier (choix du propriétaire) : avant la Gestion Tarifaire et la Démarque et pertes.

## Placement
Menu « Étiquettes », famille « Articles et stock ». Proposé dans toutes les formules (à confirmer).

## Modèles
| Modèle | Contenu |
|---|---|
| Étiquette produit | Nom, code-barres, référence, lot et date de péremption s'ils existent |
| Étiquette prix | Nom, prix en grand au style étiquette, unité, code-barres |

## Sélection
Tous les articles, par catégorie, par arrivage ou un par un, variantes comprises ; nombre par article (reprise possible de la quantité reçue) ; aperçu et PDF.

## Formats (validés)
- Planche A4 autocollante.
- Rouleau pour imprimante à étiquettes (ex. 40 × 30 mm, 50 × 30 mm).

## Articles sans code-barres
Code interne à usage magasin, enregistré seulement après confirmation ; un code existant n'est jamais remplacé.

## Liens
Gestion Tarifaire : liste des étiquettes à réimprimer. Démarque : ancien prix barré. Promotion : prix affiché seulement pendant sa durée, avec la date de fin.

## Vérification
Codes décodables contrôlés à l'écran ; lecture sur papier à tester avec l'imprimante et le lecteur du commerçant.

## Réalisé
Écran « Étiquettes » (`/etiquettes`), toutes formules ; codes EAN-13 ou Code 128 ; codes internes préfixe 20 après confirmation (action `article.barcode.assign`) ; planche A4 3 × 8 et rouleaux 50 × 30 et 40 × 30 mm.

## Pas encore fait
Prix de promotion avec date de fin ; liste « à réimprimer » (avec la Gestion Tarifaire) ; étiquette de démarque. Lecture sur papier à tester par le commerçant.
