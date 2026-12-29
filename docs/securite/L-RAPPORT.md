# Lot L — Réception d'articles suivis par lot : péremption seule

Demande : ne saisir que la date de péremption (plus de numéro de lot) à la réception.

- Serveur (`tracking.ts` `normalizeLotParts`, option `autoLotNo`, activée pour la réception d'achat `po.receive` / validation de réception) : sans numéro de lot, le lot est nommé `P-AAAA-MM-JJ` d'après la péremption ; deux lignes (ou deux livraisons) de même péremption = même lot, quantités additionnées ; péremption obligatoire. Un numéro de lot saisi reste accepté (API, lots existants). Les autres actions de lot (entrée manuelle, rangement) gardent le numéro obligatoire.
- Interface : champ « N° de lot » retiré des formulaires de réception (Fournisseurs et Achats) ; date de péremption obligatoire ; bouton « + autre date de péremption ».
- Lots existants inchangés ; séries non concernées ; FEFO, retours et transferts inchangés (ils utilisent l'identifiant du lot).
- Vérifications : vitest 155 fichiers / 1 956 tests, `tsc` propre, e2e achats-depenses et facture-reception OK. Aucun e2e navigateur dédié au formulaire de lots (non testé visuellement) ; Appwrite réel non exercé.
