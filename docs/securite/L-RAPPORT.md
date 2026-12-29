# Lot L — Réception d'articles suivis par lot : péremption seule

Demande : ne saisir que la date de péremption (plus de numéro de lot) à la réception.

- Serveur (`tracking.ts` `normalizeLotParts`, option `autoLotNo`, activée pour la réception d'achat `po.receive` / validation de réception) : sans numéro de lot, le lot est nommé `P-AAAA-MM-JJ` d'après la péremption ; deux lignes (ou deux livraisons) de même péremption = même lot, quantités additionnées ; péremption obligatoire. Un numéro de lot saisi reste accepté (API, lots existants). Les autres actions de lot (entrée manuelle, rangement) gardent le numéro obligatoire.
- Interface : champ « N° de lot » retiré des formulaires de réception (Fournisseurs et Achats) ; date de péremption obligatoire ; bouton « + autre date de péremption ».
- Lots existants inchangés ; séries non concernées ; FEFO, retours et transferts inchangés (ils utilisent l'identifiant du lot).
- Vérifications : vitest 155 fichiers / 1 956 tests, `tsc` propre, e2e achats-depenses et facture-reception OK. Aucun e2e navigateur dédié au formulaire de lots (non testé visuellement) ; Appwrite réel non exercé.

## L2 — Entrée manuelle de lot (fiche article › Suivi)
- Le champ « N° de lot » disparaît du formulaire « Ranger du stock dans un lot » ; la date de péremption devient obligatoire. Le serveur (`lot.assign`, `lot.receive`) nomme le lot `P-AAAA-MM-JJ` ; un numéro fourni reste accepté (API). Même péremption = même lot.
- Il ne reste aucune saisie obligatoire de numéro de lot dans l'interface. La caisse n'en a jamais demandé (sortie FEFO automatique).
- Tests : 1 957 passent. Deux tests instables corrigés/identifiés : une assertion qui cherchait « 8260 » dans des identifiants aléatoires (corrigée) ; `inventory.test.ts` « double appui » (fenêtre de temps, échoue parfois sous charge, passe isolé ; antérieur à ce lot, non modifié).
