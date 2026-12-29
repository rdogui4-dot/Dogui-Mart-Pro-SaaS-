# S6-c — Exercice réel de sauvegarde et de vérification (à faire par le propriétaire)

Durée : environ 20 minutes. **Vous faites chaque étape vous-même sur votre ordinateur ; ne collez jamais une clé, une phrase secrète ou un fichier `.pem` dans la conversation.** À la fin, vous me donnez seulement le texte affiché par l'étape 6 (il ne contient aucun secret) pour que j'écrive le rapport daté.

Exemples en PowerShell (Windows). Prérequis : Node.js 22 et le dépôt à jour (`git pull`, puis `npm ci`).

## 1. Dossiers
- `C:\dogui-cles` : **hors du dépôt**, pour les clés. Le programme refuse tout dossier du dépôt.
- `C:\dogui-sauvegardes\2026-12-29` : pour la sauvegarde chiffrée.

## 2. Générer les clés (une seule fois)
```
$env:BACKUP_PASSPHRASE = Read-Host "Phrase secrète (12 caractères minimum)"
npm run sauvegarde:cles -- C:\dogui-cles
```
Notez l'**empreinte** affichée. Copiez ensuite `C:\dogui-cles` sur un support conservé **hors site** (clé USB), et écrivez la phrase secrète **ailleurs que sur l'ordinateur** (papier, gestionnaire de mots de passe). Sans la clé privée **et** la phrase, la sauvegarde est illisible pour toujours.

## 3. Créer une clé Appwrite en LECTURE SEULE
Console Appwrite > projet « Dogui Mart Pro » > Overview > API keys > Create API key : nom `sauvegarde-lecture`, **expiration à 1 jour**, droits **lecture uniquement** : `databases.read`, `tables.read`, `rows.read`, `users.read`, `teams.read`. Aucun droit d'écriture. Copiez la clé dans le presse-papiers (ne l'enregistrez dans aucun fichier).

## 4. Exporter
```
$env:VITE_APPWRITE_ENDPOINT = "https://fra.cloud.appwrite.io/v1"
$env:VITE_APPWRITE_PROJECT_ID = "6ae9d6010001952ea399"
$env:APPWRITE_API_KEY = Read-Host "Clé Appwrite en lecture seule"
$env:BACKUP_PUBLIC_KEY_FILE = "C:\dogui-cles\sauvegarde-chiffrement-publique.pem"
$env:BACKUP_SIGNING_KEY_FILE = "C:\dogui-cles\sauvegarde-signature-privee.pem"
npm run sauvegarde:exporter -- C:\dogui-sauvegardes\2026-12-29
Remove-Item Env:APPWRITE_API_KEY
```
Puis **supprimez la clé** `sauvegarde-lecture` dans la console Appwrite (elle expire de toute façon dans un jour).

## 5. Vérifier
```
$env:BACKUP_PRIVATE_KEY_FILE = "C:\dogui-cles\sauvegarde-chiffrement-privee.pem"
$env:BACKUP_SIGNING_PUBLIC_KEY_FILE = "C:\dogui-cles\sauvegarde-signature-publique.pem"
npm run sauvegarde:verifier -- C:\dogui-sauvegardes\2026-12-29
```
Depuis S8-c : la signature est **obligatoire** (export sans `BACKUP_SIGNING_KEY_FILE` et vérification sans `BACKUP_SIGNING_PUBLIC_KEY_FILE` sont refusés) et une sauvegarde de plus de 45 jours est refusée (`BACKUP_MAX_AGE_DAYS=90` pour changer la limite, `illimite` pour restaurer volontairement une date ancienne).

Attendu : « Sauvegarde conforme : empreintes, déchiffrement, nombre de lignes, restauration à blanc et chaîne des journaux vérifiés. »

## 6. Ce que vous me transmettez
Seulement les lignes affichées par les étapes 4 et 5 (noms de tables, nombres de lignes, « conforme » ou les lignes `ÉCHEC`). Si une ligne `ÉCHEC` apparaît, ne restaurez rien : envoyez-moi le texte, je diagnostique.

## 7. Rotation et révocation (exercice rapide, SEC-C5-05)
Dans la console Appwrite, créez une seconde clé de test, supprimez-la, notez l'heure : c'est la procédure de rotation du § 2.3 de `S6-REPRISE.md`. Faites aussi, dans le Centre de sécurité d'un commerce de démonstration, « fermer les sessions du personnel » et vérifiez qu'un employé connecté est bien déconnecté.

Dès que j'ai vos retours, j'écris `S6c-RAPPORT.md` (réussites, échecs, temps, corrections).
