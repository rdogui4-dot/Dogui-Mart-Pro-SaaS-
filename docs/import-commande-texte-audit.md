# Import de commande par texte : audit et plan (à valider)

Date : 2026-12-30. Demande : `import-commande-texte.md`. Plan validé ; avancement en bas.

## Ce qui existe déjà et servira
- **Caisse** : panier, ajout d'article avec quantité, unité et variante ; prix, promotions, démarque et stock recalculés comme pour toute vente.
- **Catalogue en cache** sur l'appareil : articles (nom, référence, code-barres), variantes, unités de vente. La reconnaissance peut donc marcher hors ligne.
- **Paniers en attente** (10 au plus, sur l'appareil seulement) et choix du client.
- **Normalisation des noms** (accents, majuscules, ponctuation) : `normName`.

## Ce qui manque
- Aucune lecture d'un message libre.
- Aucune « commande client » enregistrée côté serveur : en créer une demanderait une nouvelle table, que la publication actuelle n'applique pas.
- La recherche de la Caisse cherche un texte contenu tel quel : « huile dinor 1l » ne trouve pas « Huile Dinor 1 L ».
- Aucun surnom d'article (« le petit riz »).

## Risques et parades
| Risque | Parade |
|---|---|
| Confondre une contenance et une quantité (« riz 5 kg », « 2 sacs de riz 5 kg ») | La contenance collée à une mesure (kg, g, l, cl, ml) fait partie du nom ; cas couverts par des tests |
| Choisir le mauvais article | Une ligne n'est « sûre » que si un seul article correspond ; sinon vous choisissez dans une liste ; jamais de supposition |
| Variante ou carton non précisé | À choisir avant l'ajout ; cartons et paquets réservés à la formule Pro, comme à la Caisse |
| Prix écrit par le client | Ignoré : seul le prix du catalogue compte |
| Instructions cachées dans le message | Le texte n'est que des données : rien n'est exécuté, rien n'est envoyé |
| Données du client | Le message n'est ni enregistré ni transmis |

## Limites annoncées
Reconnaissance par règles, sans IA : les fautes importantes, les messages vocaux, les photos et les formulations inhabituelles donneront des lignes « introuvables ». Français seulement. Les articles à numéro de série restent à scanner.

## Plan
**Lot 1 : coller un message à la Caisse.** Bouton « Coller une commande », écran de vérification (sûr, à choisir, introuvable, lignes ignorées comme les salutations), alerte si le stock ne suffit pas, puis ajout au panier en cours. Quantités comprises : « 2 riz », « riz x2 », « riz : 2 », « deux riz », « une douzaine d'œufs ». Hors ligne. Aucune donnée nouvelle. Tests : une liste de messages réels, à me fournir si possible (sans nom ni numéro de client).

**Lot 2 : apprendre vos surnoms.** Quand vous corrigez une ligne, l'application propose de retenir « ce mot = cet article », pour toute la boutique ; liste consultable et effaçable.

**Lot 3 : répondre au client.** Texte à copier (articles, total, indisponibles) et mise en attente du panier au nom du client. Aucun envoi automatique.

## Décisions à prendre
1. Destination : **panier de la Caisse** (conseillé) ; la commande client enregistrée viendrait plus tard, avec une nouvelle table.
2. Formules : **Business et Pro** (conseillé), ou toutes les formules.

## Avancement
- Lot 1 (branche `claude/import-texte-lot1`) : bouton « Coller une commande » à la Caisse (Business et Pro), lecture par règles sur l'appareil (`src/domain/order-text.ts`), vérification ligne par ligne, ajout au panier. Le message n'est ni enregistré ni envoyé.
- Limites : essayé sur des messages écrits pour les tests, pas sur de vrais messages clients ; français seulement ; articles à numéro de série à scanner.
- Lot 2 (branche `claude/import-texte-lot2`) : après avoir choisi l'article d'une ligne non sûre, case « Retenir ce surnom » (décochée par défaut). Surnoms partagés par les caisses de la boutique, utilisables hors ligne, listés et effaçables par le gérant ou le propriétaire. Une ligne ignorée peut être reprise comme article. Sans nouvelle table.
- Limites : le surnom doit être écrit de la même façon (accents, pluriels et majuscules mis à part) ; un surnom retenu l'emporte sur les autres articles possibles.
- Lot 3 (branche `claude/import-texte-lot3`) : client reconnu par son numéro écrit dans le message (ou choisi), « Préparer la réponse » (texte à copier : articles, total indicatif, quantités à confirmer, indisponibles) et « Mettre en attente » au nom du client. Rien n'est envoyé.
- Limites : le total indicatif utilise les prix du catalogue, sans promotions ni tarifs dégressifs ; le panier en attente reste sur l'appareil.
