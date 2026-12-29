# Lot X-b — Interface : réception → facture « à confirmer »

- **Onglet Factures** (Achats) : badge = nombre de factures « à confirmer » ; libellé d'état « À confirmer ».
- **Fiche de réception validée** (gérant) : lien vers la facture créée (numéro, montant, état) ; si aucune facture (anciennes réceptions, échec passager) : bouton « Créer la facture » (`purch.receipt.invoice`), une réception à la fois, idempotent. Le magasinier ne voit aucun montant (`canInvoice: false`).
- **Serveur** : `purch.receipt.get` renvoie `canInvoice` et `invoice` ; `purch.invoice.list` renvoie `totals.toConfirm`.
- **Tests** : nouveau scénario navigateur `e2e/facture-reception.cjs` (validation depuis l'écran → facture 4 130 F sans écriture, badge, confirmation avec la vraie référence, bouton pour ancienne réception), ajouté à `run.sh all` ; test serveur du lien et de la confidentialité. vitest 155 fichiers / 1 944 tests OK, `tsc` propre ; scénarios Achats, kit7, kit21b, tactile OK.
- **Limites** : Appwrite réel non testé ; `avoirs-precommande` garde 2 échecs antérieurs à ces lots (non investigués).
