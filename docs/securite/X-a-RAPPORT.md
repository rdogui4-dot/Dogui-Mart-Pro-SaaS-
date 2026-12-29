# Lot X-a — Réception de commande → facture fournisseur « à confirmer » (serveur)

Demande du propriétaire : une réception de commande crée automatiquement une facture dans la zone Factures (le « bulletin » et la facture sont le même objet).

## Ce qui change
- **Validation d'une réception** (`purch.receipt.validate`) et **réception directe** (`po.receive`, page Achats) créent UNE facture par réception : quantités **acceptées** × prix de commande (+ TVA de la commande). Frais exclus (déjà dans le coût de revient). Endommagé / refusé exclus. Aucune quantité acceptée : aucune facture.
- La facture est **à confirmer** (`provisional: true`, numéro `PF-…`) : ni dette, ni écriture comptable, ni paiement tant qu'elle n'est pas confirmée avec la référence et le montant réels (`purch.invoice.confirm`, inchangé).
- **Idempotent** : identifiant déterministe par (commerce, réception) ; rejouable, validations simultanées sans doublon.
- **Le stock n'est jamais bloqué** par la facture (échec de création = réception valide ; reprise par `purch.receipt.invoice`, bouton manuel, aussi pour les anciennes réceptions — jamais en masse).
- **Fin de la facture provisoire à la validation de la commande** (modèle précédent). Une ancienne facture provisoire de commande entière est annulée (`void`, jamais supprimée) à la première réception.
- La facture réelle créée par `invoice.supplier.create` annule les factures « à confirmer » de la commande (remplacement, pas de double comptage).
- **Correction de fond** : une facture fournisseur « à confirmer » ou annulée n'est plus comptée comme dette dans les rapports (`reports`), l'échéancier (`fin.dues`), la balance âgée ICompta et le lettrage.

## Règle 5 (CLAUDE.md)
Création automatique = conséquence directe de la validation manuelle de la réception, sans effet financier avant confirmation manuelle, tracée (historique + journal d'audit). Interprétation à confirmer par le propriétaire.

## Vérifications
- vitest : 155 fichiers / 1 943 tests OK ; `tsc` propre.
- Mutation : sans le correctif, 9 tests du lot échouent.
- e2e navigateur relancés (achats, fournisseurs, compta-finance, kit…) : OK ; `avoirs-precommande` : 2 échecs identiques AVANT mes changements (non liés).
- Limites : MemoryStore / Appwrite simulé ; interface (badge, lien, bouton) = lot X-b.

## Décision du propriétaire (règle 5)
Le propriétaire a tranché : la création automatique de la facture à la validation de la réception est **conservée** (pas de simple proposition). Elle reste encadrée : déclenchée par la validation manuelle de la réception, sans effet financier avant confirmation manuelle, tracée (historique + journal d'audit), idempotente.
