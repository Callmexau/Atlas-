# A.T.L.A.S. V1 — Audit global complet

Date : 8 décembre 2026  
Périmètre : dépôt local à la date de l’audit. Aucune modification source, configuration, migration ou donnée persistante n’a été effectuée pour cet audit.

## 1. Résumé exécutif

A.T.L.A.S. V1 est un assistant personnel local principalement composé d’un backend FastAPI, d’une base SQLite, d’un frontend React/TypeScript et d’un routeur fournisseur IA. L’application dispose d’une authentification propriétaire locale, d’un arrêt d’urgence persistant, d’une mémoire G.R.I.O.T., d’un Conseil logique, de jeux, d’actions bureau Windows, de traduction, de recherche publique, de voix navigateur/cloud et d’une interface Three.js.

Le système est exploitable comme application locale autorisée, mais il n’est ni distribué, ni multiappareil opérationnel, ni autonome en dehors du PC principal. Les capacités cloud, vocales et fournisseurs restent conditionnées aux clés, modèles et tests externes. L’audit a retrouvé 44 fichiers Python backend, 10 fichiers backend spécialisés sous `backend/app/modules/`, 24 routes de modules/agents ou services spécialisés, plusieurs interfaces frontend et 190 tests backend réussis lors de l’audit.

## 2. Méthode et preuves

Niveau de preuve utilisé :

- **Opérationnel vérifié** : code plus test ou état live observé.
- **Partiellement opérationnel** : chemin implémenté avec dépendance externe ou absence d’essai complet.
- **Implémenté non vérifié** : code présent, test insuffisant ou configuration inconnue.
- **Absent** : aucun chemin implémenté trouvé.

Preuves live observées :

- `/api/health` : `operational`, `database_schema=ready`, `security=configured`, `provider_configured=true`.
- `/api/auth/session` : configuration vraie, session actuellement non authentifiée.
- Backend complet : 190 tests réussis.
- Aucun test frontend automatisé n’est configuré.
- Aucun build frontend n’a été lancé pendant cet audit strictement read-only.

## 3. CORE et intelligence

### Architecture

Le CORE est principalement assemblé dans `backend/app/main.py`, avec des helpers d’identité dans `backend/app/modules/identity.py`, un routeur fournisseur dans `backend/app/ai_router.py` et une orchestration Conseil dans `backend/app/modules/council.py`.

### Identité et personnalité

`identity_system_prompt()` injecte une identité fixe, une doctrine et des règles d’autorisation dans les prompts chat, Conseil, analyse stratégique et perception. `IDENTITY_VERSION=1.5.0`.

État : **opérationnel vérifié dans les tests**, sous réserve que le comportement du modèle reste probabiliste. La consigne fournit des garde-fous, mais les garde-fous ne remplacent pas SENTINEL.

Références : `backend/app/modules/identity.py:1-105`, `backend/app/modules/identity.py:507+`, `backend/app/main.py:1538+`.

### Fournisseurs

Onze fournisseurs sont déclarés : Groq, Gemini, OpenRouter, Mistral, xAI, OpenAI, Anthropic, NVIDIA NIM, Cerebras, Together et DeepSeek.

Références : `backend/app/ai_router.py:51-135`.

Le routeur prend un fournisseur demandé, un fournisseur de tâche ou le fournisseur par défaut. Il accepte les stratégies `priority`, `latency` et `cost`, avec fallback configurable ou découverte automatique des fournisseurs prêts.

Références : `backend/app/ai_router.py:426-570`.

État :

- Routeur implémenté : vérifié par tests unitaires.
- Fournisseur réellement actif : non déterminé sans session propriétaire ni lecture des clés.
- Modèles réellement utilisés : dépendants de `*_MODEL` et des overrides Conseil; aucun modèle n’est vérifié comme actif depuis le rapport live.
- Fallback : implémenté pour les erreurs temporaires documentées; pas de fallback image vers des fournisseurs non Gemini.
- Aucun budget central persistant n’a été trouvé.
- Les métriques de latence/succès sont limitées au processus.

Limites : routage multiple, listes de secours potentiellement complexes, absence de preuve live du modèle actif et coût dépendant d’une tarification configurée manuellement.

### Contextes et conversations

Les conversations sont persistantes SQLite, limitées à 20 derniers messages dans le contexte chat. Le mode non persistant ajoute les messages courants sans écriturer.

Références : `backend/app/main.py:1490+`, `backend/app/models.py:1-45`.

État : **opérationnel pour un historique court**. Le contexte de Conseil est tronqué à un nombre maximum configurable. La récupération générale de mémoire hors profil reste limitée.

### Raisonnement et orchestration

Le Conseil sélectionne jusqu’à trois spécialistes par mots-clés; il utilise des rôles logique sans outils. Les rôles peuvent appeler des fournisseurs configurés, mais aucune exécution locale ou mémoire automatique n’est autorisée.

État : **implémenté et testé avec substituts**, pas une orchestration autonome vérifiée avec les modèles externes.

Références : `backend/app/modules/council.py:1-180`, `backend/app/modules/council.py:180+`.

## 4. Mémoire et connaissances

### Mémoire historique

Deux stores coexistent :

- `memory_items` : mémoire simple historique.
- `griot_memories` : mémoire catégorisée, provenance, classification, expiration et audit.

Références : `backend/app/models.py:49+`, `backend/app/modules/griot.py:1+`.

État : persistance SQLite vérifiée par les tests. G.R.I.O.T. dispose de correction, dédoublonnage, conflits par clé et provenance. La synchronisation multiappareil est absente.

### Profil créateur

47 mémoires Netlify ont été trouvées dans les travaux précédents, toutes classées `declaration`. Elles sont persistantes et ne doivent pas être présentées comme des faits vérifiés indépendamment.

État : **opérationnel localement pour les questions de profil**, avec source HTTPS et date de consultation. Aucun contact personnel n’a été importé.

Références : `backend/app/modules/identity.py:199+`, `backend/app/modules/griot.py:95+`.

### Connaissances publiques

Wikipedia, Stack Exchange, GitHub, OpenAlex, Crossref et Perplexity sont intégrés selon la configuration. Ils sont opt-in pour les requêtes applicatives.

État : implémenté; disponibilité dépendante du réseau; aucun test live externe n’a été effectué pendant cet audit.

### Contradictions et obsolescence

G.R.I.O.T. détecte les clés identiques avec contenu différent et exclut les mémoires expirées du profil. Il n’existe pas d’approbation humaine automatique et durable des propositions de correction.

## 5. Voix et communication

### STT

Implémenté :

- API navigateur `SpeechRecognition`.
- Google Cloud Speech-to-Text WebSocket.
- Deepgram avec capture MediaRecorder.
- Local désactivé.

Références : `frontend/src/App.tsx:1781+`, `frontend/src/modules/fridayVoice.ts:1+`, `backend/app/modules/voice.py:89+`.

État : implémenté côté navigateur/cloud. Un essai physique antérieur a obtenu une mauvaise transcription française, puis une erreur TTS. Ces résultats ne validant pas le fonctionnement complet.

### TTS

Implémenté :

- synthèse navigateur;
- ElevenLabs;
- Google Cloud TTS;
- Cartesia.

Références : `frontend/src/App.tsx:1950+`, `backend/app/modules/voice.py:321+`.

État : implémenté mais non vérifié matériellement de bout en bout. Aucun moteur local installé.

### Conversation continue

Le frontend propose l’activation explicite, la reprise après synthèse et l’arrêt en quittant le chat ou masquant l’application.

État : implémenté; conversation successive, barge-in et sortie vocale ont besoin d’essais matériels réels.

## 6. Perception multimodale

### Images

JPEG, PNG et WebP jusqu’à 6 Mio sont acceptés, vérifiés par signature octet, hashés SHA-256 et transmis à Gemini sous forme base64.

État : implémenté et testé avec substituts; fournisseur et modèle restent conditionnés à la configuration.

Références : `backend/app/modules/perception.py:1+`, `backend/app/main.py:1376+`.

### Documents, vidéos, PDF, DOCX

- PDF/DOCX : abstraction ou sélection de fichiers présente côté bureau, mais aucun parseur installé côté traduction.
- Texte brut/TXT : import/export présent.
- Vidéo : aucune extraction vidéo ou analyse multimodale vérifiée. Le bureau peut ouvrir des fichiers ou lancer un lecteur, mais ne comprend pas leur contenu.

État : **absent pour extraction/analyse documentaire avancée**; **partiel pour import TXT**.

Références : `frontend/src/modules/TranslateModule.tsx:208+`, `backend/app/modules/capabilities.py:174+`.

## 7. Actions et contrôle de l’environnement

### Bureau

Desktop contient autorisations dossier/application, découverte des applications Windows, lancement via raccourci/exécutable, recherche locale limitée, ouverture de dossier/fichier, URL autorisée, lecture multimédia et contrôle des processus gérés.

État : implémenté. L’action close exige une confirmation séparée et expire après 120 secondes.

Références : `backend/app/modules/desktop.py:118+`, `backend/app/modules/desktop.py:791+`.

### Commandes

`subprocess.Popen(shell=False)` est utilisé pour lancer des exécutables déjà autorisés. Aucun terminal général ou shell arbitraire n’a été trouvé.

État : **action limitée et vérifiée par architecture**, pas exécution de commandes arbitraires.

### Navigateur et internet

Le backend peut ouvrir une URL dans le navigateur Windows. La recherche internet existe via Knowledge Network avec opt-in. Aucun contrôle DOM/onglets/interaction page vérifié n’a été trouvé.

État : navigation externe limitée; contrôle navigateur avancé absent.

### Musique

Une bibliothèque/front-end MusicModule existe. Il dépend principalement des fichiers locaux et des événements navigateur.

État : implémenté côté interface; lecture système réelle dépendante du matériel et non vérifiée.

### Traduction

TXT et traduction via modèle/provider sont implémentés. PDF/DOCX, voix et analyse bilingue sont absents.

### Services externes

Calendrier Google/Microsoft, e-mail Resend et météo sont préparés ou implémentés avec configurations externes. État principalement **partiel** tant que les identifiants ne sont pas testés.

## 8. Inventaire des modules

### Backend logique

| Module | Mission | État | Preuves/limites |
|---|---|---|---|
| CORE/main | Routage API et orchestration | Opérationnel local | Tests 190 |
| AI Router | 11 fournisseurs, fallback, métriques | Partiel live | Aucun fournisseur externe vérifié dans cet audit |
| Identity | Personnalité et profil créateur | Opérationnel vérifié | Réponses locales testées |
| G.R.I.O.T. | Mémoire persistante/sourcée | Opérationnel | SQLite, tests, sans chiffrement au repos |
| SENTINEL | Arrêt, catégories, blocage | Opérationnel vérifié | Tests d’arrêt/persistance |
| GUARDIAN | Surveillance anomalie/idempotence | Implémenté/testé | En mémoire, dépend du processus |
| Recovery | Annulation/reprise | Opérationnel/testé | Mémoire processus |
| Council | Analyse spécialisée logique | Implémenté | Fournisseurs externes/non outils |
| Strategy | Analyse persistante | Partiel | Dépend du fournisseur |
| Desktop | Contrôle bureau autorisé | Implémenté | Windows uniquement |
| Voice | STT/TTS multi-fournisseurs | Partiel matériel | Tests physiques incomplets |
| Perception | Images 6 Mio | Implémenté | Seulement JPEG/PNG/WebP |
| Knowledge | Recherche publique | Implémenté opt-in | Services tiers |
| Weather | Prévisions/alertes | Implémenté | HTTP tiers |
| Scheduler | Rappels | Implémenté | Processus backend |
| Calendar | Google/Microsoft | Partiel | OAuth/configuration |
| Email | Resend | Préparé | Désactivé sans clés |
| Translation | Texte | Implémenté | PDF/DOCX absents |
| Games | Chess/Dames/4 en ligne/TicTacToe | Opérationnel | Tests backend |
| Game progress/quality | Difficulté et statistiques | Implémenté | Tests |

### Frontend

Les pages principales sont Accueil, Conversations, Organisation, Intelligence, Stratégie, Jeux, Mémoire, Voix, Récupération, Environnement, Music, Translate, Desktop, Sentinel/Aegis, Cyber, World Scout, Centre de contrôle et Paramètres.

Cyber, World Scout et Sentinel/Aegis sont affichés comme non disponibles sauf l’implémentation Sentinel réelle dans Paramètres/Centre.

Référence : `frontend/src/App.tsx:2864+`, `frontend/src/App.tsx:4006+`.

## 9. Interface utilisateur

### Architecture

React 19, TypeScript, Vite, Three.js, Lucide. L’application est principalement monolithique dans `App.tsx`, complétée par des modules isolés pour Music, Translation, Desktop, Voice, Council et Recovery.

### Forces

- Visualisation 3D adaptative avec repli CSS.
- Adaptation basse qualité selon FPS/mémoire.
- Mode mobile/tablette/desktop.
- Respect de `prefers-reduced-motion`.
- Interface de jeux et pages spécialisées.

### Risques UX

- `App.tsx` très volumineux, difficile à maintenir.
- Plusieurs modules visibles mais non disponibles.
- Aucun test frontend automatisé.
- Longs messages dépendent du comportement CSS/DOM sans test.
- Pages bureau, musique, traduction ont leurs propres CSS/modules et peuvent diverger.
- Le zoom et les tailles ont été corrigés antérieurement, mais aucun test responsive automatisé n’est livré.

Références : `frontend/src/App.tsx:1+`, `frontend/src/components/AtlasHologram.tsx:1+`, `frontend/src/modules/shieldNetwork.ts:1+`.

## 10. Infrastructure

### Centralisation

- Backend FastAPI local sur `127.0.0.1:8000`.
- Frontend Vite sur `127.0.0.1:5173`.
- SQLite locale.
- Sessions mémoire du backend.
- Services fournisseurs externes.
- Bureau local Windows.
- Voix navigateur/local/cloud.

### Disponibilité multiappareil

- Si le PC principal est éteint : **non disponible**.
- Depuis un autre ordinateur : **non**, sans hébergement/reverse proxy/autres mécanismes non présents.
- Depuis un téléphone : **non**, sans exposer ou déployer un backend central autorisé.
- Synchronisation des appareils : absente.
- Backend central distant : absent.
- Sauvegarde/restauration automatique : absente.

### Pannes

- Internet : chat cloud et recherche indisponibles; jeux, mémoire locale et certaines fonctions restent théoriquement disponibles selon backend.
- Backend : frontend dégrade visuellement mais ne peut pas fournir les API.
- Fournisseur IA : fallback automatique possible selon configuration; sinon erreur explicite.
- Base SQLite : migration échec déclenche arrêt SENTINEL; aucune restauration automatique.
- DNS/TLS : dépendances externes non résilientes au-delà des fallbacks fournisseur.

## 11. Sécurité

### Présent

- API loopback uniquement.
- Sessions HttpOnly/SameSite Strict.
- PBKDF2-SHA256, minimum 12 caractères et limitation des connexions.
- Origine frontend limitée.
- SENTINEL avec catégories, arrêt persistant et blocage des formulations de contournement.
- GUARDIAN in-process avec seuil d’anomalies et idempotence mutative.
- Permissions bureau dossier/application.
- Confirmation close 120 secondes.
- Réponses profil local sans fournisseur.
- Redaction des secrets dans les événements.
- Repositories d’adaptateurs externes sans clés frontend.

Références : `backend/app/auth.py:1+`, `backend/app/main.py:281+`, `backend/app/sentinel.py:1+`, `backend/app/modules/guardian.py:1+`, `backend/app/modules/desktop.py:791+`.

### Limites

- Pas de chiffrement SQLite au repos.
- Pas de MFA/RBAC multiutilisateur.
- Pas de chaîne cryptographique append-only des journaux.
- GUARDIAN est dans le même processus que le CORE et Sentinel.
- Idempotence limitée à 5 minutes en mémoire.
- Pas de budget central persistant.
- Pas de sandbox réseau pour les agents.
- Pas de sauvegarde/restauration vérifiée.
- Sessions uniquement mémoire; redémarrage révoque les sessions.
- La reconnaissance vocale seule ne confirme pas l’identité humaine.
- Aucun accès système distant, mais bureau local reste sensible.

## 12. Qualité et tests

### Résultat exact de l’audit

- Backend : 190 réussis, 0 échoué, 0 ignoré.
- Backend nouveaux tests de sécurité/adversariaux : inclus dans les 190.
- Frontend : aucun runner de test configuré.
- Frontend lint/build : non exécutés pendant cet audit read-only; les résultats antérieurs ne sont pas considérés comme issus de cette séance.
- Fournisseurs IA live : non testés sans accès propriétaire.
- Voix physique : non validée; essais antérieurs incomplets.
- Migration/corruption SQLite : tests unitaires persistants existants, aucune corruption réelle exécutée.
- Intégration externe : aucune attaque ou appel tiers réel.

### Dette technique

- `App.tsx` monolithique.
- Peu de test frontend.
- Modules nommés Aegis/Cyber/World Scout non disponibles malgré navigation.
- Moteurs locaux STT/TTS non installés.
- GUARDIAN et idempotence ont été ajoutés récemment sans chaîne persistante.
- Sauvegarde/restauration non automatisée.
- Gouvernance multiappareil absente.
