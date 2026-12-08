# A.T.L.A.S. — Spécification du réveil et de l’interruption audio

Date : 8 décembre 2026
État : double-clap local et moniteur de barge-in implémentés; aucun wake word local ni validation acoustique physique.

## Fonction disponible aujourd’hui

Le mécanisme appelé « réveil local » est un détecteur de double-clap, pas la reconnaissance du mot « A.T.L.A.S. ». Il n’est jamais activé au chargement. L’utilisateur l’active depuis la page Voix, après quoi le navigateur demande une permission microphone. Les échantillons sont traités localement avec Web Audio et ne sont ni enregistrés, ni envoyés au backend, ni transmis à un fournisseur.

Le détecteur examine les crêtes et l’énergie RMS dans une bande haute, exige deux transitoires séparés dans une fenêtre bornée, expose un seuil réglable et applique une période de refroidissement. Une détection arrête le flux local avant d’activer la conversation vocale continue. Un claquement, un bruit sec ou un son dans les haut-parleurs peut produire un faux positif; l’anti-écho n’est pas validé.

## Interruption pendant le TTS (« barge-in »)

- Opt-in indépendant, **désactivé par défaut**; le réglage survit dans `localStorage`.
- N’ouvre un second flux microphone que durant la synthèse d’une conversation continue et avec voix active, micro non coupé et mode privé inactif.
- Filtrage passe-haut/passe-bas et mesure RMS locale; seuil configurable et durée minimale de parole détectée.
- Après détection, fermeture du moniteur, annulation TTS locale (`speechSynthesis.cancel()` ou annulation du flux) puis relance de l’écoute continue si l’état de session l’autorise.
- L’enregistreur et la veille double-clap sont exclus pendant l’ouverture de ce moniteur. Démarrage, arrêt, mode privé, coupure microphone et onglet masqué invalident aussi une ouverture asynchrone en attente.
- Cette détection de niveau n’est pas une VAD robuste : musique, bruit, écho ou paroles du TTS peuvent être confondus avec une intervention humaine.

## Contrats de sécurité et états

1. **Off par défaut** : pas d’écoute ambiante ni d’accès microphone au démarrage.
2. **Indicateur** : l’interface indique veille double-clap ou microphone actif pendant le barge-in; l’orbe signale veille, confidentialité, micro coupé, REC et pause.
3. **Révocation locale** : décocher, couper le micro, activer le mode privé, arrêter d’urgence ou masquer l’onglet ferme les pistes audio/AudioContext.
4. **Pas d’autorité** : une détection ne peut qu’interrompre la parole et démarrer une session vocale déjà autorisée; elle ne valide aucune action sensible.
5. **Pas de promesse matériel** : le message d’interface indique explicitement que la détection n’est pas testée sur le matériel réel.

## Cible avant d’ajouter un vrai mot de réveil

Un moteur wake-word futur devra être choisi selon sa licence, le support français/anglais, son empreinte CPU, le fonctionnement entièrement local, les modèles distribuables et la documentation des faux positifs. Il devra utiliser un état explicite `off → permission → armed → detected → session → off`, un arrêt visible, un arrêt au masquage, un verrou contre plusieurs flux simultanés, un indicateur persistant et aucun accès réseau au signal de veille.

## Critères d’acceptation avant annonce de disponibilité

- Essais physiques séparés pour micro intégré, casque et haut-parleurs; aucune déduction à partir d’un build.
- Mesurer précision/rappel en français et anglais, latence, faux réveils par heure, écho et bruit ambiant sur un jeu de scénarios documenté.
- Vérifier l’arrêt immédiat par commande UI, mode privé, micro coupé, sortie de page, masquage, erreur permission et arrêt d’urgence.
- Vérifier l’absence de réseau pendant la veille, y compris au niveau navigateur/OS, et l’absence d’enregistrement involontaire.
- Tester conflits avec STT, TTS, REC et onglets multiples; confirmer qu’un seul chemin détient le micro à la fois.
- Laisser le réglage désactivé par défaut jusqu’à validation et consentement explicite.

## Code concerné

- `frontend/src/modules/doubleClapWake.ts`
- `frontend/src/modules/bargeInMonitor.ts`
- `frontend/src/App.tsx`
- `frontend/src/components/AtlasHologram.tsx`

**État final :** double-clap local et barge-in sont présents dans le code; le wake word reste absent, et aucun test matériel, acoustique ou anti-écho n’a été effectué.
