# Lot S8-f — Points bas du constat 10 de la revue S7 (rapport)

Date : 2026-12-29. S8-e est publié (poussé). **Statut S8-f : commité, NON publié** (attend l'ordre « publie »).

## Corrigé
| Point | Correctif | Fichier |
|---|---|---|
| Garde IA : `detectSecrets` s'exécutait sur le texte brut ; un secret coupé par un caractère invisible (largeur nulle, trait d'union conditionnel, inversion de lecture…) passait, puis était stocké et envoyé au modèle après nettoyage | `detectSecrets` retire les caractères invisibles avant de tester : tous les appelants sont couverts | `src/domain/ai-guard.ts` |
| Approbation non liée au panier : `refId` n'était comparé que s'il était renseigné ; un vendeur pouvait faire approuver un libellé anodin puis l'utiliser pour une remise à 100 % | Quand une référence de panier/vente est attendue, une approbation **sans** `refId` est refusée (409). L'interface passait déjà `refId` : flux légitime inchangé | `pos-pro.ts` |
| Clés de prototype (`constructor`, `__proto__`…) acceptées comme noms de table de synchronisation (erreur 500 ou rejet confus) | `Object.hasOwn` dans `syncClass` et `syncPull` : refus propre (400 / rejet par ligne) | `sync-tables.ts`, `sync.ts` |
| `ci.yml` sans bloc `permissions` : le jeton prenait les droits par défaut du dépôt | `permissions: contents: read`. **Empreintes régénérées** après relecture du changement (deux lignes ajoutées) | `.github/workflows/ci.yml`, `EMPREINTES.json` |

## Preuves
- `s8f.test.ts` : 7 tests. Mutation : avec les anciens fichiers, 4 échouent.
- Suite complète : 153 fichiers, 1 932 tests verts ; `tsc` propre ; `ia:verifier` conforme après régénération ; `ia:scan` des workflows : 0 bloquant, 0 à relire.

## NON corrigé (décisions ou actions du propriétaire)
- **`secret()` du ticket** (`pos-pro.ts`) : repli sur `APPWRITE_API_KEY`, puis sur une constante publique si `DMP_RECEIPT_KEY` est absent. Je n'ai pas fait échouer le code : si la variable n'est pas définie en production, tous les tickets déjà imprimés cesseraient de se vérifier. **Action propriétaire** : définir `DMP_RECEIPT_KEY` (valeur aléatoire longue, saisie dans la console Appwrite, jamais dans une conversation) ; je ne l'ai pas lue et ne sais pas si elle l'est. Ensuite seulement, on pourra refuser le repli.
- **Jeton de webhook dans l'URL** (`?k=`) et validité de 30 s après rotation : contrainte du fournisseur de paiement et choix de conception ; à décider.
- **Panier de 22 lignes ou plus** : hors mode atomique (pas de réservation de rang de stock) ; une survente concurrente est possible sur ces gros paniers. Non corrigé : une correction demande de découper la vente en lots atomiques, hors périmètre de ce lot.
- **Constats 2 et 7** (déploiement sur simple push, `desktop.yml`) : décision du propriétaire.

## Limites
- Essais sur le stockage mémoire des tests, pas sur Appwrite réel.
