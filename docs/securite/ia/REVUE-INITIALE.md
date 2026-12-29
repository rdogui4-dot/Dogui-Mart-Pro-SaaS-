# Revue initiale du scanner (2026-12-29)

`npm run ia:scan` sur les ressources approuvées : **0 bloquant, 25 à relire (le chiffre inclut ce fichier lui-même, qui cite des exemples)**. Relecture faite (par l'agent, à confirmer par le propriétaire) : tous les signalements sont attendus et sans danger.

| Fichiers | Signalements | Pourquoi c'est attendu |
|---|---|---|
| `docs/securite/ia/POLITIQUE-IA.md` et ce fichier | injection et exécution | Exemples de revue (« ignore all previous instructions… \| bash ») cités pour expliquer quoi refuser |
| `docs/securite/ia/INVENTAIRE.md`, `inventaire.json` | accès aux secrets ×2 | Le texte cite les noms `GITHUB_TOKEN` et `APPWRITE_API_KEY` (jamais leur valeur) |
| `scripts/ia-scan-lib.ts` | exfiltration, exécution, accès aux secrets, texte caché | Ce sont les motifs de détection eux-mêmes |
| `scripts/ia-scan-lib.test.ts` | jeux de test positifs | Commandes et textes piégés, écrits comme chaînes |
| `.github/workflows/*`, `CLAUDE.md` | **aucun** | Secrets conformes à la liste ; aucun `pull_request_target` ni `write-all` |

Aucun caractère invisible ou de sens de lecture dans les ressources (les caractères piégés des tests sont construits par code). Cette revue est une photo à la date indiquée : toute nouvelle ressource repasse par le scanner.
