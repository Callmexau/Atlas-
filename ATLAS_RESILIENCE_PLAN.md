# A.T.L.A.S. Resilience Plan

## Modes

| Composant | Mode normal | Mode dégradé | Reprise |
|---|---|---|---|
| Backend | Boucle locale opérationnelle | Base non prête ou arrêt SENTINEL | Relancer, vérifier migration/santé |
| Auth | Cookie propriétaire valide | 401/503 | Reconnexion ou reconfiguration hash |
| Fournisseur IA | Routeur avec fallback configuré | Erreur explicite/fournisseur indisponible | Retenter selon politique transitoire |
| Voix STT | Navigateur/cloud configuré | Erreur ou texte désactivé | Continuer en mode texte |
| Voix TTS | Fournisseur navigateur/cloud | Erreur audible | Désactiver synthèse, conserver texte |
| Mémoire | SQLite opérationnel | Aucune persistance après migration échouée | Sauvegarde/restauration |
| Conseil | Trois spécialistes selon configuration | Aucun fournisseur ou timeout | Diagnostic administrateur |
| Bureau | Permissions explicites | Action refusée | Ne pas relancer sans permission |
| Multiappareil | Non implémenté | Contrôle local uniquement | Définir une architecture future |

## Sauvegarde

Aucune procédure de sauvegarde/restauration vérifiée automatiquement n’est actuellement livrée. Avant toute modification destructive ou migration :

1. Arrêter les écritures.
2. Copier `backend/atlas.db`.
3. Conserver les variables d’environnement sans leurs secrets.
4. Exécuter les migrations sur une copie.
5. Valider santé, authentification et données G.R.I.O.T.
6. Conserver la possibilité de revenir sur le commit précédent.

## Test de reprise

- Redémarrage backend : prouvé pour la santé et G.R.I.O.T.
- Suite backend finale : 190 tests réussis.
- Rejeu d’opération : partiel via RecoveryManager.
- Corruption SQLite : non exécuté.
- Panne DNS/TLS : non exécuté.
- Panne fournisseur : tests unitaires présents, pas d’essai tiers réel.
- Coupure PC : non vérifié.
- Conflit multiappareil : non implémenté.

## Limites

Le système ne garantit pas une disponibilité permanente. Les composants cloud, DNS, réseau, fournisseurs et matériel restent des dépendances externes non contrôlées.
