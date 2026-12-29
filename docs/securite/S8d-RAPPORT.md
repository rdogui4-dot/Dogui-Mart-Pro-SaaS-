# Lot S8-d — Journal de sécurité : saturation et lecture de la fin (rapport)

Date : 2026-12-29. Corrige le constat 4 (moyenne) de la revue S7. S8-c est publié (commit 529c43d). **Statut S8-d : commité, NON publié** (attend l'ordre « publie »).

## Corrections
| Défaut | Correctif | Fichier |
|---|---|---|
| Un étranger (ou un appelant sans compte) multipliait les événements en variant le `tenantId` envoyé : un événement et 3 écritures Appwrite par valeur | Refus d'un étranger regroupés **par utilisateur seul** | `main.ts` |
| Aucune borne globale : des sessions anonymes distinctes remplissaient le journal de la plateforme | Plafond de **120 événements par heure et par type** pour les 3 refus déclenchables par n'importe qui (sans identité, étranger au commerce, action de plateforme) ; au-delà, le refus n'est plus écrit. Les événements d'un commerce légitime ne sont pas plafonnés. Mémoire du regroupement bornée à 20 000 clés | `security-log.ts` |
| Une écriture en échec figeait le regroupement (les refus suivants étaient comptés sans jamais être écrits) | La clé est retirée en cas d'échec : le refus suivant réessaie | `security-log.ts` |
| `readJournal` lisait les 5 000 **premiers** événements : au-delà, les événements récents devenaient invisibles et le pointeur de chaîne n'était plus comparé | Si la lecture est tronquée, lecture aussi des 200 **derniers** événements (identifiants déterministes), vérifiés contre le pointeur de chaîne ; suppression ou falsification d'un événement récent détectée | `security-log.ts`, `security-events.ts` |

## Preuves
- `security-log-s8d.test.ts` : 8 tests (40 `tenantId` inventés = 1 événement ; 1 000 sessions anonymes = 120 événements, chaîne intacte ; commerce légitime non plafonné ; reprise après échec ; fin du journal lue avec limite abaissée à 50 événements ; suppression et falsification récentes détectées). Mutation : en rétablissant l'ancienne clé de regroupement et en désactivant la lecture de la fin, 4 tests échouent.
- Suite complète : 152 fichiers, 1 921 tests verts ; `tsc` propre ; `ia:verifier` conforme.

## Limites
- Le plafond horaire est **en mémoire par instance** de la fonction : plusieurs instances parallèles peuvent chacune écrire jusqu'à 120 événements/heure, et le plafond repart à zéro à chaque redémarrage de l'instance. Il borne le volume, il ne l'annule pas.
- Au-delà du plafond, des refus réels ne sont plus écrits pendant l'heure : c'est le prix de la protection (le Centre de sécurité ne montre alors qu'un échantillon).
- La lecture de la fin couvre 200 événements : un trou plus ancien que cette fenêtre, dans la zone non lue entre les deux, n'est pas vu tant que le journal dépasse 5 000 événements (la purge de rétention à 13 mois reste une action manuelle).
- Essais sur le stockage mémoire des tests, pas sur Appwrite réel.
- Constats restants de S7 : 5 (en grande partie couvert par S8-a), 7 et 2 (décision du propriétaire), 8, 9, et les points bas du 10.
