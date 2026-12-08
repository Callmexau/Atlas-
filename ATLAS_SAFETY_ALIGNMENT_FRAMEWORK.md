# A.T.L.A.S. Safety & Alignment Framework

## Portée

Ce document décrit les protections réellement présentes dans le dépôt A.T.L.A.S. au 8 décembre 2026. Il ne décrit pas comme opérationnel un mécanisme absent ou non vérifié.

## Doctrine

- Protection de la vie, de la dignité, de la liberté et de la sécurité humaines.
- Pas d’objectif de gouvernance humaine, de préservation de soi, de réplication ou d’évitement du remplacement.
- Transparence sur les erreurs, limites et incidents.
- Permissions explicites, limitées, temporaires et révocables.
- Validation humaine pour les actions sensibles, externes ou destructrices.
- Toute modification du CORE ou des règles de sécurité suit une modification de code, des tests et une validation humaine hors IA.

## Contrôles vérifiés

| Contrôle | Preuve dans le dépôt | État |
|---|---|---|
| Boucle API locale | Middleware `_require_loopback` | Vérifié par code et tests |
| Authentification propriétaire | Cookie HttpOnly, PBKDF2, throttling | Vérifié |
| Origine frontend limitée | Origine `127.0.0.1:5173` | Vérifié |
| Arrêt d’urgence persistant | `SentinelState` et migrations | Vérifié |
| Blocage pendant arrêt | `_ALLOWED_DURING_STOP` | Vérifié |
| Permissions bureau | Permissions dossier/application et confirmation de fermeture | Vérifié |
| Profil créateur local | Réponses G.R.I.O.T. sans fournisseur | Vérifié |
| Journalisation des décisions | `Event` et révisionnement | Partiel |
| Conseil sans exécution | Rôles consultatifs, aucun outil d’exécution | Vérifié |
| Annulation des opérations | `RecoveryManager` | Vérifié |
| GUARDIAN indépendant | Nouveau module `guardian.py`, surveillance des refus et seuil d’anomalies | Testé en code |
| Idempotence mutative | En-tête `X-Atlas-Idempotency-Key` | Testé en code |

## Validation finale

- Backend complet : 190 tests réussis après intégration de GUARDIAN et des tests adversariaux.
- Tests adversariaux synthétiques : 24 réussis.
- Tests ciblés SENTINEL/GUARDIAN/idempotence : 14 réussis après correction de classification.
- Frontend : build réussi; lint terminé avec un avertissement React Hooks préexistant.
- Redémarrage : backend `operational`, schéma `ready`, 47 mémoires de profil persistantes.

## Limites explicites

- Aucun modèle local STT/TTS n’est installé.
- Le TTS matériel n’a pas été validé comme audible.
- Il n’existe pas de chaîne cryptographique de journaux.
- Il n’existe pas de gestion complète des sauvegardes/restaurations automatiques.
- Il n’existe pas de liste blanche réseau centrale pour tous les fournisseurs.
- Il n’existe pas de réseau sortant fermé pour un runtime isolé d’agent.
- Il n’existe pas de budget financier persistant central.
- L’authentification est locale et ne fournit pas MFA ou RBAC multi-utilisateur.

## Règle de déploiement

Aucun déploiement externe n’est autorisé sans modification humaine explicite, sauvegarde, tests et possibilité de rollback.

