# Plan de retour arrière (S7-b)

Version 1 — 2026-12-29. Principe : **tout retour arrière en production est décidé et ordonné par le propriétaire** (« publie » / « reviens en arrière »). Un agent prépare, ne bascule pas seul. Aucun secret dans ce document.

## 1. Détecter qu'il faut revenir en arrière (critères d'arrêt)
- le moniteur (`surveillance.yml`, toutes les 15 min) signale l'application ou `dmp-api` hors service plus de 2 relevés de suite ;
- la version publiée (`version.json`) ne correspond plus au commit attendu (dérive) ;
- **rupture de chaîne** du journal de sécurité d'un commerce (Centre de sécurité) ;
- refus anormaux massifs (journal : pic de « accès refusé ») ou erreurs 500 répétées ;
- une perte ou une corruption de données constatée par un commerce.

## 2. Par composant
| Composant | Retour arrière | Délai estimé* | Vérification |
|---|---|---|---|
| **Site (GitHub Pages)** | `git revert <commit>` sur la branche déployée puis poussée ; le workflow « Publier » reconstruit et republie. Ne jamais réécrire l'historique | quelques minutes (durée du workflow) | `version.json` = commit du revert ; page d'accueil et connexion OK |
| **Fonctions `dmp-api` / `dmp-hooks`** | **Voie rapide : réactiver un déploiement précédent** dans la console Appwrite (Functions > dmp-api > Deployments > le précédent > Activate) : sans reconstruction. **Voie sûre :** `git revert` + publication (redéploie les deux fonctions ensemble) | voie rapide : environ une minute ; voie sûre : durée du workflow | `health.ping` répond, `/health` de `dmp-hooks` indique la version attendue |
| **Données / schéma** | **Aucun retour arrière automatique.** Les migrations de schéma sont **additives** (nouvelles tables/colonnes, jamais de suppression) : le code précédent ignore les colonnes qu'il ne connaît pas. Avant toute migration non additive ou opération de masse : exporter une sauvegarde (`sauvegarde:exporter`) et la **vérifier** | n/a | `sauvegarde:verifier` conforme |
| **Poste Windows** | réinstaller la version précédente de l'installateur (les empreintes SHA-256 sont publiées) ; les données locales du poste restent intactes ; « Reconnecter au cloud » si nécessaire | dépend du poste | version affichée dans l'application |
| **Secrets compromis** | procédure de rotation, `S6-REPRISE.md` § 2.3 | — | publication de contrôle |

\* estimations non mesurées en conditions réelles : à confirmer lors du premier exercice.

## 3. État constaté le 2026-12-29 (lecture seule, aucune bascule effectuée)
- `dmp-api` conserve **7 déploiements « ready »** dans la console ; **un seul actif** (le plus récent) : les 6 précédents sont activables. Ils ne portent **aucune information de commit** (`providerCommit*` vide, déploiements manuels depuis la CI) : l'association déploiement ↔ commit se fait **par l'heure** (comparer avec la liste des exécutions du workflow « Publier »). La rétention (D19) n'est pas réglée : des déploiements anciens peuvent disparaître sans préavis.
- La version du site et celle de `dmp-hooks` sont lisibles (`version.json`, `/health`) ; celle de `dmp-api` ne l'est pas directement : **limite connue** (vérifier par l'heure du dernier déploiement actif).

## 4. Déroulé d'un retour arrière (ordre « reviens en arrière » reçu)
1. Noter l'heure et le symptôme ; **ne rien supprimer** (preuves, journal).
2. Choisir : voie rapide (fonction seule) ou `git revert` (site + fonctions).
3. Exécuter ; attendre la fin ; **contrôler** (§ 2, colonne « vérification »).
4. Prévenir le propriétaire du résultat ; rouvrir progressivement.
5. Rédiger un court rapport (cause, durée, correctif durable, test ajouté).

## 5. Essai à blanc réalisé
Voir `S7-RAPPORT-FINAL.md` : le déroulé a été **simulé sans bascule** (lecture de la liste des déploiements, repérage du commit précédent, rédaction de la commande de revert, vérification qu'un déploiement précédent est « ready »). **Aucun retour arrière réel n'a été exécuté** : à faire avec votre accord lors d'un exercice planifié.
