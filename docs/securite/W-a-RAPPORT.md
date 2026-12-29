# Lot W-a — CSP temps réel, titres de page, hiérarchie de titres (rapport)

Date : 2026-12-29. Traite W1, W2 et W4 de `docs/AUDIT-WEBAPP-2026-12.md`. Le rapport d'audit est publié. **Statut W-a : commité, NON publié.**

| Constat | Correctif | Fichiers |
|---|---|---|
| W1 temps réel bloqué | `connect-src` autorise `wss://*.appwrite.io` et `wss://cloud.appwrite.io` (hôtes précis, aucun joker général) | `vite.config.ts` |
| W2 titre unique | `document.title` par page (« Caisse — Dogui Mart Pro ») ; l'accueil garde « Dogui Mart Pro » | `src/lib/nav.ts` (`pageTitle`), `Layout.tsx` |
| W4 deux `h1` | Les titres internes des fenêtres MASTER (Licence, Recommandations, Profil, Merci) passent en `h2` ; la fenêtre a déjà son titre | `master.tsx`, `master-reco.tsx`, `master-profile.tsx` |

## Preuves
- Tests : `src/csp.test.ts` (2) et `nav.test.ts` (+1). **Mutation** : sans le correctif de `vite.config.ts`, le test CSP échoue.
- Parcours des 27 pages, avant/après : l'erreur de CSP du WebSocket a **disparu** ; 1 seul `h1` partout ; 26 titres distincts.
- Suite complète : 154 fichiers, 1 935 tests verts ; `tsc` propre. Scénarios navigateur rejoués : shell, master, master-modal, public, kit29, recette (0 erreur) ; kit27 ignoré (Electron non installé ici).

## Limites
- Dans le test navigateur, le serveur Appwrite est simulé : la connexion WebSocket y reçoit un refus (400) qui n'a rien à voir avec la CSP. **Le temps réel n'a pas été éprouvé sur le vrai Appwrite** : à constater après publication sur la page Rapports & Analyses (le bandeau d'erreur CSP ne doit plus apparaître dans la console).
- Les titres des pages hors navigation principale (ex. pages publiques) gardent « Dogui Mart Pro ».
