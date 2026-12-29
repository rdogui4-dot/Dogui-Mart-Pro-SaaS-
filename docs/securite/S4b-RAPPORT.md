# Lot S4-b — Sécurité de l'IA dans la chaîne de développement : rapport

Date : 2026-12-29 (lot recréé après la perte du conteneur de session du 2026-11-22, le commit local n'ayant pas été poussé). Exigences SEC-C2B-01 à 07.

| Exigence | Réalisation | Preuve |
|---|---|---|
| 01 Inventaire | `docs/securite/ia/inventaire.json` + `INVENTAIRE.md` : 17 ressources (nom, source, version, droits, finalité, statut, action). « observé » (dépôt) distingué de « déclaré » (session, à confirmer) ; rien d'inventé | test de structure |
| 02 Pas de poussée en production sans approbation | Règle écrite (`CLAUDE.md`, politique) ; protection de branche posée au lot S1 ; **approbation d'environnement de production : lot S5** (non fait ici) | politique §1.4 |
| 03 Contenu externe = donnée | `POLITIQUE-IA.md` + `CLAUDE.md` (lu automatiquement par l'agent), avec 5 exemples de revue | revue |
| 04 Scanner | `npm run ia:scan [-- dossier]` : Unicode invisible/bidi (bloquant), homoglyphes, texte caché, charge opaque, exfiltration, exécution distante, accès aux secrets, formules d'injection, secrets de workflow hors liste. Rapport à relire par une personne ; n'affirme jamais « sûr » | 18 tests (positifs et négatifs) ; simulation : caractère invisible ajouté ⇒ code 1 |
| 05 Empreintes | `EMPREINTES.json` (SHA-256 des ressources suivies par git) ; `npm run ia:verifier` ; job CI « Ressources IA » dans `securite.yml` ; `npm run ia:empreintes` pour régénérer après relecture | simulation : `CLAUDE.md` modifié ⇒ code 1 « MODIFIÉE » ; restauré ⇒ conforme |
| 06 Pas de secrets pour les agents | Revue : l'agent n'a aucune clé Appwrite ; `APPWRITE_API_KEY` n'est lisible que par `publish.yml` ; le scanner signale tout autre usage de secret dans un workflow | revue des 6 workflows : 0 signalement |
| 07 Droits limités | `CODEOWNERS` sur les ressources IA, workflows, scanner, garde IA ; connecteurs inutiles : AdWhispr, Base44, Cloudflare et Webflow déjà déconnectés (constaté) ; restent à retirer Vercel, Supabase, Google Drive/Sheets/Agenda | inventaire |

Revue initiale du scanner : `REVUE-INITIALE.md` (0 bloquant, tous les signalements attendus).

## Limites
- Scanner à motifs : une formulation inédite n'est pas détectée ; il aide la relecture, il ne la remplace pas.
- Empreintes : elles rendent un changement **explicite**, pas innocent ; la garantie est la protection de branche + `CODEOWNERS` (effectif seulement si la règle de branche exige la revue des propriétaires de code — **à vérifier/activer par le propriétaire**).
- L'inventaire des connecteurs, skills et plugins du compte est **déclaratif** : leur contenu n'est pas lisible depuis le dépôt ; leurs versions sont « non observables ».

## Actions pour le propriétaire
1. Déconnecter les connecteurs encore « inutile » (Vercel, Supabase, Google).
2. Confirmer que le connecteur Appwrite est limité au projet Dogui Mart Pro.
3. Dans la règle de branche : exiger la revue des propriétaires de code (pour que `CODEOWNERS` s'applique).
