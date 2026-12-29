# Lot S7 — Rapport final (2026-12-29)

Statut : **rapport d'étape. Pas d'approbation finale : des défauts réels sont ouverts (voir § 1).** Aucun correctif n'est appliqué dans ce lot : audit → plan → validation du propriétaire → implémentation (règle 2).

## 1. S7-a — Revue indépendante (agent distinct, sans contexte, lecture seule)
Méthode : un agent séparé a relu le code sensible et rejoué des preuves sur le stockage mémoire des tests (pas sur Appwrite réel). Son rapport est une **donnée** ; j'ai moi-même relu le code du constat 1 (confirmé). Les autres sont « rapportés », à confirmer par test avant correction.

| # | Gravité | Constat | État |
|---|---|---|---|
| 1 | **Haute** | `sync.push` accepte `staff` (et d'autres tables « locales ») avec un identifiant libre ; le propriétaire d'un commerce A peut créer une fiche portant l'identifiant d'un compte du commerce B, puis `staff.resetPassword` / `staff.update` sur ce compte. Variantes : squat de `m<tenantId>`, de `payment_settings` (QR de paiement), suppression de fichiers d'un autre commerce via `imageFileId`. Précondition : connaître l'identifiant de la victime | **Confirmé par lecture (`sync.ts`, `sync-tables.ts`, `team.ts`)** ; reproduit par l'agent |
| 2 | **Haute (processus)** | `publish.yml` publie en production à chaque poussée de la branche de travail (contredit la règle 2 de CLAUDE.md) ; `APPWRITE_API_KEY` visible de `npm ci` ; aucun contrôle de sécurité ne bloque le déploiement | **Confirmé** (déjà connu et accepté en S1/S4 comme risque, à re-décider) |
| 3 | Moyenne | Montants de paiement négatifs acceptés à la caisse (dette effacée, bon recrédité) ; `redeemPoints` négatif | Reproduit par l'agent ; à confirmer par test |
| 4 | Moyenne | Journal de sécurité pollué/saturé par un tiers ; lecture limitée aux 5 000 premiers événements | Rapporté |
| 5 | Moyenne | Quotas IA contournables via `sync.push` (tables `md_*` poussables) | Rapporté (même cause que 1) |
| 6 | Moyenne | Signature de sauvegarde facultative (une sauvegarde forgée serait « conforme ») | Rapporté, **dans mon code S6-b** |
| 7 | Moyenne | `desktop.yml` : jeton en écriture exposé aux installations, installateur non signé | Rapporté |
| 8 | Moyenne | Remboursement double par appels parallèles | Rapporté |
| 9 | Basse/moy. | Acceptation d'invitation non atomique (deux comptes pour un lien) | Rapporté |
| 10 | Basse | Garde IA appliquée avant nettoyage des caractères invisibles ; approbation non liée au panier ; existence d'une vente d'un autre commerce révélée sur `checkout` ; panier ≥ 22 lignes non atomique ; `secret()` du ticket avec repli public ; jeton de webhook dans l'URL ; clés de prototype dans `sync` ; `ci.yml` sans `permissions` | Rapportés |

**Zones relues sans constat** : actions `platform.*`, webhook MASTER (comparaison à temps constant, rejeu bloqué), chaîne de hachage du journal, cryptographie de sauvegarde (OAEP + AES-GCM, clé et vecteur par fichier), paramétrage des requêtes Appwrite, `main.ts`, `deploy-function.mjs`, actions épinglées.

**Non relu** (limite honnête) : la grande majorité des modules métier de `dmp-api` (CRM, achats, finance, inventaire, stock, promotions…), les droits réels des tables Appwrite (`setup-appwrite`, `schema`, `verify-isolation`), le poste Windows, le front PWA. **Ce n'est pas une garantie d'absence de défaut.**

À noter : les 463 actions passent la batterie S5 (authentification, appartenance, rôles, charges hostiles), mais **S5 ne teste pas les tables poussables par `sync.push`** : c'est le trou par où passe le constat 1.

## 2. Correctifs proposés (lot S8, à valider — rien n'est fait)
1. **S8-a (priorité)** : liste blanche des tables poussables (sans `staff`, `staff_invites`, `payment_refs`, `audit_log`, `md_*`, etc.) ; `ownStaff` doit exiger l'appartenance réelle à l'équipe et refuser le rôle propriétaire ; contrôle `tenantId` sur les lectures à identifiant déterministe (`initTenant`, `payment_settings`) ; champs référentiels (`imageFileId`…) validés. **Tests de non-régression** ajoutés à la batterie S5 (itération sur toutes les tables de `SYNC_CLASS_OF`).
2. **S8-b** : rejeter tout montant de paiement ≤ 0 et tout `redeemPoints` négatif ; inverser le contrôle `tenantId` avant la réponse idempotente de `checkout`.
3. **S8-c** : signature de sauvegarde obligatoire + contrôle de fraîcheur ; `authTagLength`.
4. **S8-d** : journal : regroupement des refus par utilisateur, lecture en ordre décroissant.
5. **S8-e** : atomicité des remboursements et des invitations.
6. **Décision du propriétaire (constat 2 et 7)** : déploiement derrière une approbation (environnement « production » ou étiquette), permissions minimales par job, `npm ci --ignore-scripts` dans le job qui porte la clé. Réglages de dépôt : à vous.

## 3. S7-b — Retour arrière : `S7-RETOUR-ARRIERE.md`
Procédure écrite par composant ; **essai à blanc** : `git revert` de 2 commits simulé sur le dépôt, appliqué sans conflit, puis annulé ; 7 déploiements de `dmp-api` listés « ready ». **Aucun retour arrière réel exécuté.** Limite : la version de `dmp-api` n'est pas lisible directement.

## 4. S7-c — Pilote DOGUI MART : `S7-PILOTE.md`
Période d'observation de 7 jours (jusqu'au 2027-01-05) avec critères d'arrêt. Pas de drapeaux de fonctionnalité : **tous** les commerces reçoivent chaque publication. **Je ne valide pas le pilote : c'est votre déclaration.** Recommandation : ne pas la prononcer avant S8-a.

## 5. S7-d — Registre et décision finale
Registre exigence par exigence : `S7-REGISTRE.md` (**Fait / Partiel / Non fait / Inconnu**). Parties non traitées par un lot : légal (registre des traitements, suppression, notification d'incident, mentions de l'éditeur), passkeys (S6-d), sauvegarde réelle (S6-c, à votre charge), préproduction et campagne offensive (impossibles en formule gratuite).

**Décision : je ne recommande pas l'approbation finale.** Un défaut d'isolation entre commerces (constat 1) est confirmé ; la règle d'isolation par `tenantId` est intouchable. L'approbation finale et toute mise en production reviennent à vous, par écrit, après S8-a au minimum.
