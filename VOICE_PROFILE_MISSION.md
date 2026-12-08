# A.T.L.A.S. Voice & Creator Profile — rapport final de mission

## Livré dans cette tranche

- **Conversation vocale continue, facultative** : activation explicite dans les paramètres vocaux; soumission d’une transcription finale au formulaire CORE; lecture de la réponse; reprise de l’écoute après la lecture. Le navigateur conserve son arrêt de tour, Google utilise ses résultats finaux et Deepgram termine la capture après environ 1,2 s de silence détecté localement.
- **Contrôle et confidentialité** : indicateur micro avec arrêt direct dans le bandeau; arrêt en quittant le chat ou en masquant l’application; aucune écoute automatique après rechargement. Le barge-in, le wake word et l’écoute en arrière-plan ne sont pas ajoutés.
- **Profil relié à G.R.I.O.T.** : catégorie « Profil créateur », champ de date de révision et réponses locales du CORE pour les questions de profil. Seuls les éléments classés « fait » ou « déclaration », avec provenance HTTPS, non expirés et sans contradiction sont repris. Ils sont attribués à leurs sources et leur nature n’est pas présentée comme une vérification indépendante. Ces réponses ne sont pas envoyées aux fournisseurs IA.
- **Import explicite, sans synchronisation automatique** : les mémoires sont enregistrées explicitement dans G.R.I.O.T.; la clé commence par Projet, Expérience, Compétence, Formation, Certification ou Profil pour le filtrage thématique. L’expiration permet d’exclure un élément périmé, mais il n’y a pas encore de relecture automatique des sites ni de proposition d’écrasement à valider.

## Audit et importation du profil

- `https://exaucejacksonl.netlify.app/js/content.js` a répondu HTTP 200. La page d’accueil affiche surtout un état de chargement; le fichier JavaScript accessible expose les déclarations professionnelles retenues.
- 47 mémoires ont été persistées dans `backend/atlas.db` le 7 décembre 2026 : présentation (1), groupes de compétences (6), projets (10), expériences (3), formation/IPv6/langues (3) et certifications listées (24).
- Les 47 éléments sont classés `declaration`, portent la provenance HTTPS Netlify et la date de consultation. Aucun n’a été vérifié indépendamment; les certifications restent des déclarations du portfolio. Aucun CV, contact personnel ou coordonnée n’a été importé.
- Le site source complémentaire `https://exaucejacksonl.vercel.app` n’a pas résolu par DNS pendant les essais. Son contenu n’a donc pas été importé et les contradictions entre les deux portfolios ne peuvent pas être évaluées. Les variantes française/anglaise du contenu Netlify examinées ne présentaient pas de divergence sémantique évidente.

## Audit des moteurs locaux

- Environnement relevé : Windows 11 Pro, 7,9 Gio de RAM, interpréteur Pylance du projet en CPython 3.14 x64. Le matériel observé antérieurement est un Intel i5-8265U avec NVIDIA MX130 / Intel UHD 620.
- L’environnement Python contient le client Google Cloud Speech, mais pas `torch`, `faster-whisper`, `ctranslate2`, Piper ou openWakeWord. `cmake` et le compilateur `cl` ne sont pas disponibles.
- **STT** : [`whisper.cpp`](https://github.com/ggml-org/whisper.cpp) est sous MIT, annonce Windows et CPU, et publie des empreintes mémoire modèles; il est un candidat raisonnable à mesurer, mais ne peut pas être compilé dans l’environnement actuel sans outils de build. [`faster-whisper`](https://github.com/SYSTRAN/faster-whisper) annonce Python ≥3.9 et des optimisations CPU int8, mais ses dépendances natives et roues Python 3.14 n’ont pas été validées ici; les benchmarks publiés ne sont pas extrapolés à cet i5.
- **TTS** : les poids [`Kokoro-82M`](https://huggingface.co/hexgrad/Kokoro-82M) sont annoncés Apache-2.0; la documentation officielle liste le français (une voix) et l’anglais britannique. Son exécution locale et les droits des voix doivent encore être vérifiés. Le Piper actuel de l’Open Home Foundation est GPL-3.0 et les licences des voix varient; l’ancien dépôt `rhasspy/piper` est archivé.
- Aucun moteur, modèle ou paquet local n’a été installé ni activé. Aucun résultat de performance ou de reconnaissance réelle n’est revendiqué.

## Validation G.R.I.O.T. et confidentialité

- Lecture du stockage réel : 47 mémoires `creator_profile`, toutes en `declaration`, provenance Netlify datée et aucune contradiction active parmi les entrées importées.
- Essais locaux sur ces données : les questions de projets retournent les 10 projets; celles d’expérience retournent les 3 expériences; une question anglaise sur les projets est reconnue; une question sur les distinctions absentes reçoit une réponse locale indiquant l’absence de source. Les réponses citées identifient la nature déclarative, l’URL et la date.
- Le filtrage a été corrigé pour classer un sujet d’après le préfixe de la clé G.R.I.O.T., et non les mots communs du texte : les titres de certifications contenant « Project » ou « Work » ne sont plus confondus avec des projets ou expériences.
- Les tests automatisés couvrent source HTTPS, date, classification, expiration, contradictions, absences et questions de profil en français/anglais. Le routeur fournisseur est remplacé par un stub qui échoue si appelé : les réponses de profil, d’absence et de contradiction restent locales (`provider=atlas`, `mode=local`). Aucun appel fournisseur n’a été nécessaire pour ces validations. La session HTTP actuelle n’est pas authentifiée; un essai d’ouverture de conversation a reçu `401 Unauthorized`.
- Le backend a été redémarré avec le code courant; `GET /api/health` répond `operational`, schéma `ready`, sécurité `configured`. Après redémarrage, les 47 entrées sont toujours présentes, toutes classées `declaration`; les 10 projets sont encore retrouvés avec leur source et leur date.
- Suite backend complète après les corrections : `163 passed`. `npm run build` frontend réussit (inclut `tsc -b`); Vite signale un chunk supérieur à 500 kB. `npm run lint` termine avec code 0 mais signale un avertissement `react-hooks(exhaustive-deps)` préexistant dans `frontend/src/App.tsx:2138` (`stopSpeaking`). Aucun script de tests frontend n’est configuré dans `package.json`. `git diff --check` est propre et Pylance ne signale aucun diagnostic dans `identity.py`.

## Essais vocaux matériels et limites

- L’application prend en charge Google Cloud Speech-to-Text V2 (flux `fr-FR` ou `en-GB`), Deepgram STT, ainsi que Google Cloud TTS, ElevenLabs et Cartesia. Ces intégrations exigent leurs configurations réelles; les tests simulés ne prouvent pas la capture micro, la reconnaissance ou l’audibilité.
- Essai matériel manuel rapporté par l’utilisateur : pour le test français, la transcription obtenue était « Hello, microphone test »; pour le test anglais, le même texte. Le français n’est donc pas validé. Le TTS a signalé une erreur et aucun son intelligible n’a été confirmé; le fournisseur/cause précis de cette erreur n’a pas été isolé.
- L’interface affichait `ERREUR VOCALE` / `Failed to fetch`; le journal backend montre `POST /api/conversations` en `401 Unauthorized` sans session authentifiée. Les échanges successifs et l’interruption n’ont pas abouti (`rien` selon le test manuel). Le mode continu reste facultatif dans l’interface, mais son exécution réelle n’a pas été validée; l’essai du mode texte sans voix n’a pas été fait.
- Le portfolio Vercel reste à réessayer lorsque son DNS est disponible. La session API authentifiée, le TTS audible, les tours successifs, l’interruption et le mode texte sans voix restent à valider.
- Les moteurs locaux étudiés plus haut (whisper.cpp/faster-whisper pour STT, Kokoro/Piper pour TTS) ne sont ni installés ni activés. Aucun coût, benchmark ni qualité de reconnaissance locale n’est revendiqué.
