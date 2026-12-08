# A.T.L.A.S. V2 Architecture

Date : 8 décembre 2026

## Fondation livrée

La V2.1 conserve les composants V1 FastAPI, SQLite, G.R.I.O.T., SENTINEL, GUARDIAN, Recovery, Conseil, bureau Windows, jeux, voix, traduction, calendrier/tâches, connaissance, perception et frontend React.

Le nouveau point d’entrée central est `backend/app/modules/core_v2.py`, exposé sous `/api/v2`.

## Responsabilités séparées

| Domaine | Composant | Responsabilité |
|---|---|---|
| Coordination | CORE V2 | Registre, tâches, appareils, statut, recherche mémoire unifiée |
| Identité | `identity.py` | Identité et profil créateur; personnalité structurée et versionnée |
| Intelligence | `ai_router.py` | Routage fournisseur, modèle, timeout et fallback |
| Conseil | `council.py` | Analyse consultative multi-rôles sans outils |
| Mémoire | G.R.I.O.T. + mémoire unifiée | Stock, provenance, contradiction, domaines V2 |
| Sécurité | SENTINEL + GUARDIAN | Permissions, arrêt, détection d’anomalies |
| Recovery | `recovery.py` | Annulation et reprise des opérations |
| Exécution locale | Adaptateurs Desktop, Games, Voice, Translation | Contrats spécialisés |
| Appareil | `atlas_devices`/sessions | Préparation de l’authentification multiappareil |

## Modèle durable

La migration `0010_v2_foundation` ajoute :

- `atlas_devices`
- `atlas_device_sessions`
- `atlas_capabilities`
- `atlas_tasks`
- `atlas_task_steps`
- `atlas_unified_memories`

Les données V1 ne sont ni supprimées ni copiées automatiquement. G.R.I.O.T. reste la source V1 jusqu’à une migration mémoire planifiée.

## Orchestration

Une tâche V2 possède un identifiant stable, une opération idempotente, un plan, des étapes, un état, une approbation, un résultat et des erreurs. Les demandes sensibles contenant des verbes d’action sensible sont mises en attente d’approbation humaine.

Les états disponibles sont `planned`, `awaiting_approval`, `running`, `completed`, `failed` et `cancelled`.

Les étapes utilisent une clé d’idempotence composée de l’opération et de l’ordre. Elles peuvent être mises à jour mais ne s’exécutent pas elles-mêmes dans cette fondation.

## Registre des capacités

`GET /api/v2/capabilities` installe et retourne une liste mesurée des capacités principales. Les états sont `operational`, `partial`, `unavailable` et `not_verified`.

Cette liste ne déclare pas live ce qui n’a pas été vérifié. Voice, Desktop, Perception, Council et Knowledge restent partiels ou dépendent de configuration.

## Sessions et appareils

La connexion propriétaire crée désormais un enregistrement SQLite haché de la session et son appareil. Le cookie ne contient pas le hash et la base ne conserve pas le jeton brut.

Un redémarrage peut retrouver une session persistante non révoquée. Logout et révocation globale révoquent les lignes persistantes. La révocation d’un appareil révoque ses sessions persistantes.

Cette fondation ne déclare pas encore un CORE distant ou une synchronisation multiappareil complète.

## Personnalité et voix (tranche V2.2)

La personnalité 2.0.0 est définie par `PERSONALITY_SPEC` dans `identity.py` et rendue
dans le prompt central pour CORE, Conseil et Strategy. Le format versionné améliore la
maintenance; il ne garantit pas la qualité subjective des réponses. Les scénarios réels
et l’évaluation multi-fournisseurs ne sont pas exécutés.

La session vocale continue est déclenchée par l’utilisateur dans l’interface. Les
adaptateurs STT/TTS existants sont conservés; aucun fournisseur vocal distant n’est
configuré dans l’environnement vérifié. L’interruption TTS par commande UI existe,
mais l’interruption à la voix, le wake word local, le test matériel et le service vocal
centralisé ne sont pas disponibles. Voir `ATLAS_VOICE_ARCHITECTURE.md` et
`ATLAS_VOICE_IMPLEMENTATION_STATUS.md` pour les limites détaillées.

## Sécurité

Les routes V2 sont classifiées par SENTINEL comme lecture ou mutation locale. Les routes protégées exigent une session propriétaire et une origine autorisée. Les tâches sensibles attendent une approbation. Les actions locales continuent d’utiliser les permissions desktop et les confirmations V1.

GUARDIAN reste in-process dans cette tranche. La fondation prépare son statut mais ne revendique pas l’indépendance externe.

## API V2

- `GET /api/v2/core/status`
- `GET /api/v2/capabilities`
- `POST /api/v2/tasks`
- `GET /api/v2/tasks`
- `POST /api/v2/tasks/{task_id}/approve`
- `POST /api/v2/tasks/{task_id}/resume`
- `PATCH /api/v2/tasks/{task_id}/steps/{step_id}`
- `POST /api/v2/memories`
- `GET /api/v2/memories/search`
- `POST /api/v2/devices/register`
- `GET /api/v2/devices`
- `POST /api/v2/devices/{device_id}/revoke`
- `GET /api/v2/sessions`

