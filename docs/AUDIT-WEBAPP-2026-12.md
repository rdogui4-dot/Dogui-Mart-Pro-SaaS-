# Audit de l'application web Dogui Mart Pro (2026-12-29)

Audit **en lecture seule** : aucun code modifié. Mesures sur le build du commit `9978be5`+ (identique à la production pour le front).

## Mesuré, sans défaut
- `tsc` propre ; 153 fichiers / 1 932 tests unitaires verts ; `npm audit` production : 0 vulnérabilité ; build en 1,2 s.
- **Filet navigateur complet (`e2e/run.sh all`) : 79 scénarios, 734 étapes OK, 0 échec, 0 plantage, 0 nouvelle régression.**
- Parcours de 27 pages en 2 tailles (390 px, 1 280 px), données simulées : aucun plantage, débordement horizontal, page vide, ni texte « undefined / NaN / [object] ». Chargement de chaque page < 2,5 s. Aucune injection HTML (`innerHTML`, `eval`) ; aucun `console.log` ; 0 `catch` vide ; pas de TODO.
- Les 2 « images sans alt » signalées par mon parcours sont décoratives (`alt=""`, `aria-hidden`) : **faux positif, non retenu**.

## Constats
| # | Gravité | Constat | Preuve |
|---|---|---|---|
| W1 | Moyenne | **Temps réel bloqué par la CSP** : `connect-src` autorise `https://*.appwrite.io` mais pas `wss://*.appwrite.io`. Le WebSocket est refusé : le tableau « Pilotage » (et tout abonnement temps réel) ne se rafraîchit pas en direct | Erreur console reproduite sur la page Pilotage ; `vite.config.ts:17`. Non mesuré sur le site publié lui-même (même construction) |
| W2 | Moyenne | **Titre de page identique partout** (« Dogui Mart Pro », aucun `document.title` dans le code) : historique, onglets multiples et lecteurs d'écran ne distinguent pas les pages | 1 titre unique sur 27 pages |
| W3 | Moyenne | **Cibles tactiles trop petites sur téléphone** (< 32 px) : « Voir tout », « Masquer » et « Lire la suite » (24/16 px), icônes « Définition » (27 px), case « Mes clients » (13 px), 21 contrôles sur Pilotage (30×44), lien « FinI » (20×15) | Mesure par page à 390 px. Gênant en caisse tenue d'une main |
| W4 | Basse | Deux `h1` sur les pages MASTER et Merci (hiérarchie de titres) | Parcours |
| W5 | Basse | Poids du premier affichage : fichier principal 852 Ko (248 Ko compressés). Le SDK Appwrite (indispensable à la connexion) pèse le plus ; `qrcode` (70 Ko) et la page abonnement (58 Ko) sont chargés d'emblée mais pourraient l'être à la demande. Deux avertissements de découpage inefficace (`appwrite.ts`, `identity.ts`) | Analyse du build. Gain probable modeste (~10 %), non mesuré |
| W6 | Info | Session mise en cache dans `localStorage` (`dmp.session.cache`) : contient identifiants de commerce/rôle, pas de jeton mesuré ; jeton du poste local dans `localStorage`. Risque limité mais exposé à toute injection de script (la CSP bloque les scripts externes) | Lecture du code |

## Non couvert par cet audit (inconnu)
- Aucun test sur **Appwrite réel** ni sur la **production** (tout est simulé).
- Navigateurs réels et appareils : seulement Chromium. Pas de test sur Android/iOS, ni lecteur d'écran, ni contraste mesuré.
- Poste Windows (Electron) et fonctions serveur hors périmètre ici (voir `S7-RAPPORT-FINAL.md`, `S9-BILAN.md`).
- Les corrections que vous avez en tête, non encore décrites : **cet audit ne les contient pas**.

## Plan proposé (à valider, un lot à la fois)
- **W-a** : CSP `wss://*.appwrite.io` (+ test qui vérifie la politique) ; titres de page par route ; un seul `h1`.
- **W-b** : cibles tactiles ≥ 40 px (zone cliquable agrandie sans changer le dessin) ; test de contrôle automatique.
- **W-c** (optionnel) : chargement à la demande de `qrcode` et de la page abonnement ; mesure avant/après.
