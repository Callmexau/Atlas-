# A.T.L.A.S. — Architecture audio V2.9

Périmètre : architecture locale et résultats mesurés dans le navigateur de développement. Aucun audio n’a été envoyé à un service distant. La reconnaissance humaine n’a pas été vérifiée contre des phrases de référence; le CORE local reste bloqué par l’absence de modèle Ollama.

## État V2.8

- whisper.cpp v1.9.6 a été compilé depuis le tag officiel (MIT); le binaire CPU et le modèle multilingue tiny-q5_1 sont installés dans `%LOCALAPPDATA%\Atlas\Audio\whisper.cpp`. Le modèle de 31 MiB a été vérifié avec le SHA-1 officiel `2827a03e495b1ed3048ef28a6a4620537db4ee51`.
- La capture locale utilise le flux micro déjà ouvert, calcule le niveau RMS et clôt une intervention après 1,7 s de silence (limite 30 s). Elle produit un WAV PCM mono 16 kHz et rejette silence/format invalide; Whisper reste local. La transcription va directement aux commandes locales ou au CORE sans être ajoutée au chat par défaut; la conservation explicite existante reste opt-in.
- Tests sur fichiers Piper locaux : tiny-q5_1 a pris 4,8 s pour 5,84 s de français et 2,7 s pour 4,61 s d’anglais via l’adaptateur. Le texte anglais de ce fichier était exact; le français était incomplet/incorrect. Les comparaisons tiny/base sur d’autres phrases synthétiques n’ont pas établi une précision suffisante; aucun de ces essais ne remplace un test avec une voix humaine.
- Mesure native CPU, 4 threads : tiny, environ 145 MiB de mémoire de travail et 25 % CPU moyen sur 8 processeurs logiques; base-q5_1, environ 212 MiB et 33 %, mais sensiblement plus lent. Tiny reste le choix par ressources/latence, pas une qualité FR/EN certifiée.
- Ollama 0.40.21 est installé et répond uniquement sur `127.0.0.1:11434`; `OLLAMA_NO_CLOUD=1` est défini au niveau utilisateur. Qwen2.5 0.5B Instruct Q4_K_M (398 MB, Apache-2.0) reste absent. Lors du dernier essai autorisé, le manifeste officiel a été récupéré, mais le sous-domaine signé du blob Cloudflare R2 a échoué en NXDOMAIN; `ollama list` et `/api/tags` restent vides. Aucun repli distant, miroir ou changement DNS n’a été utilisé; la boucle CORE → Piper reste bloquée.
- Après un premier échec de conversion WebM (`Unable to decode audio data`), la capture utilise Web Audio et produit directement le WAV PCM mono 16 kHz, sans `decodeAudioData`. Une capture humaine antérieure a atteint Whisper, mais son exactitude n’a pas été confirmée. L’interface continue d’utiliser `ScriptProcessorNode` (déprécié par le navigateur); AudioWorklet reste une migration future.
- L’API Ollama locale répond actuellement avec une liste de modèles vide (`/api/tags`); le CORE a renvoyé HTTP 404. La réponse Piper n’a donc pas été générée. L’audition V2.8, les interruptions et la reprise restent non validées.

## Parcours et composants actuels

```text
Micro du navigateur
  ├─ commandes déterministes FR/EN ──> registre local de commandes
  ├─ capture locale unique + RMS/VAD ──> WAV PCM mono 16 kHz ──> whisper.cpp
  │                                                        ├─> commandes locales
  │                                                        └─> CORE local (sans transcription visible par défaut)
  ├─ SpeechRecognition navigateur ──> consentement explicite par fournisseur ──> transcription
  ├─ WebSocket /api/voice/stt/stream ──> consentement explicite ──> Google STT ou Deepgram
  ├─ double-clap local ──> activation explicite de la session continue
  ├─ moniteur local de barge-in pendant le TTS (optionnel, désactivé par défaut)
  └─ REC explicite ──> IndexedDB par fragments ──> API locale ──> SQLite + fichiers audio

Réponse A.T.L.A.S.
  ├─ Piper local (fournisseur par défaut si aucune préférence n’est enregistrée)
  ├─ speechSynthesis du navigateur (choix explicite)
  └─ /api/voice/tts/stream ──> ElevenLabs, Google Cloud TTS ou Cartesia (désactivés par défaut)
```

Le navigateur reste le client de capture et de lecture. Le backend FastAPI local détient les adaptateurs cloud, les secrets et la persistance des enregistrements. Le frontend reste accessible en mode texte; le démarrage de la reconnaissance vocale et de la conversation continue requiert une action utilisateur.

## Holoforme dynamique

- `AtlasHologram.tsx` conserve Three.js/WebGL et une scène unique pendant les changements d’état et l’affichage des messages. La silhouette sphère/anneaux a été remplacée par une architecture neuronale asymétrique : branches lumineuses instanciées, facettes triangulaires translucides, fragments cristallins, flux de particules le long des liens et runes attachées à des nœuds.
- Les profils d’état modulent expansion, convergence, vitesse, activité et palette. En écoute, l’animation exploite le RMS des blocs PCM déjà capturés; en parole locale Piper, elle mesure le signal décodé du WAV via Web Audio. Ces mesures n’ouvrent pas de seconde capture micro et ne génèrent pas de signal artificiel.
- La complexité est ajustée par `FrameQualityController`; l’animation est suspendue lorsque l’onglet est masqué et respecte `prefers-reduced-motion`. Les RMS proviennent du même flux micro et la sortie Piper existante; aucun second `getUserMedia` n’est créé.
- Dans le navigateur de développement, la scène est restée en état VEILLE 30,01 s : 58,89 FPS, p50 16,7 ms, p95 16,8 ms, pire image 166,6 ms, tas JavaScript 276 MiB. Le renderer « WebKit WebGL » n’identifie pas la MX130 et ce tas n’est ni la RAM système ni la mémoire GPU. Le chunk Three.js fait 573,71 kB minifié (142,74 kB gzip).

## Reconnaissance, commandes et synthèse

- STT navigateur : utilise `SpeechRecognition` ou `webkitSpeechRecognition`; les capacités et le traitement dépendent du navigateur et peuvent être distants. La capture de conversation est bloquée tant que l’utilisateur n’a pas autorisé explicitement le fournisseur STT sélectionné; le choix est mémorisé par fournisseur et peut être révoqué. La permission microphone reste distincte et n’est jamais demandée au lancement.
- STT backend : Google Speech-to-Text V2 ou Deepgram. Le WebSocket accepte uniquement un client loopback, une session authentifiée, une origine autorisée, `fr-FR` ou `en-GB`, et limite le flux à 10 Mio/60 secondes.
- STT local : depuis V2.8, whisper.cpp natif et tiny-q5_1 sont installés. L’ancien prototype WASM (état V2.7) attendait du PCM float32 et était trop lent; il n’est plus le chemin STT de la capture manuelle. Les résultats actuels sur fichiers Piper sont synthétiques et insuffisants pour certifier la précision de la parole humaine.
- Diagnostic V2.7 : la page `Diagnostic matériel` affiche les appareils et leurs IDs, l’entrée réellement ouverte, l’état de la piste, les réglages réellement exposés, le format, AudioContext/analyseur et le niveau RMS/crête en direct pendant 4 s. Les contraintes navigateur demandent la désactivation de l’AGC, de la réduction de bruit et de l’annulation d’écho; aucun buffer audio n’est conservé ou transmis. Le gain/mute maître Windows n’est pas exposé par l’API web et doit être vérifié dans Paramètres Windows → Système → Son → Entrée.
- TTS navigateur : utilise les voix renvoyées par le système/navigateur; la qualité et les voix disponibles ne sont pas garanties.
- TTS local : l’adaptateur Piper lance le binaire installé dans `%LOCALAPPDATA%\Atlas\Audio` (chemin et modèles surchargeables par configuration), utilise les modèles fr-FR et en-GB et transmet le WAV via stdout. Le backend borne la synthèse à 60 secondes et la sortie à 8 Mio; le frontend lit le WAV localement. Les modèles et binaires ne sont pas téléchargés automatiquement par l’application.
- Sortie V2.7 : avant toute synthèse, le frontend appelle `GET http://127.0.0.1:8000/api/health` avec délai de 5 s; il distingue indisponibilité, erreur HTTP et réponse TTS. Les boutons FR et en-GB séparent génération/validation RIFF-WAVE/décodage `AudioContext` de la lecture déclenchée par un second clic; l’utilisateur confirme séparément l’audition physique.
- Cause de panne constatée le 8 décembre 2026 : `POST /api/voice/tts/stream` renvoyait HTTP 401 `Authentification requise.` sans `Access-Control-Allow-Origin`, car le middleware auth répondait avant CORS. L’ordre a été corrigé pour que CORS enveloppe les middlewares applicatifs, toujours limité à `http://127.0.0.1:5173`. Après redémarrage, la réponse d’erreur inclut CORS; l’authentification n’est pas contournée.
- Le backend local répond `GET /api/health` HTTP 200 `operational` sur `127.0.0.1:8000`. La session était initialement non authentifiée; après connexion propriétaire, le frontend a utilisé la route locale avec l’authentification existante. Aucun contrôle d’accès n’a été contourné.
- L’API TTS renvoie les fichiers WAV avec `Content-Type: audio/wav` et un nom `.wav`; les tests backend vérifient format et nom avec un flux simulé. En test réel authentifié, Piper a produit et le navigateur a décodé puis lu fr-FR (125 996 octets, 48 kHz, mono, 2,86 s) et en-GB (118 828 octets, 48 kHz, mono, 2,69 s). L’utilisateur a confirmé avoir entendu les deux sur la sortie Realtek sélectionnée.
- TTS cloud : ElevenLabs, Google Cloud TTS et Cartesia sont des adaptateurs distincts, désactivés par défaut. Le texte envoyé à l’un de ces fournisseurs quitte l’appareil; le flux est arrêté si l’opération est annulée. Google TTS tamponne la réponse avant lecture; aucune latence n’est garantie.
- Le choix Piper a été testé sur cette machine : le backend a généré localement un WAV valide en fr-FR et en en-GB. Mesures antérieures : 19,45 s pour 60,38 s d’audio français et 9,29 s pour 34,3 s d’audio anglais. Les deux courts WAV de diagnostic ont aussi été lus sur les haut-parleurs Realtek et confirmés audibles; l’intelligibilité et la qualité sur une conversation complète ne sont pas évaluées par ce test.
- Le navigateur n’est pas utilisé automatiquement comme repli lorsque Piper manque ou échoue. L’utilisateur peut choisir explicitement `speechSynthesis`; ses propriétés locales/cloud dépendent du navigateur et du système.
- En mode STT local, le texte reconnu est transmis au CORE par le même handler que le mode texte avec `local_only`; le CORE est forcé sur loopback sans repli. Il n’est pas placé dans le champ de saisie ni dans le chat sauf si l’utilisateur active sa conservation. Les autres fournisseurs vocaux restent soumis à leurs consentements distincts et ne sont pas utilisés par ce parcours local.
- Le registre de commandes normalise casse, accents et ponctuation, exige une correspondance exacte sauf commandes avec contenu autorisé, et ne journalise pas la transcription brute. Arrêt d’urgence et demande d’extinction demandent confirmation; aucune commande n’éteint le PC ou le backend.

## Réveil, interruption et confidentialité

- Le « réveil » implémenté est un double-clap acoustique local, pas un mot de réveil. Il est opt-in, ouvre le micro après activation explicite, analyse des échantillons via Web Audio, puis démarre la session vocale continue. Il n’enregistre ni n’envoie le signal acoustique. Le mot de réveil local reste absent et la V2 n’est pas validée sans lui.
- Le double-clap s’arrête quand l’onglet est masqué, quand le mode privé/micro coupé est activé, avant l’enregistrement, ou lorsqu’une reconnaissance démarre. Les demandes d’accès en attente sont invalidées si l’utilisateur désactive la fonction.
- Le barge-in est une détection locale d’énergie acoustique pendant la synthèse, disponible seulement en conversation continue. Il est désactivé par défaut, demande une activation dédiée, s’arrête à la fin de la parole/au masquage de l’onglet, et n’est pas garanti contre l’écho ou les faux positifs.
- Le mode privé et le bouton de coupure interrompent l’écoute, la synthèse, le barge-in et l’enregistreur. Les états de confidentialité, veille double-clap, REC et pause sont reflétés par le mouvement, la forme et la couleur de l’holoforme; les indicateurs textuels restent nécessaires pour connaître l’action exacte.
- La révocation du consentement STT interrompt la reconnaissance active, arrête les pistes micro et invalide une demande de permission encore en attente. L’accord ne démarre pas le microphone.
- Observation V2.6 : permission de site `http://127.0.0.1:5173` initialement refusée; paramètres de confidentialité Windows utilisateur/machine observés sur `Allow`. L’accès navigateur a été accordé par l’action explicite du diagnostic.
- `STOP AUDIO` reste la commande de secours explicite. Aucun de ces mécanismes acoustiques ne remplace le contrôle humain des actions sensibles.

## Enregistreur persistant

- L’enregistreur ne démarre qu’après activation explicite; la REC est signalée dans l’interface.
- Les fragments sont sauvegardés chaque seconde dans IndexedDB du navigateur. Après l’arrêt, le frontend les assemble et envoie l’audio au backend local. Un brouillon récupéré après fermeture brutale peut être incomplet.
- Métadonnées : SQLite. Les nouveaux fichiers audio et leurs métadonnées sensibles sont chiffrés avec AES-256-GCM; la clé aléatoire est protégée par Windows DPAPI dans `%LOCALAPPDATA%\Atlas\keys` (chemin surchargeable). Les fichiers sont dans le répertoire configurable `ATLAS_VOICE_RECORDINGS_DIR` ou `backend/app/data/voice-recordings`. Taille maximale : 50 Mio; durée maximale : 60 minutes.
- Les données historiques ne sont pas re-chiffrées automatiquement. Les anciennes lignes sans `metadata_ciphertext` et les anciens fichiers en clair restent lisibles comme legacy; la migration v0012 ajoute seulement la colonne. Perdre le profil Windows ou la clé peut rendre les nouveaux enregistrements irrécupérables; une restauration de sauvegarde avec cette clé n’a pas été testée.
- La migration legacy dédiée est opt-in : `python -m app.modules.voice_migration` effectue un audit à blanc; seule l’option `--apply` écrit. Elle vérifie l’UUID, le type/signature, la taille, le SHA-256 et les métadonnées; vérifie ensuite le temporaire AES-GCM par déchiffrement avant de remplacer l’original, puis commit chaque ligne séparément. Un temporaire vérifié permet la reprise; les entrées invalides restent intactes et sont rapportées par identifiant et code. Cette migration n’a pas été exécutée sur les données locales : la base configurée ne contient pas la table `voice_recordings` et le dossier d’enregistrements est absent.
- Les lectures/listes exigent la session propriétaire. Création, modification et suppression ajoutent l’origine locale autorisée et l’en-tête `X-Atlas-Voice-Request: 1`; types, signature, métadonnées et consentement pour la catégorie « conversation » sont contrôlés.
- Les fichiers audio ne sont pas chiffrés au repos par cette implémentation. IndexedDB et le disque local dépendent des protections du système de fichiers/appareil. L’enregistreur n’effectue aucune transcription ou synthèse automatiquement.

## Configuration constatée

Lecture des seuls indicateurs booléens de la configuration locale (aucune clé ni valeur secrète affichée) :

| Fournisseur | Configuration observée |
|---|---|
| Google STT | Désactivé par défaut |
| Deepgram STT | Désactivé, clé absente |
| ElevenLabs TTS | Désactivé par défaut |
| Google TTS | Désactivé |
| Cartesia TTS | Désactivé, clé absente |
| Piper TTS local | Activé par défaut; exécutable et deux modèles présents. Synthèse backend testée en fr-FR et en-GB |
| STT local | whisper.cpp v1.9.6 CPU et tiny-q5_1 installés; WAV synthétiques traités en local, précision FR non suffisante et test micro V2.8 humain en attente |
| CORE local | Ollama 0.40.21 en loopback, `OLLAMA_NO_CLOUD=1`; aucun modèle installé, le blob Qwen ne résout pas depuis DNS, donc pas de réponse locale |
| STT navigateur/Cloud | Consentement d’envoi audio requis par fournisseur dans l’interface; configuration Cloud désactivée par défaut |
| Microphone navigateur | Permission accordée; test physique 4 s sur l’entrée Realtek par défaut, RMS 0,0137/crête 0,0675; piste arrêtée et aucun audio gardé |

Le test Piper n’a utilisé aucun fournisseur, compte facturable ou clé API. Les deux lectures physiques ont été confirmées par l’utilisateur; cela ne valide pas toute la chaîne conversationnelle.

## Inventaire V2.6 et validation locale V2.8

- Windows 11 Professionnel build 26300; Intel i5-8265U, 4 cœurs/8 threads; 7,85 Gio de RAM, environ 0,80 Gio libres au relevé initial et 0,87 Gio libres au contrôle du 9 décembre 2026; NVIDIA MX130 2 Gio et Intel UHD 620. Pilotes vidéo/audio déclarés OK.
- Inventaire Windows vérifié le 8 décembre 2026 : seuls le microphone et le haut-parleur Realtek sont des endpoints audio présents. Trois nœuds PnP Logitech (`Logi USB Headset`, entrée, sortie) ont `Present=False` et `Status=Unknown`; il s’agit d’entrées historiques d’un appareil déconnecté, pas de matériel actuellement disponible. Le nœud MEDIA pointe vers `usbaudio`/`wdma_usb.inf` et les endpoints vers `audioendpoint.inf`; aucun paquet Logitech n’apparaît dans `pnputil /enum-drivers`. Aucun pilote n’a été désinstallé; ces informations ne justifient pas de retirer les pilotes génériques Microsoft.
- Le backend n’accède pas au microphone dans l’architecture actuelle; le frontend capture via le navigateur. Les dépendances backend ne contiennent pas PortAudio/sounddevice.
- `LocalPiperTTSProvider.test_connection()` avait réussi sur l’environnement local pour FR/en-GB. La route web requiert une session authentifiée; après connexion propriétaire, les deux WAV de diagnostic ont été générés, décodés et lus sur Realtek. L’audition physique a été confirmée.
- Modèle installé : Whisper multilingue `tiny-q5_1` de `ggerganov/whisper.cpp` (31 MiB, SHA-1 `2827a03e495b1ed3048ef28a6a4620537db4ee51`), licence MIT déclarée par le dépôt officiel. Le code moteur v1.9.6 est aussi MIT. [Dépôt modèles](https://huggingface.co/ggerganov/whisper.cpp), [whisper.cpp](https://github.com/ggml-org/whisper.cpp).
- Comparatif `base-q5_1` (57 MiB, SHA-1 `a3733eda680ef76256db5fc5dd9de8629e62c5e7`, MIT) téléchargé temporairement, comparé puis supprimé. Sur les fichiers Piper de 5,84 s FR et 4,61 s EN : tiny a pris 5,12 s/4,05 s; base 8,12 s/8,11 s. Mesures observées séparément : tiny 145 MiB / 25 % CPU moyen sur 8 processeurs logiques, base 212 MiB / 33 %, avec 4 threads.
- Résultat qualité non certifiant : tiny a rendu correctement une phrase anglaise, mais le français contenait des erreurs; base a amélioré certaines portions françaises, sans gain constant et avec une latence supérieure. Les quatre fichiers sont des WAV Piper synthétiques, pas des enregistrements humains.
- Ollama 0.40.21 provient du paquet WinGet dont le hash d’installation a été vérifié; son API écoute sur `127.0.0.1:11434`, et `OLLAMA_NO_CLOUD=1` est persisté au niveau utilisateur. Le modèle Qwen2.5 0.5B Instruct Q4_K_M est documenté par la bibliothèque officielle Ollama à 398 MB et sous Apache-2.0. Trois pulls officiels ont échoué sur NXDOMAIN du blob R2; le dernier a récupéré le manifeste mais pas le blob, malgré la résolution du domaine R2 racine. Aucun contournement DNS, miroir ou service distant n’a été utilisé. L’espace C: libre mesuré avant l’essai était de 68,5 Gio.

## Références de code

- `frontend/src/App.tsx` : choix STT/TTS, commandes, session continue, consentement, confidentialité et états de l’orbe.
- `frontend/src/components/AtlasHologram.tsx` : scène Three.js neuronale persistante, profils d’état, télémétrie RMS et qualité adaptative.
- `frontend/src/modules/fridayVoice.ts` : capture PCM et mesure de la sortie WAV locale utilisée par l’holoforme.
- `frontend/src/modules/doubleClapWake.ts` : détection double-clap locale, explicite et bornée.
- `frontend/src/modules/bargeInMonitor.ts` : mesure locale de niveau audio pendant le TTS.
- `frontend/src/modules/VoiceRecorderModule.tsx` et `frontend/src/modules/voiceRecorderStorage.ts` : REC, IndexedDB, récupération et interface.
- `backend/app/modules/voice_commands.py` : registre déterministe et normalisation.
- `backend/app/modules/voice.py` : adaptateurs STT/TTS, limites et routage.
- `backend/app/modules/voice_encryption.py` : enveloppes AES-GCM et protection DPAPI de la clé.
- `backend/app/modules/voice_recorder.py` : API, contrôles d’accès et stockage des fichiers.
- `backend/app/modules/voice_migration.py` : audit à blanc et migration legacy AES-GCM reprenable.
- `backend/app/migrations/versions/v0011_voice_recordings.py`, `v0012_voice_recording_metadata_encryption.py` et `backend/app/models.py` : table et stockage chiffré des métadonnées.
- `backend/app/main.py` : statut, WebSocket STT et endpoint TTS.

## Limites confirmées

Pas de mot de réveil local; aucune précision humaine FR/EN n’est certifiée. Le CORE est indisponible tant que le modèle Ollama manque (HTTP 404); aucune réponse Piper issue du CORE, conversation continue physique ou interruption n’a été validée. Les 30 s et FPS sont des mesures navigateur, pas une mesure attribuée au GPU MX130. Les essais physiques Realtek V2.7 restent une preuve séparée. Le consentement STT explicite bloque l’envoi audio par défaut; les enregistrements legacy ne sont migrés que par commande explicite.
