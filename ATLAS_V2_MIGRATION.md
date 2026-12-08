# A.T.L.A.S. V2 — Migration

## Principe

La migration V2 est additive, idempotente et réversible. Elle ne modifie ni ne supprime les données des conversations, messages, mémoires G.R.I.O.T., jeux, tâches, calendrier ou événements V1.

## Migration 0010

La migration `0010_v2_foundation` crée :

- tables des appareils/sessions;
- tables des capacités;
- tables des tâches/étapes;
- table de mémoire unifiée.

Elle est enregistrée dans `schema_migrations`. `upgrade()` ne rejoue pas une migration déjà appliquée.

## Rétention des données V1

Les tables V1 restent intactes :

- `conversations`
- `messages`
- `memory_items`
- `griot_memories`
- `griot_memory_links`
- `griot_memory_audit`
- `evaluation_records`
- `game_records`
- `planner_tasks`
- `calendar_actions`
- `events`

## Sessions

Les sessions existantes en mémoire continuent de fonctionner. Lors d’une nouvelle connexion :

1. l’ID de session brut reste uniquement dans le cookie;
2. son SHA-256 est enregistré dans SQLite;
3. l’appareil est créé ou mis à jour;
4. l’expiration et la révocation sont persistantes.

Logout, révocation globale et révocation d’appareil invalidant les sessions persistantes sont enregistrés comme actifs/révoqués. Aucun mot de passe n’est écrit dans cette table.

## Exécution des étapes

Les étapes V2 ne sont pas encore reliées automatiquement aux adaptateurs Desktop, Games, Voice ou Knowledge. Cette fondation conserve le plan et l’état sans exécuter une action sur un seul indicateur.

## Rollback

`downgrade()` retire uniquement les tables ajoutées par `0010_v2_foundation` dans l’ordre des dépendances. Les données V1 ne sont pas ciblées.

Avant toute rétrogradation réelle :

1. sauvegarder une copie SQLite;
2. arrêter les écritures;
3. vérifier les sessions actives;
4. exécuter les tests de migration sur une copie;
5. appliquer la rétrogradation;
6. vérifier conversations, G.R.I.O.T., jeux et auth.

Cette documentation ne remplace pas une sauvegarde chiffrée automatique, qui reste une prochaine dépendance.

## Prochaines migrations

Les migrations suivantes devront inclure :

- copie ou vue canonique des conversations dans la mémoire unifiée;
- migration des préférences;
- historique des actions;
- journal append-only;
- index de recherche;
- liaison capability/device/task;
- chiffrement au repos;
- provenance enrichie interappareil.
