# Données de référence versionnées

Ce dossier contient les données qui doivent survivre à la perte du cache du moteur (`engine/data/`, non versionné).

## `fpl_ep/<saison>/gw<NN>.json`

Le xP officiel de FPL (`ep_next` de `bootstrap-static`) tel qu'il était affiché **avant la deadline** de la journée. FPL ne publie pas cet historique : c'est la seule base honnête pour comparer notre modèle au xP FPL sur la saison en cours. Le xP archivé après coup contient le résultat de la journée.

- Écrit automatiquement par `python -m fpl_edge build` juste après la capture, et resynchronisé dans les deux sens par `python -m fpl_edge reference`.
- Une capture faite à la deadline ou après n'est jamais enregistrée.
- Pour une même journée, la capture la plus tardive faite avant la deadline l'emporte. Des valeurs identiques ne réécrivent jamais le fichier.
- Aucun fichier n'est jamais supprimé. Sur un cache vide, les fichiers sont réimportés dans le store avec leur heure de capture d'origine.
- Champs : `season`, `gw`, `captured_at` et `deadline` (UTC), `source`, `n` (nombre de joueurs), `ep` (code joueur FPL → xP).

Ne modifiez pas ces fichiers à la main : ce sont des relevés, pas des paramètres.
