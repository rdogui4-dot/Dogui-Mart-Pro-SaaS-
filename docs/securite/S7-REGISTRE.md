# Registre de conformité — cahier des charges DevSecOps v2 (état au 2026-12-29, mis à jour après S8-a à S8-f)

Légende : **Fait** (preuve citée) · **Partiel** (une partie seulement ou non éprouvée en réel) · **Non fait** · **Inconnu** (non mesuré : jamais déclaré conforme). « Preuve » = rapport de lot ou test. Aucune ligne n'est « Fait » sans preuve.

| ID | P | État | Preuve / limite |
|---|---|---|---|
| SEC-C1-01 | M | Fait | S2-a : journal chaîné `security_events`, essai réel Appwrite |
| SEC-C1-02 | M | Fait | S2-b/c : états ok/à surveiller/critique/inconnu/sans objet, source et heure |
| SEC-C1-03 | M | Fait | S2-c : score avec couverture ; aucun score sans mesure |
| SEC-C1-04 | M | Partiel | comptes, sessions 24 h, 2FA : oui ; **sauvegardes du cloud : inconnues** |
| SEC-C1-05 | M | Fait | S2-d : fermer les sessions, désactiver un compte, réinitialiser un mot de passe, avec confirmation |
| SEC-C1-06 | S | Partiel | surveillance et bilan hebdomadaire ; pas de vue « constats ouverts par gravité » |
| SEC-C1-07 | S | Non fait | pas de suivi de constats (responsable, échéance, statut) dans l'application |
| SEC-C1-08 | S | Partiel | rapports datés en Markdown ; pas d'export depuis l'application |
| SEC-C1-09 | C | Fait | aucune action automatique sur les données d'un commerce (règle appliquée) |
| SEC-C2A-01 à 05 | M | Fait | S4-a : 18 tests (secrets, 10 sorties hostiles, 25 injections, budgets 80/100 %) ; non éprouvé de bout en bout avec un vrai fournisseur d'IA |
| SEC-C2A-06 | S | Partiel | notes du journal sans contenu libre ; durée de conservation (D6) non formalisée |
| SEC-C2A-07 | S | Inconnu | offre du fournisseur non vérifiable depuis le dépôt ; double verrou en place |
| SEC-C2B-01, 03, 04, 05, 06 | M/S | Fait | S4-b : inventaire, politique, scanner, empreintes, règle d'accès aux secrets ; inventaire des connecteurs déclaratif |
| SEC-C2B-02 | M | Partiel | règle écrite ; **pousser sur la branche déployée publie** (pas de revue obligatoire, risque accepté) |
| SEC-C2B-07 | C | Partiel | travail sur la branche de travail ; jetons de l'environnement non audités |
| SEC-C3-01 | M | Fait | S3-a : `health.ping` |
| SEC-C3-02 | M | Partiel | dérive du site et de `dmp-hooks` mesurée ; **la version de `dmp-api` n'est pas lisible directement** |
| SEC-C3-03 | M | Partiel | contrôle « journal complet » et chaîne : oui ; fin du journal lue et vérifiée au-delà de 5 000 événements et saturation plafonnée (S8-d) ; détection d'un volume anormalement nul : non |
| SEC-C3-04 | M | Fait | S3-b : moniteur GitHub Actions toutes les 15 min ; **réception réelle des e-mails jamais confirmée** |
| SEC-C3-05 | M | Partiel | procédure écrite (`S3-PROCEDURES.md`) ; exercice non fait |
| SEC-C3-06 | S | Fait | S3-c : privilèges et élévations |
| SEC-C3-07 | S | Non fait | référence de configuration approuvée : différé (S3-d) |
| SEC-C3-08 | S | Partiel | sonde après publication ; pas de tests de fumée d'isolation automatiques ; retour arrière documenté (S7-b) |
| SEC-C4-01 | M | Partiel | rulesets (suppression/force-push interdits), 2FA ; **pas de revue obligatoire** ; CODEOWNERS posé mais non exigé |
| SEC-C4-02 | M | Non fait | pas d'approbation manuelle de l'environnement de production |
| SEC-C4-03 | M | Fait | secret scanning + recherche dans l'arbre et l'historique en CI (déclaré actif par le propriétaire) |
| SEC-C4-04 | M | Fait | CodeQL à chaque modification |
| SEC-C4-05 | M | Fait | `npm audit` bloquant en CI (3 failles corrigées le 2026-12-29) + Dependabot |
| SEC-C4-06 | S | Partiel | SBOM CycloneDX en artefact 90 jours ; non joint à une Release |
| SEC-C4-07 | S | Fait | actions épinglées par empreinte |
| SEC-C4-08 | S | Partiel | scanner de workflows (S4-b) ; pas de scan d'`electron-builder.yml` |
| SEC-C4-09 | S | Fait | `npm test` bloque la publication ; tests d'isolation inclus |
| SEC-C4-10 | C | Non fait | pas de signature de code (D7) ; empreinte SHA-256 publiée |
| SEC-C4-11 | M | Fait | S5-a : 463 actions, 100 %, mutation vérifiée. **Trou comblé en S8-a** : la batterie ne couvrait pas les écritures par `sync.push` ; `sync-isolation.test.ts` rejoue les attaques inter-commerces |
| SEC-C4-12 | M | Partiel | `verify-isolation.mjs` joué en S2 avec comptes jetables ; **pas de préproduction ni d'exécution à chaque version** |
| SEC-C4-13 | S | Fait | S5-a : 12 charges hostiles × 439 actions, aucune erreur 500 |
| SEC-C4-14 | S | Non fait | préproduction impossible (formule gratuite) ; **aucune campagne offensive menée** |
| SEC-C5-01, 02 | M | Fait | S6-b : primitives standard, clés hors dépôt, rien en clair |
| SEC-C5-03 | M | Partiel | R1 choisie ; **écran d'enregistrement des passkeys non fait (S6-d)** |
| SEC-C5-04 | M | Partiel | procédure écrite ; aucun agent n'y accède ; pas de mécanisme à approbation supplémentaire |
| SEC-C5-05 | M | Partiel | procédures écrites ; révocation de sessions testée ; perte de facteur et rotation non exercées |
| SEC-C5-06 | M | Non fait | exercice complet : guide `S6c-EXERCICE.md`, **à faire par le propriétaire** |
| SEC-C5-07 | M | Fait | S6-b : vérification avant toute restauration (refus testés) ; S8-c : signature obligatoire et fraîcheur (45 jours) |
| SEC-C5-08 | M | Non fait | **aucune sauvegarde Appwrite en formule gratuite** ; outil prêt, premier export réel non fait |
| SEC-C5-09, 10 | S | Partiel | procédures écrites (S6-a) ; non exercées |
| SEC-APPW-01 | M | Partiel | clé unique de publication ; réduction des droits et rotation planifiée non faites |
| SEC-APPW-02 | M | Fait | S5-a |
| SEC-APPW-03, 04, 05 | M/S | Fait | tests de couverture des politiques de lecture (`isolation.test.ts`) |
| SEC-WIN-01 | S | Partiel | SHA-512 / SHA-256 publiés ; pas de signature |
| SEC-WIN-02 | S | Non fait | test de retour arrière d'une mise à jour du poste |
| SEC-WIN-03 | S | Partiel | procédure « poste volé » (S6-a) |
| SEC-WIN-04 | C | Non fait | décision D9 non prise |
| SEC-PWA-01 | S | Inconnu | inventaire des données locales non audité dans ces lots |
| SEC-PWA-02 | S | Fait | idempotence sous test (suite complète) |
| SEC-WEB-01 | M | Fait | S1 : CSP par `<meta>` (limites : pas d'en-têtes ni `frame-ancestors` sur GitHub Pages) |
| SEC-WEB-02, 03 | S | Fait | `security.txt` (sous le sous-chemin), pas de CDN non épinglé |
| SEC-PAY-01 | M | Partiel | revue indépendante S7-a : jeton comparé à temps constant, rejeu bloqué, montant et e-mail exacts, claim anti-double activation ; **non éprouvé avec un vrai fournisseur** ; jeton dans l'URL et validité de 30 s après rotation (limites, à décider) |
| SEC-LEG-01, 02, 04 | M/S | Non fait | registre des traitements, procédure de suppression, modèle de notification : **aucun lot ne les a traités** |
| SEC-LEG-03 | S | Partiel | consentement du client pour le CRM |
| SEC-LEG-05 | S | Non fait | `PUBLISHER` vide dans `src/domain/legal.ts` : mentions légales non renseignées |

Total : voir `S7-RAPPORT-FINAL.md` pour la synthèse chiffrée.
