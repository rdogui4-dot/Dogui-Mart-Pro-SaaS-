# Déploiement progressif — commerce pilote DOGUI MART (S7-c)

Date de début : 2026-12-29. Pilote : **DOGUI MART** (commerce du propriétaire de la plateforme, accès à vie). Autres commerces présents : KARO SHOP (essai Business expiré le 2026-12-03), LA BOUKA (accès à vie).

## Réalité technique à connaître
Le produit n'a **pas de drapeaux de fonctionnalité** : chaque publication s'applique à **tous** les commerces dès le déploiement. Le « pilote » n'est donc pas une bascule progressive de code, mais une **période d'observation renforcée** sur un commerce dont le propriétaire est la personne qui décide, avant de considérer la version comme validée. Les corrections éventuelles passent ensuite par le retour arrière (`S7-RETOUR-ARRIERE.md`).

## Surveillance pendant 7 jours (jusqu'au 2027-01-05)
| Quoi | Où | Fréquence |
|---|---|---|
| disponibilité du site, de `dmp-api`, de `dmp-hooks`, dérive de version | moniteur GitHub (`surveillance.yml`) | toutes les 15 min |
| Centre de sécurité de DOGUI MART : note, 10 contrôles, chaîne du journal | application (propriétaire) | chaque jour |
| bilan hebdomadaire de sécurité | `bilan-securite.yml` | lundi |
| usage réel : ouvrir/clôturer la caisse, une vente, un achat, un inventaire, une dépense, le tableau de bord, MASTER | propriétaire | au moins une fois chacun |

## Critères d'arrêt (retour arrière à demander)
1. une vente, un stock ou un montant faux constaté ;
2. chaîne du journal de sécurité « rompue » ;
3. refus anormaux : un utilisateur légitime bloqué sur une action qui lui est ouverte ;
4. indisponibilité de `dmp-api` plus de 30 minutes cumulées sur la période ;
5. toute fuite d'un commerce vers un autre (arrêt immédiat, incident majeur).

## Décision de fin de pilote
Au 2027-01-05, le propriétaire déclare « version validée » ou demande un retour arrière. Sans déclaration : **rien n'est considéré comme validé** (jamais de validation par défaut).

## Ce que je mesure et ce que je ne mesure pas
- Mesuré par moi (lecture seule, à la demande) : versions publiées, exécutions des workflows, état des déploiements, journaux de sécurité lisibles.
- **Non mesuré** : l'usage réel de DOGUI MART (c'est vous qui l'exercez) ; l'envoi effectif des e-mails d'alerte GitHub (jamais confirmé).
