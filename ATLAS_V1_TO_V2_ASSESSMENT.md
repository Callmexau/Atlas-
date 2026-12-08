# A.T.L.A.S. V1 vers V2 — Évaluation stratégique

## 1. Classement des éléments

### CONSERVER

- Backend FastAPI centralisé et sessions propriétaire locales.
- SENTINEL avec arrêt persistant et catégories d’opérations.
- G.R.I.O.T. avec provenance, classification, expiration et détection de conflit.
- Routeur IA multi-fournisseur avec timeout/fallback.
- Conseil consultatif sans exécution.
- Recovery avec annulation d’opérations.
- Contrôles bureau Windows limité, explicite et confirmable.
- Jeux locaux avec moteurs persistants.
- Interface Three.js avec repli graphique et adaptation réseau.
- Réponses locales du profil créateur sans fournisseur.

### CORRIGER

- GUARDIAN en mémoire dépendant du processus; le rendre indépendant, persistable et non auto-levable.
- Idempotence mutative en mémoire; la rendre durable et contextualisée.
- Chaîne d’audit absente.
- Sauvegarde/restauration SQLite non vérifiée automatiquement.
- Authentification locale sans MFA/RBAC.
- Voix française/anglais, TTS et interruptions non validées.
- Fallback et modèles live non vérifiés.
- Erreur backend 401/403 visible dans certains parcours frontend sans reauth ergonomique.
- Monolithe `App.tsx` et duplication CSS/module.
- Aucun test frontend.

### AMÉLIORER

- Routage IA avec métriques latence/coût par modèle.
- Conseil avec décomposition, suivi et preuves structurées.
- Contexte conversationnel au-delà de 20 messages.
- Récupération générale G.R.I.O.T. hors profil.
- Recherche publique avec provenance.
- Adaptation graphique/network.
- Interface responsive et accessibilité.
- Traduction TXT; ajouter DOC/PDF.
- Jeux avec qualité adaptative.
- Calendrier, météo et e-mail avec des états réels.

### RECONSTRUIRE

- Aucun CORE distribué indépendant; l’architecture V1 est couplée au PC principal.
- Sessions, opérations et idempotence sont in-memory.
- Persistance SQLite locale comme seule source de vérité.
- Communications interagents inexistantes ou logiques seulement.
- Aucun mécanisme central d’identité ou jeton interprocessus/appareil.
- Aucun sandbox d’exécution agent ou réseau sortant fermé.
- Aucun stockage chiffré au repos ou gestion externe des secrets.

### CRÉER

- CORE central distant optionnel, installé sur appareil autonome.
- Architecture multiappareil avec priorités, présence et confirmation humaine.
- Mémoire unifiée, versionnée et répliquée.
- Voix centrale STT/TTS avec repli local.
- Perception documentaire, vidéo et fichiers volumineux.
- Orchestration avancée avec états de tâches réels.
- Intelligence proactive opt-in.
- Maison intelligente et intégrations locales autorisées.
- Moteurs locaux STT/TTS vérifiés.
- Ledger d’audit append-only.
- Sauvegardes chiffrées, tests de restauration et rollback.
- Budget fournisseur persistant.
- Identity/Guardian externalisé indépendamment du CORE.

## 2. Besoins V2

### CORE central indépendant

Priorité haute. Le CORE V2 doit disposer d’un runtime principal indépendant du navigateur et du bureau Windows, tout en conservant des adaptateurs locaux pour la machine principale.

### Orchestration avancée

Construire un graphe de tâches avec dépendances, propriétaire, état, idempotence, timeout, annulation, reprise et provenance des décisions. Le Conseil V1 peut fournir les rôles spécialisés mais pas encore les outils ni le suivi durable.

### Intelligence proactive

À activer seulement avec opt-in, limites quotidiennes, suspension globale, budget et validation humaine pour toute action externe ou destructive.

### Mémoire unifiée

Fusionner conversation, long terme, projet, préférence et connaissances sourcées avec des versions, durées de vie, conflit, provenance et chiffrement.

### Perception

Ajouter PDF/DOCX, texte OCR, vidéos et fichiers volumineux par pipeline isolé. Préserver les limites actuelles pour les images.

### Voix centralisée

Un service vocal indépendant du navigateur doit coordonner STT, VAD, interruption, TTS, langues et modèles locaux/cloud. Le navigateur reste un client.

### Architecture multiappareil

L’API devrait avoir une identité de service distant seulement après sécurité complète. Sessions, permissions, commandes, voix et mémoire doivent avoir un propriétaire unique et une stratégie de conflit.

### Actions

Introduire un modèle `proposer → valider → exécuter → vérifier → auditer`, avec permissions temporaires, opération idempotente, double confirmation pour les actions destructrices et budget.

### Agents spécialisés

Conserver les rôles consultatifs de la V1. Ajouter identités vérifiables, communication structurée, autorisations par module, provenance, canaux autorisés et aucun partage implicite de secret.

### Maison intelligente

Démarrer après stabilisation de l’architecture d’actions, des permissions temporaires, du réseau local sécurisé et du mode hors ligne. Le PC doit être un adaptateur, pas le centre unique.

### Sécurité

Externaliser GUARDIAN, logger les décisions dans un ledger append-only, protéger les clés externes, chiffrer les données au repos, sauvegarder/restaurer régulièrement et définir un mode dégradé sûr.

## 3. Architecture cible V2 recommandée

```
Clients : web, ordinateur Windows, téléphone
                    |
              API Gateway sécurisé
                    |
          Core Runtime principal
       |        |        |        |
  Identity  Orchestrator Memory  Policy
       |        |        |        |
  Sentinel   Agents  G.R.I.O.T.  Knowledge
       |        |        |        |
  GUARDIAN <- Ledger <- Secrets <- Audit
                    |
       Adaptateurs locaux/cloud
       bureau | voix | perception | maison | fournisseurs
```

Principes :

- le CORE ne possède pas d’autorité humaine;
- tout agent possède une identité distincte;
- aucune modification CORE/sécurité sans validation humaine;
- aucun outil sans permission;
- toute donnée externe est non fiable;
- toute action sensible est confirmée;
- toute action externe possède preuve, statut et rollback;
- les sessions et opérations survivent au frontend sans y déplacer les secrets;
- le PC principal devient un adaptateur optionnel.

## 4. Phases V2

### Phase 1 — Socle résilient

- Migrer sessions, journalisation, opérations et arrêt vers un stockage persistant sécurisé.
- Déployer backups/restauration vérifiés.
- Externaliser les secrets.
- Définir les budgets fournisseurs.
- Ajouter tests frontend et tests de reprise.

### Phase 2 — CORE distribuable

- Extraire le CORE de `main.py` dans des services de domaine.
- Créer un graphe d’orchestration avec état durable.
- Séparer identité, permissions, mémoire, outils et fournisseurs.
- Préparer un runtime central indépendant du PC.

### Phase 3 — Mémoire et connaissance

- Versionner G.R.I.O.T.
- Chiffrer les données sensibles.
- Ajouter approbation humaine, provenance, contradictions et obsolescence.
- Synchroniser plusieurs appareils avec conflits.

### Phase 4 — Voix et perception

- Centraliser STT/TTS.
- Ajouter moteurs locaux validés et fallback cloud.
- Ajouter PDF/DOCX/OCR/vidéo.
- Tester matériellement français, anglais, interruption et continuité.

### Phase 5 — Actions et maison

- Standardiser propose/confirme/exécute/vérifie.
- Ajouter permissions temporaires et révocation.
- Ajouter sandbox réseau et identité inter-agent.
- Brancher maison intelligente seulement après socle de sécurité.

### Phase 6 — Multiappareil et disponibilité

- Déployer un serveur central sécurisé optionnel.
- Connecter téléphone/ordinateur et conflits de commandes.
- Ajouter mode dégradé hors ligne et reprise.
- Définir les limites explicites de disponibilité.

## 5. Priorités stratégiques

1. Sécuriser la persistance, les secrets, les journaux et l’arrêt avant toute expansion.
2. Extraire et distribuer le CORE avec orchestration/état durables.
3. Construire mémoire, voix/perception et multiappareil comme services testables, pas comme extensions frontend.
