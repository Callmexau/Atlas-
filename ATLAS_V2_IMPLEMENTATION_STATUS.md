# A.T.L.A.S. V2 — État d’implémentation

Date : 8 décembre 2026

## Fondations implémentées

- CORE V2 modulaire sous `backend/app/modules/core_v2.py`.
- Statut central `/api/v2/core/status`.
- Registre persisté des capacités.
- Tâches persistantes avec plan, étapes, états, opération idempotente et approbation.
- Mémoire unifiée préparée dans `atlas_unified_memories`.
- Appareils et sessions persistants dans SQLite.
- Révocation individuelle d’appareil et révocation globale des sessions persistantes.
- Migration additive réversible `0010_v2_foundation`.
- Classifications SENTINEL des routes V2.
- Adaptation des contrôles login/logout/session au stockage persistant.

## Fonctionnel vérifié

- Migration idempotente, réversible et préservant les données V1 : testé.
- Création et dédoublonnage de tâches : testé.
- Approbation obligatoire pour les demandes sensibles : testé.
- Mise à jour de tâches/étapes : testé.
- Recherche mémoire unifiée : testé.
- Appareils, sessions et révocation : testé.
- Suite backend complète : 193 tests réussis.
- Frontend : build réussi; lint termine avec un avertissement React Hooks préexistant.
- Backend live redémarré : santé opérationnelle, schéma prêt, 47 mémoires G.R.I.O.T. toujours présentes.

## Modules V1 préservés

- G.R.I.O.T.
- Jeux locaux.
- Bureau Windows.
- Council.
- Calendrier et tâches.
- Voix.
- Knowledge.
- Traduction.
- Musique.
- Perception image.
- SENTINEL/Recovery/GUARDIAN.

La présence de ces modules n’est pas transformée en garantie live; leurs états réels restent ceux du registre.

## Limites restantes

- Personnalité 2.0.0 structurée et injectée, mais cohérence réelle non évaluée sur des
  conversations live ou plusieurs fournisseurs.
- Session vocale continue et interruption manuelle disponibles côté interface; barge-in
  vocal, wake word local, fournisseurs STT/TTS configurés et tests matériels manquent.
- Le CORE central n’est pas indépendant du PC.
- Aucun serveur distant ou téléphone central n’a été déployé.
- Les sessions persistantes sont locales à SQLite.
- La synchronisation et les conflits entre appareils ne sont pas résolus.
- Les étapes ne déclenchent pas encore automatiquement les adaptateurs spécialisés.
- La mémoire unifiée n’a pas migré les données G.R.I.O.T., conversations, préférences ou actions existantes.
- Aucun chiffrement au repos n’a été ajouté.
- GUARDIAN reste in-process.
- Aucun ledger append-only cryptographique n’est livré.
- Les tests voice matériel, PDF/vidéo et fournisseur live restent hors portée de cette tranche.

## État des capacités

- Opérationnel : CORE/chat, G.R.I.O.T., jeux, traduction texte, sécurité locale.
- Partiel : Desktop Windows, Voix, Perception, Council, Knowledge.
- Indisponible : moteurs locaux, PDF/DOCX/vidéo centralisés.
- Non vérifié live : fournisseurs externes, voix matérielle, infrastructure distante.

