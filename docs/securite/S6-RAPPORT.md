# Lot S6 (a + b) — Reprise : rapport

Date : 2026-12-29. Exigences SEC-C5-01 à 10, décision D8.

## S6-a — Décision et procédures (`S6-REPRISE.md`)
- **D8 : option R1** (deux passkeys, aucun secret stocké). Mise en œuvre dans l'application **non faite** : l'application n'a pas d'écran de passkeys (le SDK le permet). Lot **S6-d** proposé, à valider séparément. D'ici là : mot de passe + double authentification TOTP d'Appwrite.
- Procédures écrites : perte d'un facteur, suspicion de compromission, rotation (tableau par clé, « créer la nouvelle avant de supprimer l'ancienne »), révocation (employé, poste volé, commerce compromis), restauration de confiance en 6 étapes, exercices trimestriels.
- Points uniques de défaillance **hors produit** nommés : console Appwrite, compte GitHub, `PLATFORM_ADMINS`.

## S6-b — Sauvegarde chiffrée et vérification de restauration
| Exigence | Réalisation | Preuve |
|---|---|---|
| SEC-C5-01/02 aucun secret en clair, primitives standard | RSA-OAEP-SHA256 (4096 bits par défaut) enveloppant une clé AES-256-GCM aléatoire par fichier ; manifeste signé Ed25519 ; clés privées protégées par phrase secrète (≥ 12 caractères) ; génération refusée dans le dépôt ; `.gitignore` : `sauvegardes/`, `*.pem` | 22 tests |
| SEC-C5-07 jamais « la plus récente » sans vérification | `sauvegarde:verifier` : manifeste, signature, empreinte de chaque fichier, déchiffrement authentifié, nombre de lignes, doublons, restauration à blanc **en mémoire**, chaîne du journal de sécurité de chaque commerce | refus testés : fichier modifié, fichier manquant, manifeste modifié, signature absente/autre, mauvaise clé, lignes falsifiées, chemin hostile, journal falsifié avant sauvegarde |
| SEC-C5-08 test de restauration du cloud | outil prêt ; **exécution réelle à faire avec vous** (S6-c) car elle exige votre clé de lecture seule | |

Commandes (exécutées par le propriétaire sur son poste) : `npm run sauvegarde:cles -- <dossier hors dépôt>`, `npm run sauvegarde:exporter -- <dossier>`, `npm run sauvegarde:verifier -- <dossier>`.

## Limites assumées
- **L'export lui-même (`sauvegarde:exporter`) n'a pas été exécuté contre Appwrite** : il demande une clé en lecture seule que je ne manipule pas. Les 22 tests couvrent le chiffrement, la vérification et la restauration à blanc à partir de données réelles du serveur en mémoire ; la lecture paginée d'Appwrite est vérifiée seulement par typage. Premier essai réel = S6-c.
- **Comptes d'authentification** : l'export enregistre identifiants, e-mails, rôles et équipes, **jamais** les mots de passe. Après une restauration complète, les accès se recréent par réinitialisation de mot de passe.
- **Pas de planification automatique** : les artefacts d'un dépôt public GitHub sont lisibles par tout compte connecté ; même chiffrés, je ne les y dépose pas. Alternatives (dépôt privé, ou passage à Appwrite Pro avec ses sauvegardes quotidiennes de 7 jours) à décider par le propriétaire.
- **Sans la clé privée et la phrase secrète, une sauvegarde est définitivement illisible** : les conserver hors ligne, séparément, et en garder une copie à un second endroit.
- La signature du manifeste n'est vérifiée que si on fournit la clé publique de signature ; sinon l'outil le signale (« authenticité non vérifiée »).
- Une restauration réelle en production reste une opération manuelle décidée par le propriétaire ; l'outil ne restaure que **en mémoire**.
