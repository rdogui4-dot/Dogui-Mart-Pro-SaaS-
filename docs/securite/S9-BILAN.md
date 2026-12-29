# Lot S9 — Bilan après la revue S7 et les correctifs S8 (2026-12-29)

Aucune approbation finale n'est prononcée ici : elle appartient au propriétaire, par écrit. Ce document dit ce qui est fait, mesuré, et ce qui ne l'est pas.

## 1. État de la production (mesuré)
- Site : `version.json` = **41c709a** (S8-f), construit le 2026-12-29 à 14:14 UTC. `deploy-site` et `deploy-function` : succès. `npm audit`, secrets, `ia:scan`/empreintes, build, tests : succès. **CodeQL : en cours au moment de la mesure** (résultat non vérifié).
- `dmp-api` et `dmp-hooks` sont redéployés par la même exécution ; la version de `dmp-api` n'est pas lisible directement (limite connue) : déduite de l'heure et du succès du déploiement.

## 2. Revue S7 : résultat des constats
| # | Constat | État | Lot (commit) |
|---|---|---|---|
| 1 | `sync.push` : prise de contrôle de comptes, squat de boutique et de réglages de paiement, suppression de fichiers d'un autre commerce | **Corrigé** | S8-a (1dfbfbc) |
| 2 | Un push publie en production ; clé exposée à `npm ci` ; aucun contrôle ne bloque le déploiement | **Ouvert — décision du propriétaire** | — |
| 3 | Montants de paiement et points négatifs | **Corrigé** | S8-b (9f4cfb4) |
| 4 | Journal de sécurité saturable, fin invisible au-delà de 5 000 événements | **Corrigé** (plafond en mémoire par instance : limite) | S8-d (93fcadd) |
| 5 | Quotas IA contournables via `sync.push` | **Corrigé** sauf pré-réservation possible d'un identifiant de réservation (impact : refus d'une vente identique) | S8-a |
| 6 | Signature de sauvegarde facultative | **Corrigé** | S8-c (529c43d) |
| 7 | `desktop.yml` : jeton en écriture exposé aux installations ; installateur non signé | **Ouvert — décision du propriétaire** (D7 signature) | — |
| 8 | Remboursement double (course) | **Corrigé** | S8-e (052156a) |
| 9 | Acceptation d'invitation non atomique | **Corrigé** (le quota d'employés reste non atomique) | S8-e |
| 10 | Points bas | **Corrigés** : garde IA, approbation liée au panier, fuite de vente, clés de prototype, `ci.yml`. **Ouverts** : `secret()` du ticket (action propriétaire), jeton de webhook dans l'URL, panier ≥ 22 lignes non atomique | S8-b, S8-f (41c709a) |

## 3. Mesures
- Tests : **153 fichiers, 1 932 tests verts** ; `tsc` propre ; 18 ressources IA conformes ; 463 actions testées par la batterie d'autorisation.
- Chaque lot S8 a un test de non-régression dont la **mutation a été vérifiée** (le test échoue sans le correctif).
- Registre de conformité (`S7-REGISTRE.md`, 60 lignes, certaines regroupant plusieurs exigences) : **24 Fait, 23 Partiel, 11 Non fait, 2 Inconnu**.

## 4. Ce qui n'est PAS démontré
- **Aucun correctif S8 n'a été éprouvé sur Appwrite réel** : tous les essais utilisent le stockage mémoire des tests (comportement transactionnel d'Appwrite, plafonds, contraintes de colonnes non rejoués).
- La revue indépendante n'a pas relu la majorité des modules métier (CRM, achats, finance, inventaire, stock, promotions…), les droits réels des tables Appwrite, le poste Windows et le front PWA. **Une seconde revue indépendante sur ces zones est recommandée**, avec la cryptographie de sauvegarde et les règles Appwrite confiées à un tiers humain.
- Aucune campagne offensive ni préproduction (formule gratuite).
- Aucune sauvegarde réelle du cloud n'a été produite ni vérifiée (S6-c à votre charge) ; **sans formule payante d'Appwrite, il n'existe aucune sauvegarde automatique**.
- Le pilote DOGUI MART (7 jours, jusqu'au 2027-01-05) n'est pas terminé ; l'usage réel est mesuré par vous seul.
- Le plafond du journal est par instance de la fonction ; la lecture de la fin couvre 200 événements.

## 5. Actions qui ne dépendent que de vous
1. **S6-c** : exercice de sauvegarde (guide `S6c-EXERCICE.md`), à faire avant toute déclaration de conformité.
2. **`DMP_RECEIPT_KEY`** : à définir dans la console Appwrite (valeur aléatoire longue, jamais dans une conversation) ; puis on pourra interdire le repli public.
3. **Constat 2** : choisir le mode de déploiement (étiquette ou lancement manuel derrière un environnement « production » à approbation ; permissions minimales ; `npm ci --ignore-scripts` dans le job qui porte la clé). Réglages de dépôt : à vous.
4. **Constat 7 / D7** : signature de code de l'installateur et permissions de `desktop.yml`.
5. Exiger la revue des propriétaires de code dans la règle de branche (CODEOWNERS déjà posé) : non vérifié par moi.
6. Si vous le souhaitez, autoriser par écrit l'exécution de `verify-isolation.mjs` sur le projet de production avec comptes et table jetables (S5-b), pour confirmer l'isolation sur Appwrite réel.

## 6. Recommandation
Les défauts d'isolation entre commerces identifiés par la revue sont corrigés et testés, mais **pas encore confirmés sur Appwrite réel et pas encore relus par un tiers**. Je recommande : (1) l'essai d'isolation réel (point 6), (2) S6-c, (3) la fin du pilote le 2027-01-05, (4) une seconde revue sur les zones non relues, **avant** de déclarer la version « validée ». Cette déclaration reste la vôtre, par écrit ; sans elle, rien n'est considéré comme validé.
