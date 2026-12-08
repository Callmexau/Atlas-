# A.T.L.A.S. V2.5 — critères de validation vocale

La présence d’un adaptateur ou la réussite d’un test simulé ne prouve pas une
conversation vocale utilisable. La V2.5 n’est validée qu’après réussite des critères
physiques et de confidentialité ci-dessous.

| Étape | Critère d’acceptation | État observé |
|---|---|---|
| 1. Matériel et modèles | Inventaire CPU/RAM/GPU, microphone, sortie audio, modèles installés et provenance vérifiés | **Audit réalisé** : i5-8265U, 7,85 Gio RAM (0,88 Gio libres lors de l’audit), MX130 2 Gio; périphériques Realtek présents. Permission micro du navigateur refusée. Piper FR/EN présent; aucun modèle Whisper installé. |
| 2. STT local FR/EN | Modèle sous licence connue, décodage du format de capture, transcription exploitable, latence mesurée et traitement local | **Non disponible** : prototype whisper.cpp WASM mesuré à environ 92 s pour 3,9 s de français et 77 s pour 2,8 s d’anglais; aucun modèle installé, conversion WebM/Opus → PCM absente. |
| 3. Consentement audio distant | Aucun STT navigateur/Cloud ne capture avant consentement explicite et révocable par fournisseur | **Protection ajoutée dans l’interface** : consentement par fournisseur, désactivé par défaut; révocation interrompt les pistes et invalide les demandes micro en attente. Validation matérielle restante. |
| 4. TTS Piper | Génération locale FR/en-GB, lecture dans l’application, intelligibilité et latence confirmées sur haut-parleurs | **Génération locale vérifiée antérieurement** : WAV FR et EN produits; lecture et intelligibilité physiques non vérifiées. |
| 5. Conversation complète | Micro → STT local → CORE avec contexte → texte → Piper → sortie audible; aucun doublon et erreurs récupérables | **Non validée** : l’étape STT local manque; le microphone n’a pas été autorisé. |
| 6. Interruption et reprise | Barge-in expérimental, arrêt audible immédiat, annulation, absence de double réponse et reprise mesurée | **Non validé sur matériel** : arrêt logiciel disponible; moniteur acoustique optionnel désactivé par défaut, écho/faux déclenchements non mesurés. |
| 7. Confidentialité et états | Pas d’écoute au lancement; mute/privé arrêtent la capture; orbe et indicateurs reflètent les états réels | Activation microphone toujours explicite; tests physiques de mute, privé, veille et orbe requis. |
| 8. Enregistrements legacy | Audit à blanc; signature, taille, hash, copie AES-GCM déchiffrée et vérifiée avant remplacement; reprise sûre | **Commande ajoutée et testée en base temporaire** : audit par défaut, `--apply` explicite, commit par enregistrement, idempotence et reprise testées. Aucune migration locale exécutée. |
| 9. Données locales | Inventorier enregistrements et rapporter les éléments impossibles à migrer | **Aucune donnée trouvée à migrer** : base configurée sans table `voice_recordings`, répertoire d’enregistrements absent. |
| 10. Tests et non-régression | Suite backend, frontend build/lint, fichiers audio, matériel physique, chiffrement et restauration clairement séparés | Référence avant V2.5 : 219 tests backend réussis. Résultats après changements consignés dans `ATLAS_VOICE_VALIDATION.md`; matériel non testé. |

## Preuves requises avant déclaration V2.5 opérationnelle

- Enregistrer les versions du navigateur/OS, la langue et le périphérique, sans conserver
  de voix privée ni de secret dans les rapports.
- Vérifier séparément les tests automatisés, les fichiers audio, l’autorisation réelle du
  microphone et la sortie entendue sur haut-parleurs.
- Confirmer que le navigateur ne capture rien sans consentement STT, que sa révocation
  arrête la piste, et qu’aucun microphone ne démarre au lancement.
- Mesurer la latence et la précision FR/EN sur un jeu audio local; ne pas confondre
  synthèse d’un WAV avec lecture audible.
- Tester l’interruption répétée, les faux positifs, l’écho et la reprise avant d’activer
  le barge-in automatiquement.
- Pour la migration, sauvegarder la clé DPAPI avec une procédure de restauration vérifiée;
  exécuter d’abord l’audit à blanc et examiner chaque élément signalé.

## Commandes de vérification

Depuis `backend` : `python -m pytest -q`
Audit migration sans écriture : `python -m app.modules.voice_migration`
Migration explicite : `python -m app.modules.voice_migration --apply`
Depuis `frontend` : `npm run build` puis `npm run lint`

Le STT local, la conversation vocale complète, la lecture physique Piper et les
interruptions acoustiques restent des critères bloquants. Ne pas annoncer la V2.5
opérationnelle avant leurs validations réelles.
