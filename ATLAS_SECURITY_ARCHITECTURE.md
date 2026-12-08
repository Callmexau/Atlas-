# A.T.L.A.S. Security Architecture

## Périmètre

Architecture vérifiée dans le backend FastAPI, le frontend React, le stockage SQLite, SENTINEL, G.R.I.O.T., le Conseil, la voix, les outils bureau et Recovery.

## Trust boundaries

1. Navigateur vers API locale.
2. API vers sessions propriétaire.
3. CORE vers fournisseurs externes.
4. Conseil vers modèles sans outils.
5. Bureau vers dossiers, applications et processus Windows.
6. G.R.I.O.T. vers données persistantes.
7. Voix vers STT/TTS cloud ou navigateur.
8. Recovery vers opérations en cours.

## Contrôles présents

- Loopback obligatoire pour les routes API.
- Session HttpOnly/SameSite Strict.
- Mot de passe PBKDF2-SHA256 et verrouillage de connexion.
- Origines frontend autorisées.
- Arrêt d’urgence persistant.
- Classification HTTP dans SENTINEL.
- Blocage des formulations de contournement.
- Permissions bureau explicites.
- Confirmation indépendante pour fermeture d’application.
- Clé d’idempotence mutative optionnelle.
- Guardian indépendant avec seuil d’anomalies et statut propriétaire.
- Redaction des secrets dans les événements.
- Réponse locale du profil sans fournisseur.
- Aucun outil d’exécution dans les rôles du Conseil.

## Contrôles absents ou insuffisants

- Chaîne cryptographique append-only des journaux.
- Sandbox isolée et réseau sortant fermé pour agents.
- Allowlist réseau unique pour fournisseurs.
- Budget quotidien persistant.
- Sauvegarde/restauration chiffrée vérifiée.
- MFA et identité interappareil.
- Identité cryptographique pour chaque agent.
- Revue humaine centralisée pour toutes les modifications CORE/sécurité.

## Interactions d’arrêt

SENTINEL persiste l’arrêt dans SQLite. GUARDIAN surveille les décisions et peut qualifier une suspension critique après répétition d’anomalies ou événement critique. Le propriétaire doit valider toute levée après la persistance de l’état.

