# Reprise après incident — décision D8, procédures et restauration de confiance

Version 1 — 2026-12-29 (lot S6-a). Exigences SEC-C5-01 à 10. **Ce document ne contient aucun secret** et ne doit jamais en contenir : ni clé, ni phrase de récupération, ni code de secours, ni mot de passe. Aucun agent IA ne déclenche une de ces procédures ni n'accède à ces éléments (SEC-C5-04) ; elles sont exécutées par une personne autorisée, qui prévient l'autre personne de confiance hors bande (e-mail ou appel).

## 1. Décision D8 : option R1 (deux passkeys)
| Élément | Choix |
|---|---|
| Principe | Le compte administrateur de la plateforme enregistre **deux passkeys** (standard WebAuthn, prises en charge par Appwrite Cloud) : une sur le téléphone du propriétaire, une seconde sur un support **conservé hors site**. Une session ouverte par passkey vaut deux facteurs |
| Pourquoi pas R2 / R3 | R2 (2-sur-3) exige une bibliothèque auditée et trois détenteurs : pas de détenteur tiers aujourd'hui. R3 (12 mots + clé privée) crée un risque de **perte totale** si les deux facteurs sont perdus et un protocole à spécifier |
| Secrets stockés | Aucun : Appwrite ne garde que la clé **publique** de chaque passkey |
| État de la mise en œuvre | **Pas encore en place dans l'application** : le SDK web (`appwrite` 29) sait enregistrer et lister des passkeys, mais l'application n'a aucun écran pour le faire. Un lot **S6-d** (écran « Mes passkeys » du compte propriétaire/administrateur, sans toucher à la connexion par mot de passe) est à valider séparément. D'ici là, la protection du compte repose sur le mot de passe + l'authentification en deux étapes d'Appwrite (TOTP) si vous l'activez |

### Points uniques de défaillance (hors produit)
1. **Compte de la console Appwrite** : conservez ses codes de secours hors ligne et activez ses deux facteurs. Sa perte ne se répare pas dans l'application.
2. **Compte GitHub** (2FA activée) : conservez les codes de récupération hors ligne ; une clé de sécurité en plus est recommandée.
3. **Variable `PLATFORM_ADMINS`** de la fonction : liste des identifiants administrateurs ; modifiable depuis la console Appwrite (donc dépendante du point 1).

## 2. Procédures (chaque ligne est exécutée par une personne, jamais par un agent)
Pour toutes : noter l'heure, ce qui a été constaté et ce qui a été fait ; ne copier **aucun secret** dans le journal ou la conversation.

### 2.1 Perte d'un facteur (une passkey, un téléphone)
1. Se connecter avec l'autre facteur (seconde passkey) ; **ne pas** supprimer l'ancienne tant que le remplacement n'est pas validé.
2. Enregistrer une nouvelle passkey sur un nouvel appareil ; vérifier une ouverture de session avec elle.
3. Supprimer la passkey perdue ; contrôler le journal de sécurité (connexions récentes).
4. **Si les deux facteurs sont perdus** : récupération par le compte de la console Appwrite (réinitialiser l'accès du compte administrateur ou ajouter un nouvel identifiant dans `PLATFORM_ADMINS`) ; l'événement est noté comme incident majeur.

### 2.2 Suspicion de compromission d'un compte ou d'une clé
1. **Geler** : changer le mot de passe du compte ; révoquer ses sessions (console Appwrite > Auth > utilisateur > Sessions).
2. **Révoquer** : pour un commerce, `Centre de sécurité > Fermer les sessions du personnel` (action `security.sessions.revoke`) ; pour un poste Windows, « Reconnecter au cloud » après révocation.
3. **Faire tourner** la clé suspectée (§ 2.3) et noter laquelle.
4. **Préserver les preuves** : exporter le journal de sécurité du commerce (Centre de sécurité) avant toute modification ; ne rien supprimer.
5. Contrôler la chaîne du journal (état « intact » / « rompu ») : une rupture est un signal d'altération.
6. Prévenir les personnes concernées hors bande.

### 2.3 Rotation des clés (à faire tous les 6 mois et à chaque suspicion)
| Clé | Où elle vit | Rotation |
|---|---|---|
| `APPWRITE_API_KEY` (publication) | secret GitHub, lisible par `publish.yml` seulement | créer une nouvelle clé dans Appwrite (mêmes droits), remplacer le secret GitHub, lancer une publication de contrôle, **puis** supprimer l'ancienne clé |
| Clé de lecture seule de la sauvegarde (S6-b) | secret GitHub dédié | même procédure ; droits strictement `rows read` |
| Clé de la fonction `dmp-api` / variables | Appwrite (fonctions) | régénérer dans la console, redéployer |
| Clé privée de déchiffrement des sauvegardes | **chez le propriétaire, hors ligne** | générer une nouvelle paire (`npm run sauvegarde:cles`), remplacer la clé publique dans les secrets GitHub ; **conserver l'ancienne clé privée** tant que d'anciennes sauvegardes existent |
Règle : on **crée la nouvelle clé avant de supprimer l'ancienne** ; une vérification (publication, sauvegarde) suit chaque rotation.

### 2.4 Révocation et remplacement
- **Un employé** : désactiver sa fiche (Équipe) puis fermer ses sessions.
- **Un appareil / poste volé (SEC-C5-10)** : retirer l'appareil côté commerce, fermer les sessions, **changer les mots de passe des comptes présents sur le poste** (les empreintes y sont copiées), reconnecter un poste neuf.
- **Un commerce compromis (SEC-C5-09)** : fermer les sessions du commerce, retirer les droits suspects, reconnecter le poste Windows.
- **Un jeton GitHub ou une clé publiée par erreur** : la considérer compromise ; rotation immédiate (§ 2.3) ; l'historique est réputé lu.

## 3. Restauration de confiance (séquence)
1. **Geler** les écritures si nécessaire (révoquer les sessions concernées) et **isoler** le composant suspect.
2. **Préserver les preuves** (journal exporté, versions du dépôt) avant toute correction.
3. **Faire tourner** les secrets (§ 2.3).
4. **Comparer à la référence** : empreintes des ressources (`npm run ia:verifier`), version publiée (`version.json`), chaîne du journal.
5. **Choisir une sauvegarde vérifiée** : **jamais la plus récente par défaut** (SEC-C5-07). Critères : `npm run sauvegarde:verifier` conforme (empreintes, manifeste, chaîne du journal intacte), date antérieure à l'incident supposé, contenu cohérent.
6. **Restaurer d'abord en environnement isolé** (mémoire ; une base temporaire seulement avec l'accord du propriétaire), tester, puis seulement après approbation du propriétaire rétablir en production, **rouvrir progressivement** (un commerce pilote d'abord) et rédiger un rapport.

## 4. Exercices (SEC-C5-05/06/08)
Trimestriel au minimum : (1) vérifier une sauvegarde réelle (`sauvegarde:verifier`) ; (2) simuler la perte d'une passkey (quand S6-d existe) ; (3) rotation d'une clé de test ; (4) révocation de sessions d'un commerce de démonstration. Chaque exercice laisse un rapport daté dans `docs/securite/`.
