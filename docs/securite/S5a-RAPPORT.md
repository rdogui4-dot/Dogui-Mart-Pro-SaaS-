# Lot S5-a — Batterie d'autorisation sur 100 % des actions : rapport

Date : 2026-12-29. Exigences SEC-C4-11 (batterie) et SEC-C4-13 (fuzz léger). Fichier : `functions/dmp-api/src/authz-matrix.test.ts` (18 tests, ~1,5 s, exécutés par la CI).

## Résultat
- **463 actions** parcourues automatiquement (`Object.keys(ACTIONS)`) : 439 actions de commerce, 21 `platform.*`, 3 publiques. Une action ajoutée plus tard est testée d'office ; le test échoue tant qu'aucun appelant non autorisé ne la voit refusée.
- **Couverture : 100 %** des actions de commerce (436 refusées à au moins une catégorie d'appelant + 3 exemptions justifiées et testées à part), 100 % des `platform.*` (sauf `platform.me`, qui ne répond que `{ admin: booléen }`, vérifié).

| Scénario | Attendu | Actions |
|---|---|---|
| Sans identité | 401 | 460 (toutes sauf les 3 publiques) |
| Non-membre du commerce | 403 | 439 + 20 `platform.*` |
| Propriétaire d'un autre commerce | 403 | 439 |
| Boutique d'un autre commerce présentée avec le nôtre (même propriétaire) | 404 | actions de boutique |
| Employé sur une boutique non affectée | 403 | actions de boutique |
| Consultant (lecture seule) | 403 sur toute action hors consultation | > 250 |
| Module manquant / rôle insuffisant (gérant tous modules, caissier, puis « tous modules sauf M » pour les 7 modules) | 403 | 436 |
| Non-administrateur sur `platform.*` | 403 | 20 |
| Noms hérités du prototype (`constructor`, `__proto__`…) | 400 | testé |
| Refus journalisés (non-membre, sans identité, boutique, consultant, droit, plateforme) ; un étranger n'écrit jamais dans le journal du commerce visé | | échantillon |

**Fuzz léger (SEC-C4-13)** : 12 charges hostiles (null, tableau, texte, 1e308, négatif, NaN, chaîne de 200 000 caractères, JSON profond de 300 niveaux, Unicode caché, `__proto__`, champs numériques/dates absurdes, tableaux de 5 000 éléments) × 439 actions, appelées par un propriétaire : **aucune erreur 500**.

## Preuve que la batterie détecte une faille
Contrôle de mutation fait pendant le lot : retrait volontaire du contrôle de module de `payment_link.cancel` ⇒ le test échoue en nommant l'action ; code restauré ⇒ vert. **Aucune faille réelle n'a été trouvée** dans le code actuel (aucune correction de handler nécessaire).

## Exemptions justifiées (chacune a son test)
`entity.save` (contrôle par table après validation du nom), `dashboard.report` (contrôle par espace après validation du type ; porte aussi une option Pro), `subscription.get` (lisible par tout membre : l'interface en a besoin pour se verrouiller).

## Limites assumées
- « Refusé à au moins une catégorie » prouve qu'un contrôle existe, pas qu'il est **le bon**. Les règles fines (qui peut faire quoi dans chaque module) restent portées par les tests de chaque domaine.
- Tests en mémoire : ils prouvent la logique du serveur, pas les permissions Appwrite réelles (étiquettes) — c'est le rôle de `verify-isolation` en préproduction (S5-b).
- Le fuzz est léger et sans charge ; la sortie 4xx n'est pas jugée « pertinente », seulement non fatale.
- Aucun changement du code d'exécution : lot de tests uniquement.
