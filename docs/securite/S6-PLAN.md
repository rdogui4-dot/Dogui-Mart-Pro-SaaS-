# Lot S6 — Reprise (récupération d'urgence et restauration) : audit et plan

Date : 2026-12-29. Exigences SEC-C5-01 à 10, décision D8. **Rien n'est implémenté : plan soumis à validation.**

## 1. Audit (constats vérifiés dans la documentation d'Appwrite et dans le dépôt)
| Point | Constat |
|---|---|
| Passkeys / WebAuthn (option R1 de D8) | **Disponibles sur Appwrite Cloud** (standard WebAuthn, session par passkey = deux facteurs). R1 est donc possible, sans cryptographie maison. Reste à vérifier que le SDK web utilisé par l'application expose l'enregistrement d'une passkey et que le compte propriétaire peut en avoir **deux** |
| Sauvegardes Appwrite Cloud | **Réservées aux plans Pro et Enterprise** (politique quotidienne, rétention 7 jours). Votre projet est en formule gratuite : **il n'existe aucune sauvegarde du cloud**. L'exigence SEC-C5-08 (test de restauration du cloud) ne peut pas être satisfaite par Appwrite aujourd'hui |
| Sauvegardes du poste Windows | existent (contrôle d'intégrité, copie externe) ; le contrôle « backups » du Centre de sécurité reste « inconnu » pour le cloud (jamais déclaré conforme à tort) |
| Révocation des accès | `security.sessions.revoke` (sessions du personnel d'un commerce) existe et est testé ; rotation de la clé `APPWRITE_API_KEY` = secret GitHub + clé Appwrite (manuelle, non documentée pas à pas) |
| Préproduction | impossible (formule gratuite, 2 projets seulement dont « Meet Evidence ») : les tests de restauration « en environnement isolé » devront se faire **hors du projet de production** (en mémoire) ou dans une base temporaire du même projet, avec votre accord |
| Points uniques de défaillance réels | (1) le compte de la console Appwrite, (2) le compte GitHub (2FA activée), (3) la variable `PLATFORM_ADMINS`. Un accès perdu à (1) ne se répare pas dans l'application |

## 2. Décision D8 proposée (vous avez délégué)
**R1 (deux passkeys) pour le compte administrateur de la plateforme**, parce qu'elle est disponible, standard et sans phrase ni clé à conserver. Une passkey sur votre téléphone, une seconde sur un support conservé hors site. R2 (2-sur-3) et R3 (12 mots + clé) **non retenues** : elles exigent une bibliothèque auditée ou un protocole à spécifier, et R3 crée un risque de perte totale. Pas de détenteur tiers : pas de dépositaire à désigner pour l'instant (à revoir si l'équipe grandit).

## 3. Plan
**S6-a — Décision et procédures (documents, sans code d'exécution)** : `S6-REPRISE.md` : choix R1 et sa mise en place pas à pas ; procédures écrites **perte d'un facteur, suspicion de compromission, rotation des clés (API Appwrite, secrets GitHub, clés de fonction), révocation (sessions d'un commerce, d'un poste, d'un appareil), remplacement, poste volé** ; séquence de restauration de confiance (geler, isoler, révoquer, faire tourner, préserver les preuves, choisir une sauvegarde *vérifiée*, jamais « la plus récente »). Aucun secret dans les documents.

**S6-b — Sauvegarde et vérification de restauration du cloud (code + tests)** : le trou n°1.
1. Script `backup-export` : exporte les tables critiques (abonnements, personnel, boutiques, journal de sécurité, ventes…) en fichiers **chiffrés** avec une clé publique (la clé privée reste chez vous, hors ligne) ; empreinte SHA-256 et manifeste ; aucune donnée en clair dans le dépôt ni dans les journaux.
2. Script `restore-verify` : relit une sauvegarde, vérifie l'intégrité (manifeste, empreintes, chaîne du journal de sécurité) et rejoue une restauration **dans une base en mémoire** ; échec bruyant si une pièce manque.
3. Tests automatisés de ces deux scripts (perte d'une pièce, fichier modifié, mauvaise clé).
4. Planification (GitHub Actions) **seulement** quand vous aurez créé une clé Appwrite en lecture seule et saisi la clé publique de chiffrement dans les secrets GitHub (décision D18 déjà différée). Sans cela, l'export reste manuel.

**S6-c — Exercice documenté** : essai en conditions réelles avec vous : enregistrement des deux passkeys, une sauvegarde chiffrée réelle, sa vérification, une rotation de clé, une révocation de sessions. Rapport daté. **Chaque étape touchant la production demande votre accord préalable.**

## 4. Décisions proposées
| N° | Décision | Proposition |
|---|---|---|
| 1 | D8 | R1 (deux passkeys) ; pas de 2-sur-3 pour l'instant |
| 2 | Sauvegarde cloud | Export chiffré maison (S6-b) tant que le plan gratuit n'a pas de sauvegardes ; passer à Pro (quotidien, 7 jours) reste la solution la plus simple, à votre convenance |
| 3 | Restauration « isolée » | En mémoire (aucun risque pour la production) ; une base temporaire du même projet seulement avec votre accord |
| 4 | Isolation réelle (ex-S5-b) | `verify-isolation.mjs` sur le projet de production : il crée une table et des comptes temporaires puis nettoie, sans toucher aux données des commerces ; **seulement sur votre ordre écrit**, en dehors des heures d'activité |
| 5 | Agents IA | Aucun accès aux secrets de reprise ; l'agent n'initie jamais une procédure de reprise |

## 5. Limites assumées
- La formule gratuite n'offre aucune sauvegarde ni restauration d'Appwrite : tant que S6-b n'est pas planifié, **une perte de données du cloud n'est pas récupérable**. C'est un risque réel, à lire comme tel.
- Mon rôle s'arrête au dépôt : l'enregistrement des passkeys, la clé de lecture seule et la clé publique de chiffrement sont des actions que vous faites vous-même.
- La console Appwrite et le compte GitHub restent des points uniques de défaillance hors du produit : la procédure recommande leur propre récupération (codes de secours conservés hors ligne) mais je ne peux pas la vérifier.

**Validation attendue** : « Validé » pour lancer S6-a puis S6-b ; dites si vous acceptez la décision 4 (isolation réelle sur la production).
