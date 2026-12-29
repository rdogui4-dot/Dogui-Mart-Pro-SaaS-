# Lot Z — Numéro automatique dès la facture de réception

Constat du propriétaire (production) : la facture créée à la réception n'avait pas de numéro DMP-… alors que l'option était attendue active.

- Option activée : la facture créée par la validation d'une réception (ou la réception directe) reçoit tout de suite `DMP-000001`, `DMP-000002`… (rang réservé atomiquement, libéré si l'écriture échoue), marquée « généré ».
- À la confirmation : sans saisie, le numéro DMP est conservé ; avec le vrai numéro du fournisseur, il le remplace (`refAuto` repasse à faux, l'ancien numéro reste dans l'historique). Un numéro remplacé laisse un trou dans la séquence (assumé).
- Option désactivée : aucun changement (référence = bon de livraison).
- Rejouer une validation ne consomme aucun numéro. Doublon de vrai numéro fournisseur toujours détecté ; un numéro DMP n'est jamais un doublon.
- Aucune nouvelle colonne Appwrite (`refAuto`, `autoInvoiceNo` déjà créées au lot Y).
- Vérifications : vitest 155 fichiers / 1 954 tests, `tsc` propre, e2e `facture-numero-auto` OK. Appwrite réel non exercé de bout en bout.
