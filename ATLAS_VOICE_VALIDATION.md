# A.T.L.A.S. — Rapport de validation vocale V2.9

Date : 9 décembre 2026

## Résultats V2.9 — corrections et limites vérifiées

| Vérification | Résultat observé |
|---|---|
| Cause de l’erreur bloquante | Le STT local avait déjà produit une transcription; l’erreur connue survient ensuite : Ollama est joignable, mais `/api/tags` est vide et le CORE répond HTTP 404 faute de modèle. Ce n’est pas une erreur Whisper confirmée. |
| Reconnaissance humaine | Non certifiée : le texte d’une capture humaine antérieure n’a pas été comparé à la phrase dite. Aucun enregistrement ou envoi distant n’a été réalisé dans cette mise à jour. |
| Expérience de transcription | Le parcours Whisper envoie le résultat directement aux commandes locales/CORE, sans remplir le champ ni ajouter le texte au chat par défaut. La conservation dans la conversation reste explicitement opt-in; mode texte préservé. |
| Fin de parole locale | Une VAD RMS utilise les blocs du flux micro existant; confirmation de parole 180 ms, fin après 1,7 s de silence, limite de capture 30 s. Aucun second `getUserMedia` n’est créé pour l’animation. Capture physique parlée non validée. |
| Erreurs visibles | Le CORE local expose HTTP 404 au parcours vocal local au lieu de le remplacer par le message technique générique. Les erreurs inconnues conservent le filtrage existant. |
| Architecture holographique | La sphère/les anneaux ont été remplacés par des branches neuronales asymétriques, nœuds instanciés, facettes translucides, éclats cristallins, runes irrégulières et particules parcourant les liens. Three.js et la scène persistante sont conservés. |
| États observés | VEILLE a été observée 30,05 s. Les profils ÉCOUTE, COMPRÉHENSION, RÉFLEXION, PAROLE, INTERRUPTION, CONFIDENTIALITÉ et ERREUR n’ont pas été validés par des événements réels de bout en bout. Format compact non mesuré séparément. |
| Performance navigateur | 58,89 FPS sur 30,01 s; p50 16,7 ms, p95 16,8 ms, pire image 166,6 ms; tas JavaScript 276 MiB. Ce n’est pas une mesure RAM système/GPU et le renderer « WebKit WebGL » n’attribue pas la charge à la MX130. |
| Build et lint | `npm --prefix frontend run build` réussi; lint ciblé réussi. Chunk Three.js 573,71 kB minifié (142,74 kB gzip), toujours au-dessus du seuil Vite de 500 kB. |
| Validation réelle | Non validée : modèle CORE absent, donc aucune réponse CORE/Piper, aucun échange français/anglais, interruption Piper ou réveil vocal local. Ne pas déclarer la conversation V2 opérationnelle. |

## Résultats V2.8 — chaîne locale en cours

| Vérification | Résultat observé |
|---|---|
| whisper.cpp | v1.9.6 compilé localement pour CPU depuis le tag officiel; build réussi. Licence MIT. Binaire installé sous `%LOCALAPPDATA%\Atlas\Audio\whisper.cpp\bin`. |
| Modèle STT retenu | `tiny-q5_1` multilingue, 31 MiB, source officielle `ggerganov/whisper.cpp`, licence MIT, SHA-1 officiel et local vérifiés : `2827a03e495b1ed3048ef28a6a4620537db4ee51`. Pas d’auto-téléchargement. |
| Comparatif STT | Échantillons Piper PCM 16 kHz, 4 threads. Tiny : FR 5,12 s pour 5,84 s d’audio, EN 4,05 s pour 4,61 s; pic observé ~145 MiB, CPU moyen ~25 % sur 8 processeurs logiques. Base-q5_1 : FR 8,12 s, EN 8,11 s; pic ~212 MiB, CPU moyen ~33 %. Mesures varient selon le lancement. |
| Qualité STT | Les transcriptions synthétiques anglaises tiny ont inclus une phrase exacte; les phrases françaises étaient erronées/incomplètes. Base a parfois amélioré le français, sans gain constant et avec plus de latence; il a aussi manqué un mot anglais. Résultat insuffisant pour certifier la reconnaissance humaine. |
| Capture WAV/adaptateur | Les WAV Piper locaux valides traversent `LocalWhisperSTTProvider.transcribe`; format/limites acceptés, silence et erreurs couverts par tests. Un premier essai physique a échoué pendant le décodage WebM (`Unable to decode audio data`); le frontend a été corrigé pour produire directement le WAV PCM mono 16 kHz via Web Audio, sans décodage WebM. |
| Capture STT physique V2.8 | Après la correction, une capture manuelle du microphone a produit une transcription Whisper visible et l’a envoyée au chat existant. L’exactitude du texte reconnu n’a pas été confirmée par l’utilisateur. Aucun enregistrement permanent ni envoi distant n’a été effectué. Le navigateur a signalé que `ScriptProcessorNode` est déprécié; il n’a pas empêché cette capture. |
| CORE local | Ollama 0.40.21 répond sur `127.0.0.1:11434`; `OLLAMA_NO_CLOUD=1` est défini. `/api/tags` et `ollama list` retournent zéro modèle; le CORE a refusé la requête HTTP 404. Le dernier essai autorisé de Qwen2.5 0.5B Instruct Q4_K_M (398 MB, Apache-2.0) a récupéré le manifeste officiel puis échoué en NXDOMAIN sur le sous-domaine signé du blob Cloudflare R2. Trois tentatives officielles ont échoué au total; aucun DNS alternatif, miroir ou service de repli utilisé. |
| Conversation complète | **Non validée** : Whisper a produit et transmis le texte, mais aucun modèle CORE n’est installé; la réponse locale a échoué HTTP 404 et aucune réponse Piper de bout en bout n’a été générée. Aucun fournisseur de repli n’est essayé. |
| Matériel physique V2.8 | Capture manuelle testée une fois après correction; une transcription a atteint l’interface et le CORE. Qualité de transcription à confirmer. Lecture d’une réponse CORE Piper, interruption et reprise non testées. Les essais de microphone/lecture V2.7 restent une validation séparée. |
| Confidentialité/interruption | Capture toujours manuelle; Ollama est limité au loopback et cloud désactivé. Pas d’écoute permanente/wake word. Barge-in et reprise n’ont pas été validés physiquement; restent expérimentaux/désactivés par défaut. |
| Enregistrements | Aucune migration ou suppression exécutée. Le migrateur AES-GCM/DPAPI reste opt-in; l’audit historique ne trouvait pas de legacy à migrer. |
| Tests automatisés V2.8 | **231 backend réussis** lors de la validation précédente; après correction de capture, build frontend et lint ciblé réussis. Build signale un chunk >500 kB; `git diff --check` ne rapporte que des avertissements de fins de ligne préexistants. |

L’état V2.8 est **partiel** : le STT local a maintenant traité une capture humaine, mais la qualité doit être confirmée et le CORE reste bloqué par l’absence du modèle. La conversation complète et la réponse orale Piper ne sont pas validées.

## Holoforme dynamique — historique V2.8

| Vérification | Résultat observé |
|---|---|
| Scène Three.js | Enveloppe déformable, noyau, anneaux indépendants, orbit tressé, glyphes irréguliers et particules; une seule scène reste montée quand les messages apparaissent. |
| Synchronisation | Niveau d’écoute calculé depuis les blocs PCM de la capture existante; niveau de parole calculé depuis le WAV Piper décodé en lecture. Aucun second `getUserMedia` n’est créé pour l’animation. |
| États et performances | Profils distincts, qualité adaptative, pause onglet masqué et prise en compte de `prefers-reduced-motion` présents dans le code. Les FPS, chaque état à l’écran et la synchronisation avec une sortie Piper réelle n’ont pas été validés visuellement sur cette session. |
| Build frontend | `npm --prefix frontend run build` réussi; avertissement Vite sur le chunk hologramme de 573,76 kB minifié (>500 kB). |
| Lint ciblé | `npm --prefix frontend run lint -- src/App.tsx src/modules/fridayVoice.ts src/components/AtlasHologram.tsx` réussi sans avertissements. |
| Validation physique | Aucune mesure de performance ni confirmation visuelle/audio de l’holoforme sur le poste physique dans cette validation. |

## Diagnostic matériel V2.6

| Vérification | Résultat observé |
|---|---|
| Système et matériel | Windows 11 Professionnel, build 26300; Intel i5-8265U, 4 cœurs/8 threads; 7,85 Gio RAM, environ 0,80 Gio libres au dernier relevé; NVIDIA MX130 2 Gio et Intel UHD 620, pilotes signalés OK. |
| Inventaire Windows audio | L’API audio Windows expose 1 entrée et 1 sortie : Microphone (Realtek(R) Audio) et Haut-parleur (Realtek(R) Audio). Les endpoints Realtek et pilote sont OK. |
| Correction inventaire Logitech (8 décembre 2026) | Aucun casque Logitech n’est physiquement présent. Windows conserve 3 anciens nœuds PnP (`Logi USB Headset`, microphone et haut-parleurs) avec `Present=False` et `Status=Unknown`; aucun n’apparaît parmi les endpoints audio présents. Le nœud MEDIA utilise `usbaudio`/`wdma_usb.inf` et les endpoints `audioendpoint.inf`, pilotes génériques Microsoft; `pnputil /enum-drivers` ne montre pas de paquet Logitech. Conclusion : entrées historiques d’un périphérique déconnecté, pas matériel actuellement disponible; aucun pilote désinstallé. |
| Confidentialité Windows | Les valeurs de consentement micro utilisateur et machine observées sont `Allow`; aucune modification administrative ou globale n’a été effectuée. |
| Frontend | `http://127.0.0.1:5173`, `isSecureContext=true`, `getUserMedia`/énumération présents, sélection de sortie `setSinkId` disponible. |
| Permission navigateur | Initialement `denied`; après le clic utilisateur dans le diagnostic, le navigateur l’a accordée et a révélé le périphérique Realtek. |
| Capture micro physique | Un test de 4 s a effectivement ouvert le microphone Realtek puis fermé sa piste. RMS et crête mesurés à `0.0000`; aucun signal vocal détecté durant ce test. Ce résultat ne prouve pas une panne du périphérique, car aucune parole n’a été capturée dans l’échantillon. |
| Bibliothèques backend audio | Le backend ne capture pas le microphone : la capture est faite par le navigateur. Les dépendances backend ne contiennent pas de bibliothèque PortAudio/sounddevice. |
| Piper (état V2.6 avant rétablissement V2.7) | Test du moteur local direct connecté; synthèse FR et en-GB testée sans haut-parleurs. Le test UI échouait alors sur l’API active (CORS/connexion) et retournait un ancien état Piper `unavailable`; voir la correction et le test réel ci-dessous. |
| Sortie physique (état V2.6) | Non validée à cette étape : aucun WAV Piper n’avait été joué avec succès depuis l’interface; voir le test V2.7 ci-dessous. |
| Whisper | Recommandation d’essai : `tiny-q5_1` multilingue (31 MiB) sur CPU; modèle `base-q5_1` (57 MiB) comme comparaison précision. Les modèles non quantifiés réclament environ 273 MB (tiny), 388 MB (base), 852 MB (small), 2.1 GB (medium) et 3.9 GB (large) selon whisper.cpp. |
| Provenance/licence Whisper | Le dépôt ggerganov/whisper.cpp sur Hugging Face déclare MIT; la fiche indique SHA-1 `2827a03e495b1ed3048ef28a6a4620537db4ee51` pour tiny-q5_1. Le code whisper.cpp et le dépôt OpenAI Whisper déclarent MIT. Provenance : [dépôt de modèles whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp) et [projet whisper.cpp](https://github.com/ggml-org/whisper.cpp). |
| Installation Whisper | Aucun modèle téléchargé. 82 Gio sont libres sur C:, mais la mémoire disponible varie (0,80 Gio observé) et le prototype WASM testé précédemment était trop lent/imprécis; binaire natif et performances CPU non encore validés. |

Page ajoutée : `Diagnostic matériel` dans la navigation. Le test micro n’enregistre ni ne transmet les échantillons, s’arrête après 4 s, et son bouton d’arrêt ferme la piste. La lecture Piper propose le choix d’une sortie navigateur et distingue une lecture navigateur terminée d’un son physiquement entendu.

Le relevé PnP complémentaire distingue maintenant les endpoints présents (Realtek uniquement) des entrées Logitech historiques non présentes. Ces entrées ne sont pas comptées comme matériel disponible et ne justifient pas de désinstaller le pilote audio générique Windows.

## Diagnostic V2.7 — rétablissement backend et sortie Piper

| Vérification | Résultat observé |
|---|---|
| URL frontend/backend | Frontend `http://127.0.0.1:5173`; backend `http://127.0.0.1:8000`; le processus Uvicorn écoutait déjà sur `127.0.0.1:8000`. La route `GET /api/health` a répondu HTTP 200 `operational`. |
| API TTS | Le frontend appelle `POST /api/voice/tts/stream` avec `credentials: include`, JSON, `provider=local`, langue `fr-FR` ou `en-GB`, et `X-Atlas-Voice-Request: 1`. La route existe. |
| Cause exacte | Le POST retournait HTTP 401 `Authentification requise.`; `enforce_api_authentication` retournait directement avant la couche CORS. Le navigateur recevait donc une réponse sans `Access-Control-Allow-Origin` et affichait à tort un échec réseau/CORS générique. Ce n’était ni le port, ni l’URL, ni une route absente, ni un délai d’attente. |
| Correction backend | CORS local restreint à `http://127.0.0.1:5173` est maintenant enveloppant et ajoute les en-têtes aussi aux réponses d’erreur d’authentification. Après redémarrage, la même requête renvoie HTTP 401 avec `Access-Control-Allow-Origin` correct; l’interface expose désormais le vrai détail au lieu de le masquer. Aucune authentification n’a été contournée. |
| Authentification active | L’état initial était `configured=true`, `authenticated=false`; après connexion utilisateur propriétaire, le diagnostic a confirmé `authenticated=true`. Aucune authentification n’a été contournée et aucun secret n’a été communiqué. |
| Test de disponibilité | L’interface teste `GET /api/health` (timeout 5 s) avant toute demande TTS et affiche URL, état HTTP et erreurs réseau/CORS séparément. |
| WAV/lecture UI | Après authentification, la route réelle a généré les WAV Piper FR et en-GB; chacun a passé la vérification RIFF/WAVE et le décodage `AudioContext`. Les lectures navigateur ont terminé sur la sortie explicitement sélectionnée « Haut-parleur (Realtek(R) Audio) ». FR : 125 996 octets, 48 kHz, mono, 2,86 s. en-GB : 118 828 octets, 48 kHz, mono, 2,69 s. |
| Microphone V2.7 | Test physique de 4 s exécuté pendant que l’utilisateur parlait : entrée par défaut `Default - Microphone (Realtek(R) Audio)`, ID de piste `default`, 48 kHz, 2 canaux; piste `muted=false`, enabled avant arrêt, état final `ended`. AudioContext actif à 48 kHz, analyseur Float32 avec 40 lectures; RMS final 0,0137, crête 0,0675 (seuil 0,0030), signal détecté. L’AGC, la réduction de bruit et l’annulation d’écho étaient désactivés à la demande. Aucun échantillon conservé/transmis. Le volume de piste et le gain/mute maître Windows ne sont pas exposés par navigateur; le réglage Windows reste à vérifier manuellement. |
| Sortie physique | Lecture logicielle terminée pour les deux langues sur Realtek; l’utilisateur a confirmé avoir entendu les WAV français et anglais. Cette validation confirme l’audibilité lors de ces essais, pas la qualité phonétique ou l’intelligibilité générale. |
| Erreur d’interface | Après une modification de l’état de lecture par langue, le navigateur a affiché `ReferenceError: playbackState is not defined`. Le code courant ne contient que `playbackStates`; un rechargement complet a restauré la page diagnostic et l’erreur n’a pas été reproduite. Aucun correctif de source supplémentaire n’a été nécessaire. |
| Tests V2.7 | `python -m pytest -q` : **225 réussis**. `npm run build` : réussi (avertissement chunk Vite >500 kB). `npm run lint` : code 0; avertissement React existant dans `VoiceRecorderModule.tsx:529`. La route authentifiée a aussi été vérifiée manuellement via l’interface; les tests automatisés backend utilisent un flux WAV simulé. |

## Mise à jour V2.5

| Catégorie | Résultat |
|---|---|
| STT local | **Non installé / non opérationnel**. Aucun modèle Whisper sur la machine; aucun téléchargement effectué. Prototype WASM ancien trop lent: environ 92 s/3,9 s FR et 77 s/2,8 s EN. |
| Consentement STT | **Implémenté** dans l’interface. Aucun microphone de conversation ne démarre tant que l’accord du fournisseur sélectionné n’est pas coché. Révocation testée par build; arrêt réel non testé avec matériel. |
| Conversation complète | **Non validée**. Capture physique refusée par le navigateur actif; STT local absent; chaîne micro → STT → CORE → TTS sans preuve de bout en bout. |
| Piper TTS | Génération locale FR/en-GB mesurée antérieurement. Lecture dans l’application, intelligibilité et haut-parleurs non testés. |
| Barge-in | Optionnel, désactivé par défaut. Arrêt logiciel présent; aucun test de faux déclenchements, écho ou latence acoustique. |
| Enregistrements legacy | Aucun enregistrement trouvé dans la base active ni dossier configuré. Migrateur reprenable ajouté; dry-run, idempotence, reprise et intégrité testées sur fichiers temporaires. |
| Interface | Build frontend réussi après ajout du consentement. Le navigateur actif affiche le nouveau contrôle et bloque le micro non consenti. |

## Résultats V2.5 — tests réalisés

| Vérification | Résultat |
|---|---|
| Tests ciblés voix/chiffrement/migration | Inclus dans la suite backend complète |
| Suite backend complète | **223 réussis, 0 échec, 0 ignoré** |
| `npm run build` | Réussi; chunk `AtlasHologram` 558,62 kB, avertissement de taille déjà suivi |
| `npm run lint` | Code 0; avertissement React existant dans `VoiceRecorderModule.tsx:529` |
| Migration migration dry-run/apply | Tests temporaires réussis pour sèche, reprise après interruption, intégrité invalide |
| Permission microphone navigateur | Refusée dans le contexte partagé; aucune capture ni ouverture de permission contournée |
| Haut-parleurs | Non testés; aucune écoute de fichier Piper et aucun résultat audible déclaré |
| STT FR/EN réel | Non testé sans modèle/local ni permission micro |

## Validation

- **Tests automatisés** : la suite backend, les tests de migration AES-GCM et le build frontend distinguent le code vérifié.
- **Fichiers audio** : les WAV Piper ont été générés localement, sans écoute humaine.
- **Matériel physique** : aucun microphone, haut-parleur, STT ou barge-in validé.
- **Test non réalisable** : STT local complet, faute de modèle/installation compatible validée et faute d’autorisation micro.

Le niveau V2.5 reste **partiel**, pas opérationnel de bout en bout.

Date : 8 décembre 2026  
Les résultats distinguent explicitement tests automatisés, tests documentaires et tests matériels.

## Référence V2.3

| Vérification | Résultat observé |
|---|---|
| `python -m pytest tests\test_voice_commands.py tests\test_voice_recorder.py -q` | 19 réussis |
| `python -m pytest tests\test_v2_foundation.py tests\test_voice_commands.py tests\test_voice_recorder.py -q` après adaptation de la vérification de migration | 22 réussis |
| `python -m pytest -q` depuis `backend` | 212 réussis, 0 échec, 0 ignoré (résultat historique avant les changements V2.4); 780 avertissements |
| `npm run build` depuis `frontend` | Réussi, TypeScript et Vite; avertissement Vite sur le chunk hologramme de 558,62 kB |
| `npm run lint` depuis `frontend` | Code de sortie 0; un avertissement React `set-state-in-effect` sur l’affichage d’une erreur de chargement asynchrone du module Recorder |
| `git diff --check` | Réussi; aucune erreur d’espacement détectée |
| État de configuration fournisseur | Vérifié en n’affichant que des booléens : projet/identifiants Google absents; clé Deepgram, ElevenLabs et Cartesia absentes; STT/TTS locaux désactivés |
| Connexion à un fournisseur, transcription réelle ou synthèse cloud | Non testée; aucune requête API, aucun test de connexion fournisseur et aucune dépense |
| Microphone, reconnaissance en français/anglais, interruption acoustique, haut-parleurs | Non testés sur matériel. Le navigateur disponible était verrouillé sur l’écran de connexion; aucune authentification ni capture physique n’a été tentée. |
| Persistance réelle après redémarrage du backend/navigateur | Non testée de bout en bout; tests backend ciblés couvrent routes, droits et métadonnées, pas un redémarrage physique complet avec fichiers audio. |

## Résultats V2.4 — tests réalisés

| Vérification | Résultat observé |
|---|---|
| Tests ciblés `test_local_piper_tts.py` et `test_core.py` | 52 réussis |
| Suite backend complète `python -m pytest -q` | 219 réussis, 0 échec, 0 ignoré; 780 avertissements de dépréciation/dépendances |
| Migration testée après ajout d’une étape de downgrade pour v0012, v0011 et v0010 | Réussie; la base SQLite de test est réversible |
| `npm run build` | Réussi; chunk hologramme 558,62 kB, avertissement Vite existant |
| `npm run lint` | Code de sortie 0; avertissement React existant `set-state-in-effect` dans `VoiceRecorderModule.tsx` |
| Piper via `LocalPiperTTSProvider.test_connection()` et les modèles installés | Connecté; WAV fr-FR et en-GB générés réellement en local. Aucun fournisseur cloud appelé |
| Fichiers audio de synthèse | WAV reçu depuis stdout; test limité à la sortie du moteur, sans lecture des haut-parleurs ni validation navigateur |
| TTS local depuis l’API/UI | Route backend couverte par un test automatisé avec WAV simulé; interface compilée, mais playback utilisateur réel non essayé |
| Microphone, STT humain fr-FR/en-GB, interruption acoustique et haut-parleurs | Non testés sur le matériel |
| STT local | Toujours indisponible; le prototype Whisper WASM antérieur est trop lent et peu fiable |
| Enregistrements chiffrés | Tests backend inclus dans la suite complète; aucun enregistrement physique utilisateur, migration de legacy ou restauration après perte de clé testé |

## Interprétation

- Les tests prouvent la logique déterministe des commandes, la validation et les contrôles d’accès de l’API Recorder ainsi que le comportement de la migration dans une base de test. Piper a aussi synthétisé réellement les deux langues sur le poste; cela ne valide ni le microphone, ni la lecture navigateur, ni les haut-parleurs.
- Piper TTS est disponible par défaut si aucune préférence utilisateur n’est déjà enregistrée. L’essai réel a vérifié la génération audio en mémoire, pas sa lecture via les haut-parleurs. Le navigateur n’est pas utilisé automatiquement en repli; `speechSynthesis` reste un choix explicite dépendant du navigateur.
- Les fournisseurs TTS/STT cloud sont désactivés par défaut. La reconnaissance navigateur peut dépendre d’un service externe; l’application ne fixe pas `processLocally`.
- L’interruption UI TTS et le moniteur acoustique de barge-in sont implémentés, mais la latence et la résistance à l’écho/faux positifs n’ont pas été mesurées.
- Le double-clap n’est pas un mot de réveil. Il est activable explicitement, local et non testé en conditions acoustiques réelles.
- Aucune réussite matérielle ou fournisseur n’est simulée dans ce rapport.

## Commandes reproductibles

Depuis `backend` : `python -m pytest -q`
Depuis `frontend` : `npm run build` puis `npm run lint`

Ne pas activer un fournisseur cloud ni enregistrer des personnes sans configuration, permission, consentement et maîtrise du coût correspondants.
