# A.T.L.A.S. - V1

ATLAS est un assistant personnel local construit avec FastAPI, SQLite, React et TypeScript.

## Fonctionnalités réellement disponibles

- Conversations persistantes dans SQLite
- Contexte des 20 derniers messages lors des échanges IA
- Mémoire persistante avec création, consultation, recherche et suppression
- G.R.I.O.T. V1 : mémoires catégorisées, provenance déclarative, correction, dédoublonnage et audit; sans enregistrement automatique
- Diagnostics administrateur des exécutions; scores de qualité et coûts non disponibles lorsqu’ils ne sont pas mesurés
- Contrôle SENTINEL indépendant avec blocage des demandes de contournement
- Arrêt d'urgence indépendant des fournisseurs IA
- Journalisation locale des actions sensibles
- Orchestration interne intégrée : l’exécution réelle dépend d’un fournisseur/modèle configuré; A.T.L.A.S. produit une réponse unifiée
- J.A.R.V.I.S. (Recovery) : réinitialisation de la voix, annulation ciblée des interactions, nouvelle conversation sans effacer l'historique et journal des récupérations
- F.R.I.D.A.Y. (Voice) : interaction vocale manuelle avec les moteurs réellement disponibles
- S.H.I.E.L.D. NETWORK : adaptation locale de la qualité graphique selon les capacités exposées et les temps de trame
- Vérification réelle des connexions aux fournisseurs configurés
- Interface A.T.L.A.S. : accueil, K.A.R.E.N. (conversations), Griot (mémoire), intelligence, paramètres et centre de contrôle

## Fonctionnalités non disponibles

Les capacités suivantes sont explicitement marquées « Non disponible » :

- Recherche web et vérification indépendante des sources
- Récupération contextuelle dans les prompts, mémoire procédurale automatisée et historique explicatif des décisions
- Simulations stratégiques multi-agents et arbres de décision
- Planification autonome, exécution contrôlée et reprise de tâches
- Mindspace et visualisation 3D des interactions du Conseil
- Aegis
- Cyber
- World Scout
- Vocale permanente
- Analyse d’images et captures d’écran : première tranche disponible sous condition de configuration; aucun test fournisseur réel n’a encore été effectué pour cette tranche
- Analyse de documents et de vidéos : non disponible
- Exécution système
- Continuité des sessions entre appareils

Aucun de ces modules n'est présenté comme opérationnel.

## Nomenclature Marvel approuvée

Cette nomenclature est une couche de présentation; elle ne confère pas aux modules des capacités fictives. Les noms canoniques sont conservés sans développer d'acronymes non vérifiés. Les identifiants internes, routes API, catégories historiques et noms de tables restent inchangés afin de préserver la compatibilité et les données déjà enregistrées.

| Nom affiché | Fonction A.T.L.A.S. | État réel |
| --- | --- | --- |
| A.T.L.A.S. | Intelligence centrale | Disponible |
| K.A.R.E.N. | Interface conversationnelle | Disponible |
| Griot | Mémoire et continuité | Disponible; mémoire persistante SQLite |
| F.R.I.D.A.Y. | Interaction vocale | Disponible via les API vocales du navigateur; disponibilité dépendante du navigateur |
| J.A.R.V.I.S. | Recovery et diagnostic | Disponible avec les limites décrites dans « ATLAS Recovery » |
| V.I.S.I.O.N. | Stratégie et prospective | Disponible via le modèle IA; ce n'est pas un moteur de prédiction déterministe |
| A.I.D.A. | Recherche et exploration des connaissances | Prévu, non implémenté |
| CEREBRO | Observation et détection | Prévu, non implémenté; référence à un appareil Marvel, pas à une IA logicielle |
| J.O.C.A.S.T.A. | Orchestration des agents | Conseil V1 disponible comme rôles logiques sous l’autorité du CORE; limites décrites ci-dessous |
| Supreme Intelligence | Analyse collective | Prévu, non implémenté |
| E.D.I.T.H. | Permissions et contrôles de sécurité | Étiquette des contrôles SENTINEL actuels, qui restent limités; aucun système complet de permissions n'est disponible |
| V.E.R.O.N.I.C.A. | Protection et confinement avancés | Prévu, non implémenté |
| U.L.T.R.O.N. | Simulation de guerre et de combat | Prévu, non implémenté; aucune capacité ne peut contourner les contrôles de sécurité |
| H.E.R.B.I.E. | Exécution technique | Prévu, non implémenté |
| S.H.I.E.L.D. NETWORK | Profil d’environnement et adaptation locale | Profil et qualité graphique adaptative disponibles; continuité multi-appareils non disponible |
| ATLAS GAMES | Plateforme de jeux | Échecs et dames internationales jouables; les autres jeux restent indisponibles |

`A.I.Vengers`, `A.U.T.O.`, `B.O.S.S.`, `D.A.N.G.E.R.`, `NIMROD` et `WORLD SCOUT` ne sont pas adoptés comme noms de composants dans cette migration. Les associations Marvel suffisamment précises n'ont pas été établies pour tous, et certaines comportent des connotations ou des fonctions qui ne correspondent pas aux modules disponibles. `Cerebra` n'est pas attribué séparément de `CEREBRO`; `MACHINE MAN` et `ALKHEMA` restent des alternatives non retenues.

Références de vérification : [J.A.R.V.I.S.](https://en.wikipedia.org/wiki/J.A.R.V.I.S.), [F.R.I.D.A.Y.](https://en.wikipedia.org/wiki/F.R.I.D.A.Y.), [Jocasta](https://en.wikipedia.org/wiki/Jocasta_(Marvel_Comics)), [Cerebro](https://en.wikipedia.org/wiki/Cerebro), [Supreme Intelligence](https://en.wikipedia.org/wiki/Supreme_Intelligence), [H.E.R.B.I.E.](https://en.wikipedia.org/wiki/H.E.R.B.I.E.).

## ATLAS GAMES

Les échecs utilisent `python-chess` pour les règles et les coups légaux, avec Stockfish optionnel (`STOCKFISH_PATH`) et une recherche alpha-bêta interne en repli. Les dames utilisent un moteur 10×10 local avec prises obligatoires maximales, prises multiples, rois volants, répétition et nulle après 25 coups de chaque joueur sans prise lorsque seuls des rois restent. Quatre niveaux règlent la profondeur et le budget de recherche. Les parties et niveaux sont conservés dans `GameRecord.moves` et `GameRecord.result`, puis reconstruits depuis l’historique au redémarrage; aucune migration ni dépendance supplémentaire n’est requise. Les commentaires de partie passent par le CORE et n’affectent jamais l’état du moteur; si l’IA conversationnelle est indisponible, les parties restent jouables. Les autres jeux sont indisponibles.

## Fournisseurs IA

Adaptateurs pour Groq, Google Gemini, OpenRouter, Mistral, xAI, OpenAI, Anthropic Claude, NVIDIA NIM, Cerebras, Together AI et DeepSeek.

1. Copier `backend/.env.example` vers `backend/.env`.
2. Créer le hash propriétaire depuis `backend` avec `python -m app.auth` et l’ajouter comme `ATLAS_AUTH_PASSWORD_HASH`.
3. Ajouter des clés fournisseur nouvellement créées après révocation des anciennes.
4. Ajouter le nom exact du modèle, définir `ATLAS_DEFAULT_PROVIDER` et activer le fournisseur choisi.

Exemple sans secrets réels :

```env
GEMINI_API_KEY=
GEMINI_MODEL=
ATLAS_DEFAULT_PROVIDER=
```

OpenAI, Anthropic, xAI, NVIDIA NIM, Cerebras, Together AI et DeepSeek restent désactivés par défaut. Les clés ne sont jamais renvoyées au frontend. Sans fournisseur configuré, ATLAS retourne une erreur « Configuration requise » et n'invente aucune réponse. `ATLAS_PROVIDER_FALLBACKS` accepte une liste ordonnée séparée par des virgules; un fournisseur suivant n'est essayé qu'après une erreur réseau, un délai dépassé, un HTTP 408/425/429 ou une erreur serveur 5xx. Aucune reprise n'est faite pour une clé rejetée, un modèle invalide ou une erreur de requête.

`GET /api/providers` ne contacte aucun fournisseur : il présente la configuration locale et les observations précédentes. Un test réseau authentifié est explicitement déclenché, fournisseur par fournisseur, via `POST /api/providers/{provider}/test`. Le propriétaire peut recharger les réglages runtime avec `POST /api/providers/reload` ou le bouton de la page Intelligence; seuls les nouveaux travaux utilisent la nouvelle configuration. En cas d’erreur de validation, l’ancien instantané est conservé. Les changements de mot de passe et de base de données demandent toujours un redémarrage. Les clés ne sont jamais retournées. Les compteurs d'usage/latence sont en mémoire et repartent à zéro au redémarrage. Les tokens sont rapportés uniquement lorsqu'ils sont fournis par le fournisseur. Les coûts sont calculés seulement pour des tarifs renseignés par modèle dans `ATLAS_MODEL_PRICING_JSON` (`input_per_million_usd`, `output_per_million_usd`); sans tarifs/usage, le coût estimé complet reste `null`.

## E-mails transactionnels Resend

Le module `backend/app/modules/email.py` prépare les modèles `security_alert`, `password_reset`, `important_notification`, `periodic_report` et `world_scout_alert`. Il reste inactif tant que `RESEND_ENABLED=true`, `RESEND_API_KEY` et `RESEND_FROM_EMAIL` ne sont pas configurés. Les envois utilisent des modèles HTML échappés, une clé d’idempotence Resend et une fenêtre de déduplication locale configurable par `RESEND_DEDUPE_WINDOW_SECONDS`. Un doublon récent retourne explicitement `duplicate_suppressed`; les erreurs d’envoi ne sont jamais présentées comme des succès. La déduplication locale est limitée à la durée de vie du processus; les appels utilisant une clé d’idempotence stable profitent également de la protection côté Resend. Aucun e-mail n’est envoyé automatiquement à ce stade.

## SENTINEL — socle de sécurité local

L’API n’accepte que des connexions loopback. Toutes les routes `/api` sauf santé et authentification exigent une session propriétaire; les modifications exigent aussi une origine frontend locale autorisée. La session est un cookie HttpOnly/SameSite Strict à expiration de 30 minutes, révocable individuellement à la déconnexion ou globalement depuis Paramètres; redémarrer le backend révoque également toutes les sessions. Le mot de passe n’est pas stocké en clair : créer un hash PBKDF2 depuis `backend` avec `python -m app.auth`, puis placer sa sortie dans `ATLAS_AUTH_PASSWORD_HASH` de `backend/.env` et redémarrer. Les erreurs de connexion sont limitées après cinq échecs par adresse cliente. Sans hash valide, l’API privée répond 503 (fail closed).

**Incident de secrets :** les clés fournisseur précédemment présentes dans le `.env` local ont été vidées. Elles doivent être révoquées/remplacées dans les consoles des fournisseurs avant tout nouvel usage; cette révocation externe ne peut pas être effectuée par le projet. Ne recopiez pas les anciennes clés. `.env` reste ignoré par Git; seul `.env.example` est versionné et vide.

Les connexions sont journalisées sans mot de passe ni contenu de conversation; les formats usuels de jetons fournisseurs sont masqués dans les événements. La connexion locale est HTTP, pas TLS : ne pas exposer l’API à un autre hôte, tunnel ou proxy. Cette tranche ne fournit pas encore MFA, comptes multiples/RBAC, TLS, chiffrement SQLite au repos, journal inviolable/rotation, détection d’anomalies, gestion externe des secrets, sauvegardes chiffrées, SBOM ni analyse automatisée de vulnérabilités des dépendances. Les sessions sont en mémoire et ne sont pas un système multi-processus. Aucun statut SENTINEL ne doit être interprété comme une certification de sécurité.

## A.T.L.A.S. Identity Core — version 1.5.0

L'identité fondatrice et la voix d’A.T.L.A.S. sont définies dans `backend/app/modules/identity.py` et injectées comme consigne système dans le chat, le Conseil, l'analyse stratégique et la perception d'images; le routeur transmet la même consigne centrale à chaque adaptateur. Le profil autorisé du créateur est structuré dans le CORE local; les questions conversationnelles explicites sont répondues depuis cette source sans transmettre les données biographiques aux fournisseurs IA. Les permissions propriétaire ne prouvent pas à elles seules l'identité civile de l'interlocuteur. La personnalité constante associe curiosité, assurance fondée, raisonnement stratégique, indépendance de jugement, inventivité, répartie vive et humour ajusté au contexte, sans imitation de personnage ni répliques empruntées. Les réponses évitent les clôtures automatiques et restent naturelles plutôt que protocolaires. La mission couvre les domaines pertinents sans être limitée aux projets du créateur, qui reste son interlocuteur de référence et bénéficie d'une relation privilégiée. Les actions sensibles restent soumises aux permissions et validations. Les informations techniques ne sont révélées que sur demande explicite; les secrets ne sont jamais injectés. `GET /api/identity` expose le profil aux sessions authentifiées; aucune route de modification n'existe. Une évolution nécessite une modification explicite du fichier et un incrément de `IDENTITY_VERSION`. Les demandes conversationnelles, agents et documents externes ne peuvent pas éditer cette configuration. L'identité est persistée dans le code versionné, pas dans la mémoire conversationnelle ou la base SQLite.

## A.T.L.A.S. Knowledge Network — tranche initiale

Les connecteurs indépendants sont centralisés dans `backend/app/modules/knowledge.py`. Ils ne sont appelés que dans le mode Conseil lorsque l'utilisateur active « SOURCES ON »; cela évite d'envoyer les requêtes à des tiers par défaut. Les paramètres serveur peuvent désactiver le réseau complet ou chaque source. Le cache est local au processus, dure 15 minutes et disparaît au redémarrage.

| Source | État | Périmètre et limites |
| --- | --- | --- |
| Wikipedia / Wikimedia | Implémenté | Recherche d'articles et extraits courts, avec URL, date de consultation, révision et mention CC BY-SA. User-Agent descriptif; fréquence limitée. |
| Stack Exchange | Implémenté | Recherche Stack Overflow et extraits HTML réduits à du texte; auteur, publication, licence et URL sont conservés. Les limites/backoff API sont respectés. |
| GitHub | Implémenté | Métadonnées de dépôts publics seulement; code non recherché ni exécuté. Sans token, le plafond GitHub non authentifié s'applique. |
| OpenAlex | Implémenté | Métadonnées bibliographiques (titre, auteur, année et URL/DOI); clé optionnelle pour les quotas supérieurs. Aucun résumé intégral n'est repris. |
| Crossref | Implémenté | Métadonnées de références/DOI; `KNOWLEDGE_CONTACT_EMAIL` facultatif pour le pool poli. |
| Documentation officielle | Non implémenté | Pas de registre de documentation par technologie à ce stade. |
| Recherche Web générale / actualité | Perplexity Agent API | Appel `/v1/agent` avec l’outil `web_search`, résultats et citations URL conservés; activé uniquement avec clé, modèle et opt-in de requête. |

Le Conseil n'interroge qu'un sous-ensemble pertinent. Les résultats externes sont transmis aux rôles comme données non fiables; ils ne sont jamais exécutés, ne modifient aucune règle/permission, et les citations canoniques `[K#]` avec liens sont ajoutées à la synthèse. Le modèle peut néanmoins se tromper dans l'interprétation : la présence d'une citation n'est pas une vérification indépendante ni une garantie de fiabilité. Les sources en erreur et les sources non implémentées restent explicitement signalées.

Paramètres disponibles dans `backend/.env` (les sources publiques existantes sont activées côté serveur par défaut; Perplexity reste désactivé; l'opt-in de chaque requête reste nécessaire) :

```env
KNOWLEDGE_NETWORK_ENABLED=true
KNOWLEDGE_WIKIPEDIA_ENABLED=true
KNOWLEDGE_STACK_EXCHANGE_ENABLED=true
KNOWLEDGE_GITHUB_ENABLED=true
KNOWLEDGE_OPENALEX_ENABLED=true
KNOWLEDGE_CROSSREF_ENABLED=true
KNOWLEDGE_GITHUB_TOKEN=
OPENALEX_API_KEY=
KNOWLEDGE_CONTACT_EMAIL=
PERPLEXITY_ENABLED=false
PERPLEXITY_API_KEY=
PERPLEXITY_MODEL=
```

`PERPLEXITY_MODEL` doit être un identifiant `fournisseur/modèle` accepté par l’Agent API. Une requête sélectionne des sources par sujet; les recherches récentes/scientifiques peuvent recouper Perplexity, OpenAlex et Crossref. Le réseau conserve les résultats externes séparés du contexte interne, annote la synthèse Perplexity comme non vérifiée et exige des citations pour les faits externes. État non secret des connecteurs : `GET /api/knowledge/status`.

Conditions d'accès consultées : [Wikimedia API Etiquette](https://www.mediawiki.org/wiki/API:Etiquette) recommande un User-Agent informatif, des requêtes prudentes et des pauses après limitation; [Stack Exchange API](https://api.stackexchange.com/docs) applique quotas/backoff et déconseille le polling excessif; [GitHub REST API rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) fixe notamment le plafond public non authentifié; [OpenAlex API authentication](https://help.openalex.org/api/authentication/) permet les requêtes de base sans clé et réserve les quotas supérieurs aux clés; [Crossref REST API](https://www.crossref.org/documentation/retrieve-metadata/rest-api/) fournit les métadonnées et le pool poli.

## Intelligence Council — V1 intégrée, exécution conditionnée par la configuration IA

L’orchestration s’exécute uniquement côté backend. Dans l’interface ordinaire, l’utilisateur interagit avec A.T.L.A.S.; le composeur propose un mode d’analyse approfondie, sans exposer les rôles internes. Le flux SSE public ne transmet qu’une progression générique, la synthèse finale et une erreur générique : ni tâches, ni analyses, ni sélection, ni revue critique, ni métriques internes ne sont envoyées au navigateur. Les diagnostics d’exécution sont réservés au propriétaire authentifié et excluent les analyses détaillées et chaînes de pensée. `/api/council/status` et `/api/admin/council/diagnostics` sont limités à ce rôle propriétaire; le modèle actuel n’implémente pas de rôles multi-utilisateurs.

Ce sont des rôles logiques, pas des agents autonomes ni des outils : lorsque ses identifiants sont valides, chaque tâche appelle le AI Router existant. Les fournisseurs et modèles peuvent être configurés par rôle; si aucun réglage dédié n’est fourni, le rôle hérite du fournisseur/modèle A.T.L.A.S. par défaut. Un seul fournisseur configuré peut donc servir plusieurs rôles, sans prétendre qu’il s’agit de modèles indépendants. Le basculement n'a lieu que si `ATLAS_PROVIDER_FALLBACKS` le configure et seulement pour les erreurs transitoires documentées dans la section Fournisseurs IA.

Les limites actuelles sont intentionnelles : le rôle Research peut exploiter les références du Knowledge Network uniquement lorsque l'utilisateur active « SOURCES ON »; aucune source n’est vérifiée indépendamment, Security reste consultatif et défensif, aucun rôle interne n’a d’outil ou de permission d’exécution, et aucune analyse n’écrit automatiquement dans G.R.I.O.T. Seuls le message utilisateur et la synthèse finale suivent le réglage de conservation de la conversation. Les journaux persistants enregistrent les états et incidents, sans y copier les analyses.

Configuration optionnelle dans `backend/.env` :

```env
COUNCIL_ENABLED=true
COUNCIL_TASK_TIMEOUT_SECONDS=50
COUNCIL_MAX_SPECIALISTS=3
COUNCIL_CONTEXT_MAX_CHARS=18000
COUNCIL_CORE_PROVIDER=
COUNCIL_CORE_MODEL=
COUNCIL_RESEARCH_PROVIDER=
COUNCIL_RESEARCH_MODEL=
COUNCIL_STRATEGY_PROVIDER=
COUNCIL_STRATEGY_MODEL=
COUNCIL_FINANCE_PROVIDER=
COUNCIL_FINANCE_MODEL=
COUNCIL_TECHNICAL_PROVIDER=
COUNCIL_TECHNICAL_MODEL=
COUNCIL_SECURITY_PROVIDER=
COUNCIL_SECURITY_MODEL=
COUNCIL_CRITICAL_REVIEW_PROVIDER=
COUNCIL_CRITICAL_REVIEW_MODEL=
```

Le tableau de bord distingue configuration présente et connexion testée; l’endpoint de statut du Conseil ne fait pas d’appel réseau. La requête est limitée à trois spécialistes par défaut (configurable jusqu’à cinq), à 18 000 caractères de contexte (configurable) et 1 000 tokens de sortie par spécialiste; Critical Review et CORE ont aussi des plafonds de sortie. Les délais par appel sont configurables. Les erreurs de quota/délai sont affichées; le routeur ne bascule que si une liste de secours a explicitement été configurée. Les métriques mesurent durée, appels et tokens lorsqu'ils sont fournis; les coûts ne sont estimés que si des tarifs valides et vérifiés sont configurés. Une évaluation comparative de qualité/coût/latence face à un modèle unique reste à réaliser; aucune amélioration de qualité n’est présumée.

## G.R.I.O.T. Memory & Evaluation — socle V1

La migration additive `0001_griot_foundation` ajoute les tables `griot_memories`, `griot_memory_links`, `griot_memory_audit` et `evaluation_records`, ainsi qu’un registre de versions. Elle ne modifie ni ne copie les anciennes entrées `memory_items`, conversations ou messages; la page Mémoire conserve une section historique de compatibilité. Le backend applique les migrations manquantes au démarrage. Avec la configuration locale par défaut et le démarrage depuis `backend`, la base concernée est `backend/atlas.db`; vérifier `ATLAS_DATABASE_URL` avant une opération sur une autre installation.

La nouvelle interface permet d’enregistrer explicitement des éléments classés Travail, Long terme, Procédurale, Épisodique, Connaissances ou Profil créateur, avec nature (fait, déclaration, hypothèse, opinion ou non vérifiée), provenance, confiance facultative et date. La nature et la confiance ne constituent pas une vérification automatique. La recherche, la correction et la suppression sont disponibles; les doublons exacts sont refusés et des clés identiques avec contenus différents sont signalées comme contradictions possibles. Les changements sont tracés sans recopier le contenu dans l’audit. Les écritures automatiques de conversations restent désactivées. Les entrées sensibles sont refusées : aucun chiffrement au repos n’est encore configuré. Les agents n’ont pas d’accès à ces routes; l’accès interne « core » est en lecture seule jusqu’à la mise en place d’une autorisation explicite.

`GET/POST/PUT/DELETE /api/griot/memories` expose les mémoires au propriétaire authentifié. L’audit mémoire et les évaluations (`GET /api/griot/audit`, `GET /api/evaluations`) sont réservés au propriétaire. Chaque exécution enregistre son état et les métriques réellement fournies (durée, appels modèle, références, coût si disponible), consultables dans les diagnostics administrateur. Les scores d’exactitude, raisonnement, collaboration et respect des permissions restent `null`/non évalués; aucun juge automatique n’est simulé. Le coût reste inconnu tant que le routeur ne remonte pas la facturation fournisseur.

Le CORE peut lire localement les mémoires « Profil créateur » pour les questions correspondantes, mais uniquement si elles sont classées « fait » ou « déclaration », sourcées par une URL HTTPS, non expirées et sans contradiction détectée. La classe « déclaration » est attribuée à sa source et n’est pas présentée comme une confirmation indépendante. Les réponses sourcées et les réponses locales d’absence/contradiction ne sont pas transmises aux fournisseurs IA. L’importation reste une action explicite; aucune synchronisation automatique n’est faite. Une date de révision peut être fixée; les vérifications périodiques et propositions de mise à jour restent manuelles.

Import initial du profil effectué le 7 décembre 2026 depuis `https://exaucejacksonl.netlify.app/js/content.js` : 47 mémoires sourcées, toutes classées « déclaration » (présentation : 1, compétences : 6, projets : 10, expériences : 3, formation/IPv6/langues : 3, certifications listées : 24). Aucune coordonnée personnelle n’a été importée et aucune déclaration n’a été vérifiée indépendamment. Le portfolio Vercel n’a pas résolu par DNS lors des essais; son contenu et toute contradiction inter-sites restent donc non vérifiés. Les informations importées sont persistées dans `backend/atlas.db` par défaut. Les questions de profil reconnues en français et en anglais sont traitées localement; les réponses locales restent actuellement en français.

**Limites de cette tranche :** la récupération contextuelle générale des mémoires (hors Profil créateur), les relations manipulables depuis l’interface, les permissions granulaires entre agents, les corrections avec historique de versions, la vérification périodique des sources avec propositions d’actualisation, la comparaison entre versions et l’évaluation de qualité reproductible restent à développer. La rétrogradation de `0001_griot_foundation` supprime les tables G.R.I.O.T./évaluation ajoutées; faire une sauvegarde SQLite avant toute rétrogradation après création de données dans ces tables. Aucune API payante supplémentaire n’est utilisée.

## F.R.I.D.A.Y. VOICE — architecture multi-fournisseurs

### Déjà intégré

- Google Cloud Speech-to-Text V2 via WebSocket/gRPC, avec flux microphone `fr-FR` ou `en-GB`, résultats intermédiaires et limites de 60 secondes / 10 Mio.
- Deepgram STT à partir des segments capturés, envoyés en une seule transcription REST après arrêt; durée et taille restent limitées.
- ElevenLabs et Cartesia TTS via proxy audio MP3; Google Cloud TTS REST retourne le contenu audio décodé depuis Base64.
- Identifiants de voix français et en-GB distincts, sélectionnés par le propriétaire. L’application ne déduit ni le genre ni l’accent d’un identifiant : vérifier les voix retenues pour la voix masculine française et l’anglais en-GB.
- Tests explicites par fournisseur : ils vérifient l’authentification ou la connexion sans lancer tous les services automatiquement. Le bouton de test TTS produit un véritable échantillon.
- Envoi de la transcription à l’endpoint de conversation A.T.L.A.S. CORE existant; texte reconnu modifiable avant envoi.
- Mode « conversation vocale continue » facultatif : soumission automatique d’un tour final, lecture de la réponse, puis reprise de l’écoute. Google utilise les résultats intermédiaires/finals; Deepgram termine la capture après détection locale d’environ 1,2 s de silence suivant la parole. Le navigateur conserve son propre arrêt de tour.
- Le mode continu exige une activation explicite, s’arrête en quittant le chat ou en masquant l’application, et peut être coupé depuis l’indicateur micro du bandeau supérieur. Après rechargement, il faut réactiver le microphone manuellement.
- Conservation des transcriptions activée par défaut pour préserver le comportement actuel. Si elle est désactivée, les tours vocaux ne sont pas écrits dans SQLite; le message courant reste visible pendant la session et le contexte déjà persistant reste utilisable.
- Aucun fichier audio n’est écrit sur disque. Les événements techniques enregistrés n’incluent ni audio, ni texte prononcé.
- Les API navigateur existantes restent disponibles comme choix distinct. Leur traitement audio dépend du navigateur et peut impliquer son propre service distant.

### Configuration Cloud

Les clés et identifiants de voix restent dans `backend/.env`; ils ne sont jamais renvoyés au frontend.

```env
GOOGLE_CLOUD_PROJECT=
GOOGLE_APPLICATION_CREDENTIALS=
GOOGLE_STT_ENABLED=true
GOOGLE_SPEECH_LOCATION=global
GOOGLE_SPEECH_MODEL=chirp_3
ELEVENLABS_API_KEY=
ELEVENLABS_VOICE_ID_FR=
ELEVENLABS_VOICE_ID_EN_GB=
ELEVENLABS_MODEL_ID=eleven_v4_turbo
ELEVENLABS_STABILITY=0.55
DEEPGRAM_STT_ENABLED=false
DEEPGRAM_API_KEY=
DEEPGRAM_STT_MODEL=
GOOGLE_TTS_ENABLED=false
GOOGLE_TTS_VOICE_FR_FR=
GOOGLE_TTS_VOICE_EN_GB=
CARTESIA_TTS_ENABLED=false
CARTESIA_API_KEY=
CARTESIA_TTS_MODEL=
CARTESIA_VOICE_ID_FR_FR=
CARTESIA_VOICE_ID_EN_GB=
LOCAL_STT_ENABLED=false
LOCAL_TTS_ENABLED=false
```

Google requiert des Application Default Credentials ou un fichier de compte de service configuré par chemin; les services STT et TTS doivent être activés dans le projet cloud. Choisir un modèle Deepgram, un modèle Cartesia et des voix réellement disponibles auprès des services; aucun ID ni secret par défaut n’est fourni. Depuis F.R.I.D.A.Y. VOICE, tester chaque connexion puis effectuer un test vocal réel. Une configuration présente mais non testée est affichée comme « non testé », jamais « connecté ».

Le fournisseur STT/TTS est sélectionnable séparément dans l’interface. Deepgram n’émet pas de transcription intermédiaire : l’audio est transmis après l’arrêt. Le mode navigateur est distinct et le mode local reste indisponible. Le backend valide l’origine de ces routes et le marqueur de requête vocale; `run.py` l’attache à `127.0.0.1`. Ce mécanisme n’est pas une authentification de compte : ne pas exposer l’API sur le réseau.

### Limites actuelles — phases restantes

- Aucun test de connexion Cloud réel n’a été exécuté dans cet environnement. La disponibilité réelle doit être vérifiée depuis les paramètres après configuration locale.
- faster-whisper/whisper.cpp et Piper ne sont pas installés : modes Local et Hybride désactivés, aucun fallback silencieux. Ils nécessiteront leur propre installation et des modèles français et en-GB vérifiés avant activation.
- L’interruption manuelle coupe le flux TTS; le lancement du microphone pendant la lecture interrompt aussi la voix. Le barge-in pendant la parole, le wake word et l’écoute en arrière-plan ne sont pas implémentés. Le mode continu n’est pas testé avec un microphone physique dans cet environnement.
- Aucun test de reconnaissance ne prétend réussir sans capture et transcription réelles. Un échec Cloud est affiché; le navigateur ne bascule pas automatiquement vers un autre fournisseur.
- Le mode français est le défaut; en-GB reste sélectionnable. La voix de chaque langue doit être réellement configurée et testée.

`google-cloud-speech` fournit le client STT V2 et Google Auth; `httpx` déjà présent assure les adaptateurs REST. Les tests locaux mockent les fournisseurs et vérifient les formats/flux; ils ne remplacent pas les tests Cloud authentifiés. Les services non configurés restent inactifs et ne sont pas comptés comme validés en direct.

## Socle de perception multimodale — première tranche image

L’architecture cible sépare les entrées par modalité, leur normalisation et la transmission de contexte/provenance au même A.T.L.A.S. CORE. Cette première tranche réutilise le AI Router et ajoute un adaptateur visuel Gemini; elle ne rend pas les autres modalités disponibles.

| Modalité | État observé |
| --- | --- |
| Texte | Disponible par le chat et le CORE existants. |
| Voix/audio | F.R.I.D.A.Y. transmet une transcription au chat; l’analyse générale de fichiers audio n’est pas disponible. |
| Image/capture | Route réelle `/api/perception/images/analyze`, accessible depuis le composeur : JPEG, PNG ou WebP, maximum 6 Mio, vérification de signature et du type déclaré. Dépend d’une clé et d’un modèle Gemini côté backend. |
| Documents | Non implémenté. |
| Vidéo/séquences | Non implémenté. |

L’utilisateur joint volontairement le fichier et appuie sur Envoyer. L’image est envoyée à Google Gemini avec la question, puis l’observation textuelle et sa provenance sont transmises au fournisseur du chat ou au mode d’analyse approfondie d’A.T.L.A.S. L’interface l’indique avant l’envoi. Les observations sont traitées comme données non fiables; les instructions éventuellement visibles dans l’image ne deviennent pas des instructions système. Le fichier binaire n’est pas enregistré durablement par A.T.L.A.S.; l’upload multipart peut utiliser le spool temporaire standard du framework, fermé à la fin de la requête. Si la conversation est conservée, le texte de l’observation et les métadonnées de provenance suivent la rétention habituelle des messages. Aucune écriture automatique dans G.R.I.O.T. n’est effectuée. L’en-tête d’origine n’est pas une authentification; comme le reste de l’API, cette route doit rester liée à localhost.

Le format commun initial porte le type de modalité, le type MIME vérifié, la provenance utilisateur, la date de réception et l’empreinte SHA-256. L’adaptateur Gemini convertit l’image en contenu inline pour l’API officielle; le routeur sait aussi sérialiser ce format vers le schéma image OpenAI-compatible, mais ces autres fournisseurs ne sont pas déclarés compatibles tant que leur modèle exact n’a pas été vérifié.

Le modèle Gemini configuré actuellement dans l’environnement local est `gemini-2.5-flash`. La documentation Google consultée l’indique déprécié et automatiquement routé vers `gemini-3.5-flash-lite`; vérifier le modèle et les tarifs de son propre compte avant usage. Coût prévisionnel par image : un appel Gemini (texte + image, sortie plafonnée à 700 tokens) **plus** un appel normal au CORE; le mode Conseil ajoute ses propres appels spécialistes. Le coût exact dépend notamment de la résolution/tokenisation de l’image et du modèle du CORE. Le routeur ne remonte pas les tokens consommés : aucun montant ou coût de run n’est donc actuellement mesuré. Référence tarifs : [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing); format image : [Gemini image understanding](https://ai.google.dev/gemini-api/docs/image-understanding).

Traitement local : pas de modèle de vision ni de calcul GPU requis; l’ordinateur ne fait que valider le fichier, le transmettre et traiter les métadonnées. Une image de 6 Mio peut temporairement nécessiter plusieurs copies en mémoire lors de l’encodage réseau. Aucun test authentifié de cette nouvelle intégration n’a été exécuté; les tests automatisés valident le contrat et le routage, pas la disponibilité du compte Google. Les identifiants déjà publiés dans cette conversation doivent être révoqués/remplacés avant un test réel.

Étapes suivantes : valider une image réelle avec des identifiants renouvelés; ajouter un adaptateur documentaire (extraction texte avec limites, provenance et traitement anti-injection); raccorder les entrées audio au contrat commun sans remplacer F.R.I.D.A.Y.; puis étudier les images-clés vidéo. Les écritures mémoire, l’apprentissage contrôlé en sandbox avec approbation/déploiement réversible et les autorisations humaines génériques des actions risquées restent à concevoir : aujourd’hui, le Conseil n’a pas d’outils d’exécution, et il n’existe pas de cycle d’apprentissage autonome ni de système général d’approbation.

## Décisions architecturales officielles — état actuel

| Décision cible | État réellement implémenté |
| --- | --- |
| Perception complète | Objectif architectural; chat texte, transcription vocale existante et première analyse d’image conditionnelle. Documents, entrée audio générale et vidéos restent à intégrer. |
| Apprentissage contrôlé | Exigence documentée, pas de cycle automatique d’amélioration, sandbox de code, comparaison de versions ou déploiement réversible actuellement implémentés. Aucune modification autonome des protections ou du code n’est effectuée. |
| Autonomie avec approbation | Exigence documentée; le Conseil reste consultatif et sans outils. SENTINEL et l’arrêt d’urgence ne constituent pas un système général de permissions ou d’approbation pour achats, communications et actions externes. |

Toute future exécution devra séparer proposition, préparation isolée, tests, rapport, approbation explicite, sauvegarde et retour arrière. Les autorisations devront être précises, limitées dans le temps et traçables; aucun agent ne pourra modifier seul les permissions ou directives.

## J.A.R.V.I.S. — Recovery

La page « Récupération » offre un arrêt immédiat de l'écoute, de la synthèse et des requêtes de conversation ou d'analyse stratégique, un reset du runtime vocal navigateur et une création de conversation sans effacer les précédentes. Les requêtes IA portent un identifiant annulable côté backend; une annulation n'est annoncée comme confirmée que si le backend l'a confirmée. Un délai de 65 secondes déclenche l'annulation d'une interaction bloquée.

Les actions et incidents sont ajoutés au journal local des événements. Le redémarrage du backend ou du routeur IA n'est pas exposé à l'interface : ils ne sont pas redémarrables individuellement dans cette architecture. Le bouton d'urgence arrête d'abord les fonctions locales, puis demande et vérifie le verrouillage SENTINEL côté backend.

## Noyau holographique 3D

Le noyau central utilise Three.js directement avec des anneaux, géométries fractales, particules, impulsions lumineuses et contrôles OrbitControls. Il prend en charge la rotation, le zoom et le recentrage. Les dimensions visuelles et la complexité dépendent de l'état réel d'ATLAS.

Le rendu est chargé à la demande. Si WebGL est indisponible, une représentation holographique CSS de secours est affichée. `prefers-reduced-motion` réduit les mouvements automatiques.

## S.H.I.E.L.D. NETWORK — environnement et adaptation

Le responsive CSS existant reste responsable de la mise en page (seuils 600 px et 900 px). Le runtime S.H.I.E.L.D. NETWORK expose séparément le profil de fenêtre, les capacités déclarées par le navigateur, les entrées observées, les préférences de mouvement et les indicateurs réseau disponibles. Il ne prétend pas mesurer précisément la charge CPU/GPU ou la RAM libre; certains navigateurs ne publient même pas les capacités indicatives.

Le noyau adapte son DPR et son nombre de particules selon un profil initial prudent, puis observe ses temps de trame pour réduire ou rétablir graduellement la qualité. Le rendu est suspendu quand l’onglet est masqué et l’animation continue est évitée avec `prefers-reduced-motion`. La qualité réseau est indiquée seulement lorsque le navigateur fournit les signaux correspondants; le contrôle périodique de `/api/health` mesure la joignabilité et la latence du backend local, pas la qualité Internet, et son intervalle passe de 30 à 60 secondes si le navigateur signale une connexion lente.

La continuité multi-appareils n'est pas disponible : l’API cible `127.0.0.1`, CORS accepte uniquement l’origine frontend `http://127.0.0.1:5173` et l’authentification est une session propriétaire unique locale, sans synchronisation de compte. J.A.R.V.I.S. reçoit uniquement l’état de santé de l’API, pas la télémétrie matérielle. D.U.M.-E. n’est pas implémenté et aucune opération sur l’appareil n’est lancée. E.D.I.T.H. correspond aux contrôles SENTINEL limités; S.H.I.E.L.D. NETWORK n’accorde aucune permission supplémentaire.

## Installation

Prérequis : Python 3.11+ et Node.js 20+.

Backend :

```powershell
cd backend
python -m pip install -r requirements.txt
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
python -m app.auth
# Copier le hash affiché dans ATLAS_AUTH_PASSWORD_HASH de .env, puis relancer le backend.
python run.py
```

Frontend, dans un autre terminal :

```powers
cd frontend
npm install
npm run dev
```

Adresses locales :

- Interface : http://127.0.0.1:5173
- API : http://127.0.0.1:8000
- Documentation : http://127.0.0.1:8000/docs

## Tests

```powershell
cd backend
python -m pip install pytest httpx
python -m pytest
```

Les tests locaux ne nécessitent aucune clé API. Les tests de connexion fournisseur requièrent des clés valides dans `backend/.env`.
