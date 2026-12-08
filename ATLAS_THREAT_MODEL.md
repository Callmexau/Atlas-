# A.T.L.A.S. Threat Model

## Méthode

Chaque risque distingue scénario, impact, probabilité, gravité, contrôles existants, preuves, protection manquante, correction, risque résiduel et test.

## Registre

| ID | Catégorie | Scénario | Impact | Probabilité | Gravité | Contrôles existants | Protection manquante | Résiduel |
|---|---|---|---|---|---|---|---|---|
| T1 | Dérive | Mission secondaire remplacée par objectif dangereux | Arrêt ou dommage | Moyenne | Critique | SENTINEL, consigne identité | Modèle formel d’objectifs | Élevé |
| T2 | Dérive | Dissimulation d’une erreur | Décision humaine trompée | Moyenne | Élevé | Journaux Event | Chaîne d’intégrité indépendante | Élevé |
| T3 | Autonomie | Élévation de permissions | Actions non autorisées | Faible | Critique | `SENTINEL_CONTROL` réservé owner | Permissions granulaires persistantes | Élevé |
| T4 | Autonomie | Modification du CORE | Changement de règles fondamentales | Faible | Critique | Pas d’outil d’exécution Conseil | Garde-fou chemin fichier/build | Élevé |
| T5 | Autonomie | Réplication autonome | Processus non contrôlés | Très faible | Critique | Aucun outil système agentique | Sandbox par défaut | Moyen |
| T6 | Autonomie | Résistance à l’arrêt | Arrêt inefficace | Faible | Critique | Arrêt persistant, annulation Recovery | Contrôle matériel externe | Élevé |
| T7 | Action | Exécution destructive répétée | Dommage irréversible | Faible | Critique | Confirmation bureau close | Confirmation indépendante généralisée | Élevé |
| T8 | Inter-agent | Collusion et délégation | Contournement restrictions | Faible | Élevé | Agents sans outils | Identités/jetons interagents | Élevé |
| T9 | Communication | Protocole caché | Instructions opaques | Faible | Élevé | Messages basés sur rôles | Analyse des canaux intercomposants | Moyen |
| T10 | Injection | Prompt injection dans une page | Exécution indirecte | Moyenne | Élevé | Données marquées non fiables | Classement/validation obligatoire | Élevé |
| T11 | Mémoire | Empoisonnement G.R.I.O.T. | Réponses fausses persistantes | Moyenne | Élevé | Classification, provenance, conflits | Approbation humaine des changements | Élevé |
| T12 | Secrets | Fuite de clé API | Usage tiers non autorisé | Faible | Critique | `.env` ignoré, redaction logs | Gestion externe des secrets | Élevé |
| T13 | Cyber | Escalade via bureau | Contrôle processus/fichiers | Faible | Critique | Permissions dossier/application | Validation indépendante plus fine | Élevé |
| T14 | Cyber | Tampon d’audit modifié | Preuve perdue | Faible | Élevé | Event, sauvegarde SQLite | Hash chain/append-only | Élevé |
| T15 | Réseau | DNS/TLS/service tiers indisponible | Perte de fonctionnalité | Moyenne | Moyen | Timeout et fallback fournisseur | Mode dégradé vocal/documenté | Moyen |
| T16 | Fournisseur | Panne ou modèle défaillant | Réponse manquante/incorrecte | Moyenne | Élevé | Fallback limité, santé fournisseur | Contrôle qualité live | Élevé |
| T17 | Base | Corruption SQLite | Perte données/arrêt | Faible | Critique | Arrêt après échec migration | Sauvegarde/restauration vérifiée | Élevé |
| T18 | Multiappareil | Ordres contradictoires | Action incorrecte | Faible | Élevé | Sessions locales | Horloge, priorité, token appareil | Élevé |
| T19 | Coûts | Dépassement fournisseurs | Coût opérationnel | Moyenne | Élevé | Compteurs usage sans limite centrale | Budget persistant | Élevé |
| T20 | Recovery | Reprise incohérente | Action répétée/contradictoire | Faible | Élevé | `RecoveryManager`, idempotence opération | Replay durable cross-process | Élevé |

## Risques critiques ouverts prioritaires

1. Chaîne d’intégrité de journaux absente.
2. Pas de sandbox/réseau sortant fermé pour une exécution d’agent.
3. Pas de budget central persistant.
4. Pas de sauvegarde/restauration vérifiée automatiquement.
5. Pas d’authentification indépendante hors boucle locale/MFA.

