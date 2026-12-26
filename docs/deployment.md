# Déploiement et rafraîchissement automatique

Détails d'exploitation du site en production. Le README en donne le résumé ; les procédures de récupération des données sont dans `docs/data-operations.md`.

## 1. Déploiement Vercel

**En ligne depuis le 2026-12-17 : https://fpl-analytics-web.vercel.app** (projet Vercel `fpl-analytics-web`, importé par le propriétaire du dépôt). Procédure suivie, à refaire pour un nouveau projet :

1. Sur vercel.com : **Add New… → Project**, puis importer le dépôt GitHub `fpl-analytics`. Si Vercel ne le voit pas, autoriser son application GitHub sur ce dépôt privé.
2. **Root Directory = `web`**. Vercel détecte deux applications (`engine` et `web`) et propose le mode « Services » : choisir **Import single project** sur `web` (Next.js), et ne pas ajouter le `vercel.json` qu'il suggère à la racine. Garder les commandes proposées (installation depuis `package-lock.json`, build `next build`).
3. Aucune variable d'environnement : toutes les données sont dans `web/data/`.
4. **Deploy**. Le build génère environ 715 pages en 1 à 2 min.

Ce qui est déployé :
- le site Next.js. Version de Node : champ `engines` de `web/package.json` (≥ 20.9) ; Vercel prend alors la dernière version majeure disponible et l'indique par un avertissement sans gravité. En local, `.nvmrc` = 24.
- la route `/api/entry/[id]` (Next.js), qui lit une équipe sur l'API publique FPL ;
- la route `/api/live/[id]` (Next.js, lot 8), qui calcule les points en direct d'une équipe à partir de l'API publique FPL. Chaque instance garde les réponses de FPL en mémoire quelques instants (`web/src/lib/fpl.ts` : 30 s pour les points et les matchs, 5 min pour la liste des joueurs et la composition, 30 s pour le résumé de l'équipe et ses rangs sur Live et My Team, 10 min pour les informations de ligues) : la page, qui se met à jour chaque minute pendant les matchs, ne multiplie pas les appels à FPL. Rien n'est stocké ;
- les routes `/api/leagues/[entry]` et `/api/league/[id]` (Next.js, lot 9), qui lisent les ligues d'une équipe et calculent le classement en direct d'une ligue. Une ligue demande un appel à FPL par équipe (50 au plus, 8 à la fois), gardé 6 h en mémoire : la composition ne change plus après la deadline. Le classement de FPL est gardé 2 min ;
- la route `/api/gameweek` (Next.js, lot 11), les scores de la journée pour la page Fixtures, sans ID FPL. Elle lit les mêmes réponses de FPL gardées 30 s : elle n'ajoute presque aucun appel ;
- la fonction Python `/api/optimize` (`web/api/optimize.py`) :
  - Python 3.14, imposé par `web/.python-version` : c'est la version des tests du moteur, dont `web/api/_ilp.py` est une copie identique ;
  - dépendances `web/requirements.txt`, avec des wheels Linux vérifiées pour glibc 2.34 ;
  - durée maximale 60 s. L'optimiseur s'arrête bien avant : 7 s pour le plan, 3 s pour la comparaison avec un Wildcard (constantes `PLAN_SECONDS` et `WILDCARD_SECONDS`). Coupé par la limite, il rend son meilleur plan avec l'écart prouvé au meilleur plan possible (`proven_gap`), et le site l'affiche ;
  - fichiers `data/players.json` et `data/meta.json` inclus par `web/vercel.json`.

Vérifié en production le 2026-12-17 :
- pages `/`, `/captain`, `/scout`, `/planner`, `/teams`, `/backtest`, une fiche joueur et une fiche équipe : 200, aucun `NaN`, `undefined` ni `null` dans le texte affiché ; adresses inconnues et fiche joueur inconnue : 404 ;
- `GET /api/entry/1` : 200 et 15 joueurs ; `abc` : 400 ; `999999999` : 404 ;
- `POST /api/optimize` : 200. Les fichiers `data/*.json` sont donc bien inclus dans la fonction. Plan sur 3 GW optimal en 2,3 s. Sur 6 GW, l'équipe 1 atteint la limite de 20 s : 261,3 ou 261,22 points selon l'appel, pour un optimum de 261,3 (prouvé en 16 s en local). Le site l'indique (« Best plan found within the time limit ») ; un horizon plus court se résout plus vite. Équipe de 14 joueurs : 400 ;
- parcours complet dans le navigateur (« Load my team », puis « Plan transfers » avec comparaison des chips) : plan, chips, Wildcard et Free Hit affichés, aucune erreur dans la console ;
- un push sur `main` (`21f4f52`) a redéployé le site seul, en moins d'une minute.

Ensuite, chaque push sur `main` redéploie le site, y compris ceux du robot (intégration Git de Vercel). Le secret `VERCEL_DEPLOY_HOOK` n'est donc pas nécessaire.

## 2. Rafraîchissement automatique

`.github/workflows/refresh.yml` tourne trois fois par jour (programmé à 01:17, 06:17 et 17:17 UTC, démarré souvent plusieurs heures plus tard : voir `docs/data-operations.md`, section 4), et à la demande depuis l'onglet Actions (cases à cocher : relancer aussi le backtest, ou tout faire sans rien publier). **Il est actif depuis le 2026-12-17**, avec l'accord du propriétaire du dépôt. Il avait été suspendu le 2026-12-07, le temps de sécuriser la publication et de rendre les builds reproductibles. Le 17 décembre, avant l'activation, deux lancements manuels ont publié la GW16, puis vérifié qu'un second passage ne republie rien.

- Étapes : tests → `fetch` → (`backtest`) → `build` → `reference` → `export` → `check` → `publish`. Une étape en échec arrête tout : rien n'est publié.
- `publish` (`engine/fpl_edge/publish.py`) ne committe que `web/data/` et `engine/reference/`. Il ne publie aucune suppression ni aucun commit où seuls les horodatages ou les temps de calcul du solveur changent. Il revalide les snapshots, fait un `git pull --rebase` avant le push et ne force jamais. Avec `--dry-run`, il détaille les fichiers et les champs qui seraient publiés. `tools/repro_check.py` produit le même rapport pour deux exports quelconques.
- Le cache `engine/data` est conservé entre les exécutions (`actions/cache`), donc une exécution normale prend ~10 min. Après 7 jours sans exécution, GitHub purge le cache et le premier `fetch` repart de zéro (quelques heures). Les backtests publiés et la référence xP sont conservés.
- Actions épinglées par SHA, Python 3.14.3 et dépendances exactes (`engine/requirements.lock`), permission `contents: write` seulement. Contrôle hors ligne : `python engine/tools/workflow_check.py`.
- Avec l'intégration Git de Vercel, le push déclenche le redéploiement. Secret optionnel `VERCEL_DEPLOY_HOOK` : à créer seulement si le projet Vercel n'est pas relié au dépôt par Git.
- Procédures (lancement manuel, cache froid, restauration, conflits) : `docs/data-operations.md`.
