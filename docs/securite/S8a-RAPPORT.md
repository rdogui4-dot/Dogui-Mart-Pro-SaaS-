# Lot S8-a — Isolation entre commerces via `sync.push` (rapport)

Date : 2026-12-29. Corrige le constat 1 (haute gravité) de la revue indépendante S7 et ses variantes. **Statut : code et tests prêts, NON publié** (publier = pousser la branche ; attend l'ordre « publie »).

## Corrections
| Défaut | Correctif | Fichier |
|---|---|---|
| Fiche `staff` créée avec l'identifiant d'un compte d'un autre commerce, puis `staff.resetPassword` / `staff.update` | À la poussée : le compte doit être membre de l'équipe **de ce commerce** et ne jamais être propriétaire. `ownStaff` refuse aussi un propriétaire | `sync.ts`, `team.ts` |
| Squat de la boutique `m<tenantId>` : le commerce victime n'avait plus de boutique | `initTenant` ignore une ligne qui n'appartient pas au commerce et crée sa boutique sous un autre identifiant | `team.ts` |
| Squat de `payment_settings` (QR de paiement redirigés) | Poussée refusée si l'identifiant n'est pas une boutique du commerce ; lecture, enregistrement et création de lien ignorent toute ligne d'un autre `tenantId` | `sync.ts`, `handlers.ts` |
| Suppression d'un fichier d'un autre commerce via `imageFileId` poussé | Référence à un fichier étranger refusée à la poussée ; `article.delete`/`article.image` ne suppriment qu'un fichier du commerce | `sync.ts`, `articles.ts` |
| Quotas IA contournés en supprimant les lignes `md_usage` | `md_usage`, `md_msgs`, `audit_log`, `payment_refs` en **ajout seul** (jamais modifiés ni supprimés par un poste) ; `md_events` (webhook) jamais poussé | `sync.ts` |

## Preuves
- `functions/dmp-api/src/sync-isolation.test.ts` : 12 tests qui rejouent chaque attaque (mutation vérifiée : sans la garde `staff`, 2 tests échouent).
- Suite complète : 150 fichiers, 1 902 tests verts ; `tsc --noEmit` propre ; `ia:verifier` lancé.
- Le test de synchronisation du poste (`dmp-local/sync.test.ts`) a rejeté une première version qui bloquait `payment_refs` : corrigé en « ajout seul » au lieu d'un refus, pour ne pas casser le miroir du poste.

## Limites (honnêtes)
- Essais sur le stockage mémoire des tests, **pas sur Appwrite réel** (même limite que S5).
- Un poste qui synchronise un employé **sans compte dans l'équipe cloud** verra cette fiche refusée (elle ne sert de toute façon à aucune connexion cloud). À surveiller au premier usage réel d'un poste.
- Reste possible : un tiers qui connaît un identifiant `payment_refs` à venir peut le réserver avant sa victime (impact : refus d'une vente identique, pas de fuite). Non corrigé dans ce lot.
- Les autres tables à identifiant déterministe n'ont pas été auditées une à une ; la revue S7 n'a pas couvert les modules métier.
- Constats 2 à 10 de S7 : **non traités** (lots S8-b à S8-e).
