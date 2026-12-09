# A.T.L.A.S. V2.8 — critères de validation matériel et vocal

La présence d’un adaptateur ou la réussite d’un test simulé ne prouve pas une
conversation vocale utilisable. La V2.8 n’est validée qu’après réussite des critères
physiques et de confidentialité ci-dessous.

| Étape | Critère d’acceptation | État observé |
|---|---|---|
| 0. Permissions | Windows, application bureau et permission de site vérifiés séparément | **Vérifié** : consentement microphone Windows HKCU/HKLM `Allow`; permission site initialement `denied`, puis accordée à la suite d’un test lancé explicitement. |
| 1. Matériel et modèles | Inventaire CPU/RAM/GPU, microphone, sortie audio, modèles installés et provenance vérifiés | **Audit réalisé** : Windows 11 Pro build 26300, i5-8265U, 7,85 Gio RAM, MX130 2 Gio et UHD 620; endpoints présents : micro et haut-parleur Realtek. Les nœuds Logitech sont historiques. Piper FR/EN présent; Whisper tiny-q5_1 installé avec licence/hash vérifiés. Ollama installé; modèle CORE absent à cause d’un NXDOMAIN du blob officiel. |
| 1a. Test micro | Capture après permission, niveau mesuré en direct, arrêt, aucun buffer conservé | **Réussi physiquement** : entrée Realtek par défaut, 48 kHz/2 canaux, AudioContext running, 40 lectures, RMS 0,0137/crête 0,0675, signal détecté; piste arrêtée après 4 s. Gain/mute Windows non accessible au navigateur, à contrôler manuellement. |
| 1b. Test sortie | WAV Piper généré/décodé, puis lu manuellement sur sortie choisie et audition confirmée | **Réussi pour le test court** : après connexion propriétaire, WAV FR (125 996 octets, 48 kHz, mono, 2,86 s) et en-GB (118 828 octets, 48 kHz, mono, 2,69 s) générés et décodés; lecture logicielle terminée sur « Haut-parleur (Realtek(R) Audio) » et audition des deux confirmée par l’utilisateur. |
| 2. STT local FR/EN | Modèle sous licence connue, décodage du format de capture, transcription exploitable, latence mesurée et traitement local | **Partiel** : whisper.cpp CPU reçoit un WAV PCM mono 16 kHz. Fichiers Piper synthétiques FR/EN traités; tiny est plus rapide/léger que base, mais la précision FR est insuffisante et aucune voix humaine V2.8 n’a été validée. |
| 3. Consentement audio distant | Aucun STT navigateur/Cloud ne capture avant consentement explicite et révocable par fournisseur | **Protection ajoutée dans l’interface** : consentement par fournisseur, désactivé par défaut; révocation interrompt les pistes et invalide les demandes micro en attente. Validation matérielle restante. |
| 4. TTS Piper | Génération locale FR/en-GB, lecture dans l’application, intelligibilité et latence confirmées sur haut-parleurs | **Test court V2.7 confirmé** : les WAV de diagnostic ont été générés, décodés et entendus sur Realtek. Une réponse de la nouvelle chaîne V2.8 n’a pas été générée, le modèle CORE étant absent. |
| 5. Conversation complète | Micro → STT local → CORE avec contexte → texte → Piper → sortie audible; aucun doublon et erreurs récupérables | **Bloquée/non validée** : Ollama est en loopback et sans cloud, mais le modèle Qwen n’a pas pu être téléchargé, car l’hôte officiel du blob échoue en DNS. Aucun fallback distant. |
| 6. Interruption et reprise | Barge-in expérimental, arrêt audible immédiat, annulation, absence de double réponse et reprise mesurée | **Non validé sur matériel** : arrêt logiciel disponible; moniteur acoustique optionnel désactivé par défaut, écho/faux déclenchements non mesurés. |
| 7. Confidentialité et états | Pas d’écoute au lancement; mute/privé arrêtent la capture; orbe et indicateurs reflètent les états réels | Activation microphone toujours explicite; tests physiques de mute, privé, veille et orbe requis. |
| 8. Enregistrements legacy | Audit à blanc; signature, taille, hash, copie AES-GCM déchiffrée et vérifiée avant remplacement; reprise sûre | **Commande ajoutée et testée en base temporaire** : audit par défaut, `--apply` explicite, commit par enregistrement, idempotence et reprise testées. Aucune migration locale exécutée. |
| 9. Données locales | Inventorier enregistrements et rapporter les éléments impossibles à migrer | **Aucune donnée trouvée à migrer** : base configurée sans table `voice_recordings`, répertoire d’enregistrements absent. |
| 10. Tests et non-régression | Suite backend, frontend build/lint, fichiers audio, matériel physique, chiffrement et restauration clairement séparés | **231 tests backend réussis**; `npm run build` réussi (avertissement chunk Vite >500 kB); `npm run lint` code 0 avec un avertissement React préexistant. Whisper traité des WAV Piper synthétiques. Aucun test de conversation physique V2.8, microphone humain ou interruption n’a été réalisé. |

## Preuves requises avant déclaration V2.8 opérationnelle

- Enregistrer les versions du navigateur/OS, la langue et le périphérique, sans conserver
  de voix privée ni de secret dans les rapports.
- Vérifier séparément les tests automatisés, les fichiers audio, l’autorisation réelle du
  microphone et la sortie entendue sur haut-parleurs.
- Confirmer que le navigateur ne capture rien sans consentement STT, que sa révocation
  arrête la piste, et qu’aucun microphone ne démarre au lancement.
- Mesurer la latence et la précision FR/EN sur un jeu audio local; ne pas confondre
  synthèse d’un WAV avec lecture audible.
- Répéter des lectures plus longues et mesurer leur latence/intelligibilité; les phrases
  de diagnostic FR et en-GB sont déjà audibles sur Realtek.
- Le test micro de 4 s a détecté un signal non nul (RMS 0,0137, crête 0,0675); le
  répéter si le périphérique, les permissions ou les réglages changent.
- Tester l’interruption répétée, les faux positifs, l’écho et la reprise avant d’activer
  le barge-in automatiquement.
- Pour la migration, sauvegarder la clé DPAPI avec une procédure de restauration vérifiée;
  exécuter d’abord l’audit à blanc et examiner chaque élément signalé.

## Commandes de vérification

Depuis `backend` : `python -m pytest -q`
Audit migration sans écriture : `python -m app.modules.voice_migration`
Migration explicite : `python -m app.modules.voice_migration --apply`
Depuis `frontend` : `npm run build` puis `npm run lint`

La précision STT humaine, le CORE local complet, la conversation physique et les
interruptions acoustiques restent des critères bloquants. Ne pas annoncer la V2.8
opérationnelle avant leurs validations réelles.
