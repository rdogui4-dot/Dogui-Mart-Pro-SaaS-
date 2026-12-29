# Lot Y — Numéro de facture automatique (+ correction critique de X-a)

## Correction critique de X-a (publié)
La facture créée à la réception portait une colonne `auto` **absente du schéma Appwrite réel** : en production, Appwrite aurait refusé l'écriture et la facture n'aurait jamais été créée (erreur avalée pour ne pas bloquer le stock). Corrigé (colonne retirée). Garde-fou ajouté : le magasin de test des achats refuse désormais toute colonne absente de `scripts/schema.mjs` (sans le correctif : 13 tests échouent). **À déployer.**

## Fonction
- Réglage **« Numéro de facture automatique »** (Réglages › Règles de gestion), propriétaire seulement, désactivé par défaut (`shops.autoInvoiceNo`).
- Si activé et si la facture reçue n'a pas de numéro (référence vide ou case « Facture sans numéro » cochée), la confirmation (`purch.invoice.confirm`) et la saisie (`purch.invoice.save`) attribuent `DMP-000001`, `DMP-000002`… : séquentiel par commerce, sans trou ni doublon (rang réservé de façon atomique dans `payment_refs`, libéré si l'enregistrement est refusé), jamais modifié ensuite, repéré « n° généré » (`invoices.refAuto`).
- Une référence saisie n'est jamais remplacée ; référence saisie + « sans numéro » = refusé ; option désactivée : référence obligatoire comme avant.
- Les numéros générés sont exclus du contrôle « même référence » ; « même montant, dates proches » reste actif.
- Historique et journal d'audit indiquent le numéro généré.

## Schéma Appwrite réel (projet Dogui Mart Pro uniquement)
Colonnes facultatives ajoutées et vérifiées « available » : `shops.autoInvoiceNo`, `invoices.refAuto` (aussi dans `scripts/schema.mjs`).

## Vérifications
vitest 155 fichiers / 1 949 tests OK, `tsc` propre ; scénario navigateur `e2e/facture-numero-auto.cjs` (option off → active → DMP-000001 puis DMP-000002) ; scénarios réception, réglages, achats OK.
Limites : Appwrite réel non exercé de bout en bout ; préfixe `DMP-` choisi par le propriétaire.
