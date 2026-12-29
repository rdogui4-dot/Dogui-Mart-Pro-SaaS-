# Lot S8-b — Montants négatifs à la caisse et fuite entre commerces (rapport)

Date : 2026-12-29. Corrige le constat 3 (moyenne) et un point du constat 10 de la revue S7. S8-a est publié (commit 1dfbfbc) ; ce lot est **commité et poussé avec l'ordre « publie »** du propriétaire.

## Corrections (`functions/dmp-api/src/checkout.ts`)
| Défaut | Correctif |
|---|---|
| Un paiement négatif ou nul (crédit, bon d'achat, Mobile Money, espèces) était accepté : dette effacée, bon recrédité, répartition des moyens falsifiée | Chaque paiement doit être un nombre fini strictement positif, sinon 400 avant toute écriture. L'interface imposait déjà cette règle (`pay.ts`) : aucun flux légitime n'est touché |
| `redeemPoints` négatif gonflait le total et le solde de points | Valeur négative ou non numérique refusée (400) |
| Rejouer le `clientId` d'une vente payée d'un autre commerce renvoyait son numéro | Le contrôle d'appartenance (commerce, boutique) passe **avant** la réponse idempotente : 409 sans numéro. Le rejeu légitime reste idempotent |
Les remboursements rejetaient déjà tout montant ≤ 0 (`returns.ts`) : rien à changer.

## Preuves
- `checkout-s8b.test.ts` : 7 tests (dette de 30 000 inchangée après l'attaque, 6 valeurs invalides refusées, bon négatif, vente normale et crédit positif toujours acceptés, points négatifs, fuite inter-commerce, rejeu idempotent). Mutation : avec l'ancien `checkout.ts`, 4 de ces tests échouent.
- Suite complète : 151 fichiers, 1 909 tests verts ; `tsc` propre ; `ia:verifier` conforme.

## Limites
- Essais sur le stockage mémoire des tests, pas sur Appwrite réel.
- Le bon d'achat négatif est refusé (le test accepte un 4xx) ; le code d'erreur précis dépend de l'ordre des contrôles.
- Reste ouvert du constat 10 : panier ≥ 22 lignes non atomique, approbation non liée au panier, garde IA avant nettoyage, `secret()` du ticket. Constats 2, 4 à 9 : lots suivants.
