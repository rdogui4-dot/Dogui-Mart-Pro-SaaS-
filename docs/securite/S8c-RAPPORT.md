# Lot S8-c — Sauvegarde : signature obligatoire et fraîcheur (rapport)

Date : 2026-12-29. Corrige le constat 6 (moyenne) de la revue S7, dans le code S6-b. **Statut : commité, NON publié** (attend l'ordre « publie »). Ce lot ne touche que des scripts exécutés sur le poste du propriétaire, pas le code déployé ; le push de la branche redéploie néanmoins le site.

## Corrections
| Défaut | Correctif | Fichier |
|---|---|---|
| Une sauvegarde sans signature était déclarée « conforme » : un tiers qui écrit dans le stockage pouvait y déposer une sauvegarde forgée, chiffrée avec la clé publique | Export : clé de signature **obligatoire** (`buildBackup` lève une erreur sinon). Vérification : clé publique de signature **obligatoire**, signature absente ou invalide = échec | `backup-lib.ts`, `sauvegarde.ts` |
| Rejeu d'une ancienne sauvegarde signée à la place d'une récente | Contrôle de fraîcheur : refusée au-delà de 45 jours ou datée du futur ; réglable (`BACKUP_MAX_AGE_DAYS`, ou `illimite` pour restaurer volontairement une date ancienne) | `backup-lib.ts`, `sauvegarde.ts` |
| Étiquette GCM tronquée acceptée | `authTagLength: 16` et refus d'une étiquette ≠ 16 octets ou d'un vecteur ≠ 12 octets | `backup-lib.ts` |
| `exporter` n'interdisait pas un dossier de sortie dans le dépôt | Refusé comme pour `cles` | `sauvegarde.ts` |

## Preuves
- `backup-lib.test.ts` : 26 tests (dont 5 nouveaux : refus sans clé publique de signature, construction sans signature impossible, sauvegarde forgée par un tiers refusée, fraîcheur dont la levée explicite, étiquette tronquée). Mutation : en retirant l'obligation de signature et la fraîcheur, 2 tests échouent.
- Suite complète : 151 fichiers, 1 913 tests verts ; `tsc` propre ; `ia:verifier` conforme.
- Guide `S6c-EXERCICE.md` : il fournissait déjà les deux clés de signature ; une ligne explique les nouvelles règles.

## Limites
- Limite structurelle : celui qui détient la clé **privée de signature** peut toujours signer une fausse sauvegarde. Elle doit rester hors ligne, séparée de la clé de chiffrement et de la phrase secrète.
- La fraîcheur compare la date inscrite dans le manifeste signé : elle protège contre le rejeu d'un vieux fichier, pas contre un signataire malveillant.
- Aucune sauvegarde réelle n'a encore été produite (S6-c reste à faire par le propriétaire).
