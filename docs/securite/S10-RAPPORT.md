# Lot S10 — Déploiement sous approbation et droits minimaux de l'application Windows (rapport)

Date : 2026-12-29. Traite les constats 2 et 7 de la revue S7, selon la décision du propriétaire (« 2 : A avec durcissement, 7 : A »). S9 est publié (poussé). **Statut S10 : commité, NON publié.**

## Constat 2 — `publish.yml`
| Avant | Après |
|---|---|
| Un push déployait site et serveur ; la clé Appwrite était dans l'environnement du job entier, y compris pendant `npm ci` avec scripts d'installation | Nouveau job `controles` (`npm audit` production, empreintes IA, installation sans scripts). `deploy-function` en dépend |
| | `deploy-function` s'exécute dans l'environnement **`production`** (approbation du propriétaire, à configurer — voir ci-dessous) |
| | `npm ci --ignore-scripts` ; construction **sans** la clé ; la clé n'existe que dans l'étape de déploiement |
Le site (GitHub Pages) reste automatique : il ne touche ni à la base ni au serveur.

**Vérifié en local** : installation `--ignore-scripts` dans un clone propre, puis `functions:build` et `deploy-function --dry-run` (dmp-api et dmp-hooks) : archives correctes.

### ACTION DU PROPRIÉTAIRE (sans elle, la protection n'est pas effective)
GitHub crée l'environnement `production` automatiquement au premier passage, **sans règle de protection** : le déploiement du serveur se ferait alors sans approbation. Dans Settings → Environments → `production` : cocher « Required reviewers » et vous ajouter ; envisager « Prevent self-review » désactivé (vous êtes seul) et de limiter les branches de déploiement. Je ne peux ni créer ni modifier ces réglages. Je n'ai pas mesuré cet état : **inconnu** tant que vous ne l'avez pas fait.

## Constat 7 — `desktop.yml`
| Avant | Après |
|---|---|
| `contents: write` pour tout le workflow, y compris `npm ci` et les tests | `contents: read` par défaut |
| Publication dans le job de compilation (reconstruction avec `electron-builder --publish always`) | Nouveau job **`publier`** : seul droit d'écriture, aucune installation de dépendance ; il télécharge l'artefact **construit et testé** par le job `windows` (`gh run download`) et le dépose dans la Release (`gh release upload --clobber`) |
| | Le contrôle étiquette/version est conservé ; une version existante est refusée en lancement manuel |
| `finaliser` seul après `windows` | `finaliser` après `publier` ; droit d'écriture limité à ce job |
Le fichier publié est désormais **celui qui a passé les tests d'installation**, et non une seconde compilation.

### Limites et risque de ce changement
- **Non éprouvé sur un vrai exécuteur Windows ni sur une vraie publication** : la chaîne `gh run download` → `gh release upload` ne sera exercée qu'à la prochaine version (v1.0.3). En cas d'échec, la Release reste incomplète ; retour arrière = restaurer l'ancien `desktop.yml` (commit précédent). Aucune Release existante n'est touchée par ce lot.
- L'installateur **n'est toujours pas signé** (D7) : l'auto-mise à jour reste fondée sur la confiance dans le dépôt GitHub. Décision du propriétaire : auto-mise à jour **maintenue** ; signature à faire quand le certificat est acquis.
- Un nom de fichier ou un chemin d'artefact modifié casserait la publication : le test `ls dl/*Setup*.exe` et `latest.yml` fait échouer l'étape avant tout envoi.

## Preuves
- Syntaxe YAML valide ; toutes les actions restent fixées par empreinte ; `ia:scan` des workflows : 0 bloquant, 0 à relire ; empreintes régénérées après relecture de ces changements.
- Suite complète : 153 fichiers, 1 932 tests verts ; `tsc` propre.
- Ces workflows ne peuvent être exécutés qu'après un push : **la première exécution réelle sera celle de la publication de ce lot** (le job `deploy-function` attendra alors votre approbation si l'environnement est configuré).
