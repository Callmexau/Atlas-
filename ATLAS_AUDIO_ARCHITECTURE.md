# A.T.L.A.S. — Architecture audio V2.5

Périmètre : code du dépôt et configuration locale présente; synthèse Piper locale testée, sans appel de fournisseur cloud. Le microphone n’a pas été essayé, sa permission navigateur étant refusée.

## Parcours et composants actuels

```text
Micro du navigateur
  ├─ commandes déterministes FR/EN ──> registre local de commandes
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

## Reconnaissance, commandes et synthèse

- STT navigateur : utilise `SpeechRecognition` ou `webkitSpeechRecognition`; les capacités et le traitement dépendent du navigateur et peuvent être distants. La capture de conversation est bloquée tant que l’utilisateur n’a pas autorisé explicitement le fournisseur STT sélectionné; le choix est mémorisé par fournisseur et peut être révoqué. La permission microphone reste distincte et n’est jamais demandée au lancement.
- STT backend : Google Speech-to-Text V2 ou Deepgram. Le WebSocket accepte uniquement un client loopback, une session authentifiée, une origine autorisée, `fr-FR` ou `en-GB`, et limite le flux à 10 Mio/60 secondes.
- STT local : indisponible. Aucun modèle Whisper n’est installé; le prototype whisper.cpp WASM mesuré sur cette machine est trop lent et incorrect pour une conversation. Il attend du PCM float32 alors que la capture existante envoie du WebM/Opus; aucun décodeur compatible n’est installé. Aucun modèle ni binaire n’a été téléchargé.
- TTS navigateur : utilise les voix renvoyées par le système/navigateur; la qualité et les voix disponibles ne sont pas garanties.
- TTS local : l’adaptateur Piper lance le binaire installé dans `%LOCALAPPDATA%\Atlas\Audio` (chemin et modèles surchargeables par configuration), utilise les modèles fr-FR et en-GB et transmet le WAV via stdout. Le backend borne la synthèse à 60 secondes et la sortie à 8 Mio; le frontend lit le WAV localement. Les modèles et binaires ne sont pas téléchargés automatiquement par l’application.
- `/api/voice/status` indique `not_tested` si les fichiers sont présents, puis le bouton de test ne rapporte `connected` qu’après une synthèse valide des deux langues.
- TTS cloud : ElevenLabs, Google Cloud TTS et Cartesia sont des adaptateurs distincts, désactivés par défaut. Le texte envoyé à l’un de ces fournisseurs quitte l’appareil; le flux est arrêté si l’opération est annulée. Google TTS tamponne la réponse avant lecture; aucune latence n’est garantie.
- Le choix Piper a été testé sur cette machine : le backend a généré localement un WAV valide en fr-FR et en en-GB. Mesures antérieures : 19,45 s pour 60,38 s d’audio français et 9,29 s pour 34,3 s d’audio anglais. Cela ne vérifie ni la lecture navigateur de bout en bout, ni l’intelligibilité ou les haut-parleurs physiques.
- Le navigateur n’est pas utilisé automatiquement comme repli lorsque Piper manque ou échoue. L’utilisateur peut choisir explicitement `speechSynthesis`; ses propriétés locales/cloud dépendent du navigateur et du système.
- Le texte reconnu peut ensuite être transmis au fournisseur IA du chat selon le routage existant. Une reconnaissance locale éventuelle ne garantit donc pas un traitement de bout en bout local.
- Le registre de commandes normalise casse, accents et ponctuation, exige une correspondance exacte sauf commandes avec contenu autorisé, et ne journalise pas la transcription brute. Arrêt d’urgence et demande d’extinction demandent confirmation; aucune commande n’éteint le PC ou le backend.

## Réveil, interruption et confidentialité

- Le « réveil » implémenté est un double-clap acoustique local, pas un mot de réveil. Il est opt-in, ouvre le micro après activation explicite, analyse des échantillons via Web Audio, puis démarre la session vocale continue. Il n’enregistre ni n’envoie le signal acoustique.
- Le double-clap s’arrête quand l’onglet est masqué, quand le mode privé/micro coupé est activé, avant l’enregistrement, ou lorsqu’une reconnaissance démarre. Les demandes d’accès en attente sont invalidées si l’utilisateur désactive la fonction.
- Le barge-in est une détection locale d’énergie acoustique pendant la synthèse, disponible seulement en conversation continue. Il est désactivé par défaut, demande une activation dédiée, s’arrête à la fin de la parole/au masquage de l’onglet, et n’est pas garanti contre l’écho ou les faux positifs.
- Le mode privé et le bouton de coupure interrompent l’écoute, la synthèse, le barge-in et l’enregistreur. Les états de confidentialité, veille double-clap, REC et pause sont reflétés par la couleur/état de l’orbe; les indicateurs textuels restent nécessaires pour connaître l’action exacte.
- La révocation du consentement STT interrompt la reconnaissance active, arrête les pistes micro et invalide une demande de permission encore en attente. L’accord ne démarre pas le microphone.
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
| STT local | Indisponible; aucun modèle présent, whisper.cpp WASM trop lent, conversion WebM/PCM absente |
| STT navigateur/Cloud | Consentement d’envoi audio requis par fournisseur dans l’interface; configuration Cloud désactivée par défaut |
| Microphone navigateur | Permission refusée dans le navigateur actif; essai physique non réalisé |

Le test Piper n’a utilisé aucun fournisseur, compte facturable ou clé API. La présence des fichiers modèles ne prouve pas une lecture sonore réussie.

## Références de code

- `frontend/src/App.tsx` : choix STT/TTS, commandes, session continue, consentement, confidentialité et états de l’orbe.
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

Pas de mot de réveil local ni de moteur STT local utilisable; aucun fournisseur cloud activé. Piper a réussi une synthèse backend en français et en anglais, mais sa lecture dans l’application et sur haut-parleurs n’est pas validée. Le microphone et la reconnaissance FR/EN ne sont pas testés matériellement. Le consentement STT explicite bloque l’envoi audio par défaut. L’architecture reste locale/loopback et n’est pas une voix centralisée multi-appareils. Les enregistrements legacy ne sont migrés que par commande explicite.
