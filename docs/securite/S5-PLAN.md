# Lot S5 — Autorisations exhaustives et préproduction : audit et plan

Date : 2026-12-29. Exigences SEC-C4-11, 12, 13, 14 (+ rappel SEC-C4-01/02). **Rien n'est implémenté : plan soumis à validation.**

## 1. Audit (constats mesurés)
| Point | Constat |
|---|---|
| Actions exposées par `dmp-api` | **463** (21 `platform.*`, 3 publiques : `invite.peek`, `invite.accept`, `health.ping` ; 45 « niveau commerce » sans boutique ; 183 de consultation ; 28 exemptées du verrou d'abonnement) |
| Contrôles centralisés (`main.ts`) | identité (401), appartenance au commerce (403), boutique du commerce (404), affectation de l'employé à la boutique (403), consultant limité aux actions de lecture (403), administrateur plateforme pour `platform.*`, verrou d'abonnement. Le contrôle par module (`needModule`, 104 appels) est fait **dans chaque handler** |
| Couverture actuelle | tests d'isolation (`isolation.test.ts`, `access.test.ts`) et tests par domaine : **aucune mesure** « actions testées / 463 » |
| Préproduction Appwrite (D2) | **n'existe pas** : le compte n'a que « Dogui Mart Pro » et « Meet Evidence » (à ne pas toucher). Donc **aucune campagne offensive** possible (règle SEC-C4-14) |
| `verify-isolation.mjs` | existe, crée table et comptes temporaires puis nettoie ; jamais lancé automatiquement ; n'exige que clé + projet |
| Approbation de l'environnement de production (SEC-C4-02) | `publish.yml` déclare déjà `environment:` ; l'exigence d'approbation manuelle est un réglage du dépôt, **non vérifié** |

## 2. Plan
**S5-a — Batterie d'autorisation sur 100 % des actions (SEC-C4-11)** — réalisable maintenant, sans préproduction.
1. Test qui **parcourt `Object.keys(ACTIONS)`** (donc toute nouvelle action est testée automatiquement ; un test échoue si une action n'est pas classée) avec 5 scénarios par action : sans identité (401), non-membre (403), autre commerce (403), boutique non affectée (403), compte sans aucun module (403).
2. Classement explicite et justifié des exceptions (publiques, `platform.*` : test dédié « non-administrateur → 403 », actions de commerce sans module par conception) ; toute exception est listée dans le rapport.
3. Les refus doivent aussi être **journalisés** dans le bon journal (commerce ou plateforme) : vérifié par échantillon.
4. **Mesure de couverture** : le test produit « actions testées / total » et échoue en dessous de 100 %. Les failles trouvées (handler sans `needModule`) sont corrigées avec leur test (SEC-C4-09).
5. Fuzz léger (SEC-C4-13) : charges aberrantes (nombres négatifs/NaN/énormes, chaînes de 1 Mo, Unicode invisible, JSON profond) sur toutes les actions : la réponse doit être un refus propre (4xx), jamais 500 ni blocage.

**S5-b — Préproduction et isolation réelle (SEC-C4-12/14)** — dépend de votre décision D2.
1. Vous créez un projet Appwrite « Dogui Mart Pro — préproduction » (je ne le fais pas sans votre ordre ; je ne touche jamais « Meet Evidence »).
2. Clé de préproduction saisie par vous dans les secrets GitHub (`APPWRITE_API_KEY_PREPROD`, jamais dans la conversation) ; schéma appliqué par `setup-appwrite.mjs`.
3. Workflow manuel `isolation-preprod.yml` (déclenché à la main ou à chaque version) qui lance `verify-isolation.mjs` **uniquement** sur la préproduction et archive le journal daté.
4. Campagne offensive n°1 bornée (auth, autorisations inter-commerces, injection, élévation de privilèges ; charge faible), **seulement après votre approbation écrite** et avec les champs de résultat imposés par le cahier des charges ; rapport complet.

**S5-c — Approbation de production (SEC-C4-02)** : je vérifie par l'API ce qui est lisible ; l'activation des « relecteurs obligatoires » de l'environnement est un réglage que **vous** faites.

## 3. Décisions proposées (vous avez délégué ; je recommande)
| N° | Décision | Proposition |
|---|---|---|
| 1 | Ordre | S5-a maintenant (autonome) ; S5-b dès que la préproduction existe |
| 2 | Exceptions « sans module » | Seules celles justifiées par écrit dans le test ; tout le reste refusé par défaut |
| 3 | Fuzz | Léger, en mémoire (CI), pas de charge réelle |
| 4 | Préproduction (D2) | **À vous** : création du projet + clé dans les secrets GitHub |
| 5 | Production | Aucune campagne ni test destructif en production ; `verify-isolation` jamais sur la production sans votre accord |

## 4. Limites assumées
- Les tests en mémoire prouvent la **logique** des contrôles ; seul `verify-isolation` en conditions réelles prouve les étiquettes/permissions Appwrite.
- « Refusé » ne dit pas « refusé pour la bonne raison » : le scénario « rôle insuffisant » est mesuré par l'absence de module, pas par un rôle métier fin (certaines actions exigent un droit plus précis dans leur handler).
- Pas de campagne offensive sans préproduction.

**Validation attendue** : dites « Validé » pour lancer S5-a ; indiquez si vous créez la préproduction (S5-b).
