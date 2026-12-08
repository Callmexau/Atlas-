# A.T.L.A.S. — Rapport de validation vocale V2.5

Date : 8 décembre 2026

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
