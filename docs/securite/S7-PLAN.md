# Lot S7 — Validation et production : audit et plan

Date : 2026-12-29. **Rien n'est implémenté : plan soumis à validation.** Objet (cahier des charges § feuille de route) : revue indépendante, plan de retour arrière, déploiement progressif, rapport final, approbation humaine.

## 1. État des lots
S0 à S6-b sont faits et publiés. **Non faits ou différés** (tous visibles dans le rapport final) : S3-d (clé Appwrite en lecture seule pour la surveillance), D19 (rétention des déploiements), S5-b (préproduction impossible en formule gratuite ; campagne offensive non réalisée), S6-c (exercice réel : action du propriétaire), S6-d (écran des passkeys), installateur Windows v1.0.3 non publié, signature de code Windows (D7), approbation manuelle de l'environnement de production et exigence de revue CODEOWNERS dans la règle de branche (réglages du dépôt non vérifiés).

## 2. Plan
**S7-a — Revue indépendante.** Je suis l'auteur du code : je ne peux pas me relire de façon indépendante. Je propose : (1) une revue par un **agent distinct sans contexte** sur les points sensibles (isolation par commerce, journal de sécurité, garde IA, sauvegarde chiffrée, workflows) avec rapport de constats ; (2) la liste de ce qu'une **personne humaine tierce** devrait relire (règles Appwrite, cryptographie de `backup-lib`, `publish.yml`) : à votre charge ou celle d'un prestataire. Constats corrigés avec un test chacun ; ceux que je ne corrige pas sont consignés avec leur risque.

**S7-b — Plan de retour arrière, essayé.** `S7-RETOUR-ARRIERE.md` : site (republication d'un commit antérieur, `version.json` pour vérifier), fonctions `dmp-api`/`dmp-hooks` (redéploiement du commit antérieur ; **sans rétention des déploiements Appwrite activée, c'est la seule voie**), données (aucun retour arrière automatique : les migrations de schéma sont additives ; sauvegarde chiffrée avant toute migration), poste Windows (version précédente de l'installateur). **Essai à blanc** : simulation du retour arrière sur le dernier commit avec vérification de la version publiée, avec votre accord avant toute publication réelle.

**S7-c — Déploiement progressif.** Le produit n'a pas de « drapeaux de fonctionnalité ». Proposition réaliste : commerce pilote (LA BOUKA, accès à vie, ou un commerce de démonstration) pendant 7 jours avec surveillance (moniteur, journal de sécurité, bilan hebdomadaire), puis ouverture aux autres ; critères d'arrêt écrits (taux d'erreurs, refus anormaux, rupture de chaîne du journal).

**S7-d — Rapport final et approbation humaine.** `S7-RAPPORT-FINAL.md` : registre de conformité exigence par exigence (fait / partiel / non fait / inconnu, avec preuve et lien), risques résiduels classés, limites, inconnues. **Aucune mise en production « finale » sans votre approbation écrite**, et rien n'est déclaré conforme sans mesure.

## 3. Décisions proposées
| N° | Décision | Proposition |
|---|---|---|
| 1 | Revue indépendante | Agent distinct (S7-a) **et** relecture humaine tierce recommandée pour la cryptographie et les règles Appwrite |
| 2 | Commerce pilote | LA BOUKA (le compte `ledoguifoto`) si son propriétaire est d'accord, sinon un commerce de démonstration |
| 3 | Retour arrière réel | Essai à blanc seulement ; republication réelle sur votre ordre |
| 4 | Sauvegarde avant bascule | Obligatoire : S6-c réussi (au moins une sauvegarde vérifiée) avant l'approbation finale |

## 4. Limites assumées
Une revue par la même famille de modèles n'a pas l'indépendance d'un tiers humain ; un échec à trouver des failles n'est pas une preuve d'absence de failles. Sans préproduction, aucune campagne offensive n'a été menée : cette lacune sera inscrite au rapport final.

**Validation attendue** : « Validé » pour lancer S7-a à S7-d ; indiquez la décision 2.
