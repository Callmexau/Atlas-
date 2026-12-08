# A.T.L.A.S. V2.3 — État audio

Date : 8 décembre 2026

## Livré dans le dépôt

- Vocabulaire déterministe de commandes vocales, français/anglais normalisé, priorité des commandes, appariement explicite et confirmation des demandes d’arrêt sensibles.
- Enregistreur avec consentement, catégories, tags, recherche, écoute, export, correction et suppression confirmée. Métadonnées SQLite; fragments de récupération IndexedDB; audio stocké localement.
- Réveil acoustique optionnel par double-clap local. Ce n’est pas un mot de réveil et il n’est pas activé par défaut.
- Moniteur local de prise de parole durant la synthèse, réglage utilisateur et fermeture explicite des flux concurrents. Barge-in désactivé par défaut.
- États visuels de l’orbe pour veille, confidentialité, microphone coupé, REC et pause; les états d’urgence et d’erreur conservent leur priorité.
- Mode texte et synthèse navigateur préservés; adaptation aux sessions voix existantes plutôt que reconstruction du chat.

## Ce qui n’est pas démontré opérationnel

- Aucun essai physique microphone, reconnaissance fr-FR/en-GB, interruption pendant réponse, sortie haut-parleurs ou qualité vocale.
- Aucun fournisseur cloud configuré/essayé; aucun moteur local STT/TTS installé.
- Aucune validation de taux de faux positifs, d’écho, de bruit ambiant, de performances longues ou de reprise après redémarrage complet.
- Aucun mot de réveil local, service audio central, synchronisation multi-appareils ou indépendance du PC principal.
- Les enregistrements audio locaux ne sont pas chiffrés au repos; IndexedDB peut être incomplet après fermeture brutale.

## Références et validation

- Architecture et flux : [ATLAS_AUDIO_ARCHITECTURE.md](./ATLAS_AUDIO_ARCHITECTURE.md)
- Comparaison sans dépense : [ATLAS_STT_TTS_COMPARISON.md](./ATLAS_STT_TTS_COMPARISON.md)
- Réveil et critères d’acceptation : [ATLAS_WAKE_ENGINE_SPEC.md](./ATLAS_WAKE_ENGINE_SPEC.md)
- Résultats détaillés : [ATLAS_VOICE_VALIDATION.md](./ATLAS_VOICE_VALIDATION.md)
- Code : `backend/app/modules/voice_commands.py`, `backend/app/modules/voice_recorder.py`, `backend/app/modules/voice.py`, `frontend/src/App.tsx`, `frontend/src/modules/VoiceRecorderModule.tsx`, `frontend/src/modules/doubleClapWake.ts`, `frontend/src/modules/bargeInMonitor.ts`.

Dernière validation : backend **212/212 tests réussis**; build frontend réussi avec
avertissement de chunk Vite; lint frontend terminé avec un avertissement React
(`set-state-in-effect`). Aucun test frontend automatisé ni essai matériel.

**Statut global : partiel, automatisation backend ciblée en place; fonctionnement matériel non validé.**
