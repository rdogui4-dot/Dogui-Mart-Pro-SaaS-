# Lot W-c — Poids du premier affichage (rapport)

Date : 2026-12-29. Traite W5 de `docs/AUDIT-WEBAPP-2026-12.md`. W-b est publié. **Statut W-c : commité, NON publié.**

## Correctif
La page d'abonnement complète (formules, reçus, QR de paiement : `subscription.tsx`, 58 Ko de source) et la bibliothèque `qrcode` (70 Ko) étaient dans le fichier principal, car la coque de l'application et une trentaine d'écrans importaient `useSubscription` depuis ce fichier.
- Nouveau `src/routes/subscription-core.tsx` : partie légère (`SubInfo`, `useSubscription`, `SubscriptionBanner`). Aucune logique modifiée : le code est déplacé tel quel.
- `subscription.tsx` ne garde que l'écran complet ; seule la page Réglages (chargée à la demande) l'importe.
- Imports des 31 fichiers consommateurs redirigés vers `subscription-core`.

## Mesure (même construction, avant / après)
| | Avant | Après |
|---|---|---|
| Fichier principal | 851 916 octets | **777 029 octets (−8,8 %)** |
| Compressé (gzip) | ≈ 248 Ko | **≈ 225 Ko (−9 %)** |
Gain modeste, conforme à l'estimation de l'audit (~10 %). Le SDK Appwrite (le plus gros) reste dans le fichier principal : il est nécessaire dès la connexion.

## Preuves
- `src/lazy-bundle.test.ts` (2 tests) : seule la page Réglages peut importer l'écran d'abonnement complet ; la partie légère n'importe pas `qrcode`. Il échouerait si quelqu'un réimportait l'écran lourd ailleurs.
- Suite unitaire : 155 fichiers, 1 937 tests verts ; `tsc` propre.
- Scénarios navigateur rejoués, 0 erreur : settings, recette, shell, tactile, master, caisse, clients-promotions, kit1, kit16, kit17, j11, j28, j29, j32, j34. Les refus 402/409 listés par j29/j32/j34 sont identiques avant et après (7 = 7), voulus par ces scénarios.

## Limites
- Deux avertissements de découpage inefficace subsistent (`appwrite.ts`, `identity.ts`) : ces modules sont aussi nécessaires au démarrage ; non traités.
- Gain mesuré sur le fichier, pas sur un vrai réseau mobile : le temps de chargement réel n'a pas été chronométré.
- Premier affichage de Réglages : le chargement de l'écran d'abonnement se fait désormais à l'ouverture de la page (un petit fichier de plus à télécharger).
