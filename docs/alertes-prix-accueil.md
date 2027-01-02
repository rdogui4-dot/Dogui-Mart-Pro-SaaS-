# Alertes de prix sur l'Accueil et dans MASTER : audit et plan (validé)

## Audit
- Les alertes existent dans Gestion Tarifaire, onglet « Alertes » : prix à revoir après réception (`price.review.list`, 90 jours), « À surveiller » (`price.watch` : vente sous le coût, promotion, tarif spécial, bundle), prix programmés arrivés à leur date (`price.schedule.list`).
- L'Accueil « À traiter » ne montre que le stock.
- Le briefing MASTER (`master-home.ts`) signale stock, échéances et dépenses : rien sur les prix.
- Droits existants : propriétaire, gérant, délégué aux prix ; formules avec la Gestion Tarifaire.
- La prévision « Gestion Tarifaire → Accueil et MASTER » figure dans `docs/gestion-tarifaire.md` et n'a pas été réalisée.

## Plan
1. Une action serveur `price.summary` qui réunit les trois sources existantes (aucune table ni colonne nouvelle, rien d'écrit). Un article présent dans deux sources est compté une fois.
2. Accueil, « À traiter » : « N article(s) vendu(s) sous le coût » (rouge), « N prix à revoir », « N prix programmé(s) à confirmer ». Chaque ligne ouvre Gestion Tarifaire.
3. MASTER : les mêmes alertes dans le briefing (critique pour la vente sous le coût).
4. Aucune alerte pour un vendeur sans droit sur les prix ; si la lecture échoue, rien n'est affiché (jamais un faux « 0 »).
5. Aucun prix modifié automatiquement.

## Vérifications prévues
Tests serveur (droits, isolation entre commerces, comptage sans doublon), test navigateur (alerte visible par le propriétaire, invisible pour un vendeur).

## Limite
La lecture parcourt les articles de la boutique à l'ouverture de l'Accueil (gardée en mémoire quelques minutes) ; le temps sur un gros catalogue n'est pas mesuré.

## Réalisé
Action `price.summary`, lignes dans « À traiter », alertes dans le briefing MASTER. Sans droit sur les prix, l'action répond « rien » au lieu d'un refus (exception justifiée dans `authz-matrix.test.ts`) pour ne pas remplir le journal de sécurité.
