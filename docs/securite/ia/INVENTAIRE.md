# Inventaire des ressources IA du projet

Date : 2026-12-29 — exigence SEC-C2B-01. Source de vérité : `inventaire.json` (ce tableau en est tiré).

Rien n'est inventé : « observé » = vu dans le dépôt ; « déclaré » = indiqué par la session de travail, à confirmer par le propriétaire (non lisible depuis le dépôt) ; versions non observables = « non observable ».

| Ressource | Type | Source | Version | Droits | Finalité | Statut | Action |
|---|---|---|---|---|---|---|---|
| Appwrite (serveur MCP) | connecteur | déclaré (session) | non observable | lecture et écriture sur le compte Appwrite connecté (étendue exacte à confirmer ; projets Dogui Mart Pro et, si le compte y a accès, Meet Evidence à NE PAS toucher) | Vérifier et nettoyer les essais réels sur le projet Dogui Mart Pro | **requis** | Confirmer que le jeton de ce connecteur est limité au projet Dogui Mart Pro |
| GitHub (API via gh) | connecteur | déclaré (session) | non observable | dépôt rdogui4-dot/dogui-mart-pro-saas- uniquement (périmètre fixé par la session) | Suivi des exécutions CI, lecture des journaux | **requis** | aucune |
| claude-code-remote (outils de session) | connecteur | déclaré (session) | non observable | gestion de la session et de son environnement (réseau, variables) | Infrastructure de la session de travail | **requis (infrastructure)** | aucune ; tout changement d'environnement exige l'approbation du propriétaire |
| Vercel | connecteur | déclaré (session) | non observable | déploiements, domaines, variables, pare-feu | aucune dans ce projet | **inutile** | Déconnecter (claude.ai > Paramètres > Connecteurs) |
| Supabase | connecteur | déclaré (session) | non observable | bases, migrations SQL, fonctions | aucune dans ce projet (Appwrite est l'unique backend) | **inutile** | Déconnecter |
| Base44 | connecteur | déclaré (session) | non observable | création et écriture d'applications et de données | aucune | **déconnecté (constaté le 2026-12-29)** | aucune |
| Cloudflare Developer Platform | connecteur | déclaré (session) | non observable (marqué obsolète par son éditeur) | D1, KV, R2, Workers | aucune | **déconnecté (constaté le 2026-12-29)** | aucune |
| AdWhispr Ads | connecteur | déclaré (session) | non observable | lancer, mettre en pause et budgéter des campagnes publicitaires (dépenses réelles) | aucune | **déconnecté (constaté le 2026-12-29)** | aucune |
| Google Drive / Sheets / Agenda | connecteur | déclaré (session) | non observable | lecture/écriture/partage de fichiers et d'événements du compte Google | aucune | **inutile** | Déconnecter |
| Webflow | connecteur | déclaré (session) | non observable | édition de sites | aucune | **déconnecté (constaté le 2026-12-29)** | aucune |
| Claude Docs / Artifacts | outil de session | déclaré (session) | non observable | création de documents et de pages privées | rapports éventuels | **facultatif** | aucune |
| Plugins et skills (skipper, cartographer, ultrapowers-dev, mcp-connector, rls-schema-explorer, supabase, design, marketing, postiz, cowork-plugin-management, anthropic-skills) | skills / plugins | déclaré (session) | non observable | instructions chargées à la demande ; certains agents peuvent écrire des fichiers et lancer des commandes | aucune trace d'usage dans le dépôt (aucun fichier .claude ni SKILL.md versionné) | **à confirmer** | Passer chaque plugin au scanner avant tout usage ; retirer ceux qui sont inutiles |
| CLAUDE.md | fichier d'instructions du dépôt | observé (dépôt) | 1 (2026-12-29) | lu automatiquement par les agents | Règles pour les agents | **approuvé** | empreinte contrôlée en CI |
| .claude/ | répertoire d'instructions | observé (dépôt) | vide, non suivi | — | — | **absent** | Toute création sera empreintée |
| .skipper/index/graph.sqlite | cache de plugin | observé (dépôt) | non observable | données locales non suivies | index de code d'un plugin | **non suivi** | aucune |
| Workflows GitHub Actions (publish, ci, securite, surveillance, bilan-securite, desktop) | code exécuté par la chaîne | observé (dépôt) | voir EMPREINTES.json | contents:read par défaut ; GITHUB_TOKEN ; APPWRITE_API_KEY seulement pour publish.yml | CI, publication, surveillance | **approuvé** | empreintes + scanner (secrets hors liste) |
| Assistant MASTER (Gemini) | IA du produit | observé (dépôt) | invite w1 ; modèle défini par variable d'environnement | texte seulement : aucun outil, aucune écriture | rédaction à partir de résultats calculés | **désactivé par défaut (double verrou)** | voir S4-a |

## À faire par le propriétaire
1. **Déconnecter** les connecteurs encore « inutile » (Vercel, Supabase, Google Drive/Sheets/Agenda) : claude.ai > Paramètres > Connecteurs. AdWhispr Ads, Base44, Cloudflare et Webflow sont déjà déconnectés.
2. **Confirmer** que le connecteur Appwrite est limité au projet Dogui Mart Pro.
3. Après toute connexion ou mise à jour d'une ressource : `npm run ia:scan -- <dossier>`, relecture, mise à jour de l'inventaire et des empreintes.
