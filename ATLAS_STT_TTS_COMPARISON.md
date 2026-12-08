# A.T.L.A.S. — Comparatif STT/TTS sans dépense — état V2.5

État : moteurs locaux évalués sur cette machine; aucun fournisseur cloud appelé, aucun compte ni dépense. Aucun modèle Whisper téléchargé. Les offres et prix évoluent; liens officiels consultés le 8 décembre 2026.

## Options comparées

| Option | STT | TTS | Coût / dépendances | Confidentialité et adéquation |
|---|---|---|---|---|
| API vocale du navigateur | `SpeechRecognition`; support limité et traitement parfois serveur selon le navigateur | `speechSynthesis` et voix locales du navigateur/OS | Pas de clé ATLAS; nécessite un navigateur compatible | Le STT n’est pas présumé local. L’interface exige désormais un consentement audio explicite, distinct pour le fournisseur sélectionné, avant toute capture de conversation. |
| Google Cloud | Speech-to-Text V2 | Cloud Text-to-Speech | Projet, identifiants et facturation; prix selon durée/quantité, quotas gratuits variables | Adaptateurs backend présents; aucune configuration locale exploitable ni test live observé. Audio/texte transmis à Google. |
| Deepgram | API `listen` (requête traitée comme transcription après capture, pas streaming client-serveur temps réel dans l’adaptateur actuel) | Non raccordé dans le routeur de l’application | Clé et modèle; tarification à l’usage, crédits promotionnels éventuels | Adaptateur présent mais désactivé/non configuré; données audio transmises au fournisseur. |
| ElevenLabs | Non raccordé pour STT | Flux TTS | Clé, profil vocal et modèle; l’offre gratuite affichée est soumise aux conditions et limites du fournisseur | Adaptateur présent, clé absente localement; texte envoyé au fournisseur. |
| Cartesia | Non raccordé dans le routeur actuel | Flux TTS | Clé, voix et modèle; offre/crédits affichés par l’éditeur susceptibles de changer | Adaptateur présent mais désactivé/non configuré; texte envoyé au fournisseur. |
| whisper.cpp WASM | Prototype `tiny` sur la machine | Non | Paquet npm 1.0.3 déclaré MIT; modèle requis séparément | Mesure locale antérieure sur parole synthétique : environ 92 s pour 3,9 s de français et 77 s pour 2,8 s d’anglais, avec transcription française incorrecte. Aucun fichier de modèle n’est installé; le prototype exige du PCM float32, sans conversion depuis le WebM/Opus actuel. Non intégré comme STT utilisable. |
| Piper 1.9.0 | Non | Synthèse neuronale locale fr-FR/en-GB | Installé dans `%LOCALAPPDATA%\Atlas\Audio`; modèles locaux et calcul CPU | Intégré comme fournisseur backend local par défaut. WAV fr-FR/en-GB générés réellement; essais précédents : 19,45 s pour 60,38 s d’audio FR, 9,29 s pour 34,3 s EN. Lecture et intelligibilité physiques non validées. Piper upstream est GPL-3.0-or-later; vérifier conformité de redistribution et licences/attributions des modèles. |

## Capacités matérielles observées

- Processeur Intel Core i5-8265U, 4 cœurs/8 threads; environ 7,85 Gio de RAM, dont 0,88 Gio libres lors de l’audit.
- NVIDIA MX130 (2 Gio) et Intel UHD 620; aucune chaîne CUDA de développement ni compilation native whisper.cpp confirmée.
- Windows expose un microphone et des haut-parleurs Realtek en état OK. Le navigateur actif refuse toutefois l’accès au microphone; aucun test physique n’a été fait.
- Les fichiers Piper installés comprennent `fr_FR-upmc-medium.onnx` et `en_GB-northern_english_male-medium.onnx`; ils sont mono, 22 050 Hz. Le modèle français déclare les voix Jessica/Pierre (speaker 0/1); la voix anglaise est Northern English Male.

## Recommandation

1. **Sans frais ni clé, dès maintenant :** conserver le mode texte comme base; proposer `speechSynthesis` du navigateur uniquement lorsque l’utilisateur choisit cette option et qu’une voix compatible est présente. Le STT navigateur ne doit pas être décrit comme local ou privé sans vérification spécifique au navigateur.
2. **Voie locale retenue :** Piper est intégré pour le TTS et sa génération audio fr-FR/en-GB a été testée sur le PC. Reste à valider la lecture dans le navigateur, les haut-parleurs, le redémarrage du backend et les performances sous charge. Aucun STT local n’est activé : le prototype Whisper WASM est trop lent et peu fiable sur cette machine.
3. **Hybride à consentement explicite :** aucun STT navigateur, Google ou Deepgram ne démarre sans accord audio explicite pour le fournisseur sélectionné. Les adaptateurs Cloud restent désactivés par défaut; configuration, plafonds de dépense, test de connexion et révocation sont séparés du consentement d’envoi.

**Choix retenu pour cette tranche :** Piper local est le TTS par défaut si aucune préférence n’est sauvegardée; les fournisseurs cloud sont désactivés et aucun n’a été appelé. Le navigateur n’est pas invoqué automatiquement si Piper échoue; `speechSynthesis` reste sélectionnable explicitement. Mode texte toujours disponible; double-clap et barge-in restent locaux et optionnels. Le STT local est bloqué jusqu’à l’installation et la validation d’un modèle et d’un décodeur compatibles. Les performances comparatives autres que les mesures ci-dessus ne sont pas évaluées.

## Sources officielles

- [MDN — SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) : support limité; certains navigateurs utilisent un service de reconnaissance serveur. `processLocally` et les packs locaux sont dépendants du navigateur.
- [MDN — SpeechSynthesis](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis) : voix exposées par l’appareil/navigateur et commandes de lecture.
- [Google — Speech-to-Text pricing](https://cloud.google.com/speech-to-text/pricing) et [Text-to-Speech pricing](https://cloud.google.com/text-to-speech/pricing).
- [Deepgram — pricing](https://deepgram.com/pricing).
- [ElevenLabs — pricing](https://elevenlabs.io/pricing).
- [Cartesia — pricing](https://cartesia.ai/pricing).
- [whisper.cpp — dépôt et licence](https://github.com/ggml-org/whisper.cpp).
- [Piper — dépôt, moteur local et licence](https://github.com/OHF-Voice/piper1-gpl).

Les informations commerciales ci-dessus sont un instantané des pages officielles et ne constituent ni un devis ni une garantie de gratuité.
