# A.T.L.A.S. backend

## Lancement

```powershell
cd backend
python -m pip install -r requirements.txt
copy .env.example .env
python run.py
```

L'API est disponible sur `http://127.0.0.1:8000`. Documentation interactive: `http://127.0.0.1:8000/docs`.

## DESKTOP CONTROL (Windows)

Le backend étant local et lié à `127.0.0.1`, A.T.L.A.S. DESKTOP peut exécuter des actions Windows typées sans donner de shell à CORE. Dans le module DESKTOP, le propriétaire autorise chaque application et chaque dossier accessible. Les recherches sont bornées aux seuls dossiers autorisés; les chemins reçus d’une intention ne sont jamais exécutés comme commandes.

Le module sait découvrir les raccourcis du menu Démarrer et les exécutables référencés par les clés Windows « App Paths » et « Uninstall ». Il peut ouvrir des applications, des URL HTTP(S) publiques, des fichiers autorisés et des dossiers accordés, et rechercher des fichiers audio/vidéo/documents. Une fermeture d’application nécessite une confirmation distincte et reste une demande WM_CLOSE; A.T.L.A.S. ne confirme pas que la fenêtre s’est effectivement fermée ou que la lecture d’un média a commencé. Seuls les processus démarrés directement par A.T.L.A.S. et encore suivis peuvent être contrôlés. Les permissions persistent dans la migration `0007_desktop_control`; l’arrêt d’urgence SENTINEL bloque les actions.

La sélection d’un dossier se fait par son chemin local dans l’interface; aucun explorateur du disque entier n’est lancé. macOS, Linux, l’automatisation de pages web, le suivi des onglets et la confirmation de lecture audio/vidéo ne sont pas implémentés.
