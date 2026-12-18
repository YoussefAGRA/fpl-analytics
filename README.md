# FPL Edge

Analyse Fantasy Premier League à partir de données réelles uniquement : projections de points sur 1 à 6 journées, capitanat, valeur cachée, vulnérabilité des équipes, optimiseur de transferts (ILP), Free Hit et puces, import de votre équipe par ID FPL, et un backtest walk-forward publié tel quel, échecs compris.

- `engine/` : moteur Python (collecte, modèles, simulation Monte Carlo, backtest, optimiseur, export JSON).
- `web/` : application Next.js (App Router, TypeScript, Tailwind, Recharts), pages générées statiquement depuis les snapshots `web/data/*.json`. Une fonction Python Vercel (`web/api/optimize.py`) fait tourner l'optimiseur pour n'importe quel ID FPL.
- `.github/workflows/refresh.yml` : rafraîchissement quotidien (moteur → snapshots vérifiés → commit sûr → redéploiement). **Actif** depuis le 2026-12-17 (suspendu du 7 au 17 décembre).
- `engine/reference/` : xP FPL relevé avant chaque deadline, versionné (voir son README).
- `docs/step0-report.md` : sources, architecture validée et direction artistique « Floodlit ».
- `docs/data-operations.md` : mise à jour, récupération et restauration des données, règles de travail avec le robot.
- `docs/phase-2-plan.md` : plan de la phase 2 et état du lot 0.

## Installation sur Fedora

Testé sous Windows 11 (Python 3.14, Node 24). Les commandes ci-dessous visent Fedora 41 ou plus récent ; elles n'ont pas encore été exécutées sur une machine Fedora.

```bash
sudo dnf install -y git python3 python3-devel gcc gcc-c++ nodejs npm
python3 --version   # 3.11 minimum (le moteur a été validé en 3.14)
node --version      # 20.9 minimum pour Next.js 16
```

Si la version de Node fournie par Fedora est trop ancienne : `sudo dnf module list nodejs`, ou installez Node 22/24 via [fnm](https://github.com/Schniz/fnm).

### 1. Moteur

```bash
cd engine
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.lock && pip install --no-deps -e .   # versions exactes, celles du CI
python -m pytest -q          # 128 tests ; celui marqué "network" est sauté sans cache local
```

`pip install -e '.[dev]'` installe à la place les dernières versions compatibles (`requirements.txt`) ; pour mettre à jour le lock, voir `docs/data-operations.md`.

Le cache de collecte (`engine/data/`, SQLite) n'est pas versionné. Au premier lancement, tout est récupéré :

```bash
python -m fpl_edge fetch      # FPL, vaastav, archive Understat, football-data, photos, FotMob
python -m fpl_edge backtest   # walk-forward sur 5 saisons, ~25 min
python -m fpl_edge build      # modèles + 20 000 simulations sur 6 journées, ~4 min
python -m fpl_edge reference  # synchronise la référence xP FPL versionnée (engine/reference/)
python -m fpl_edge export     # écrit web/data/*.json (les backtests déjà publiés ne sont jamais écrasés par du vide)
python -m fpl_edge check      # vérifie que les snapshots sont publiables
# ou tout d'un coup : python -m fpl_edge all (fetch, build, backtest, export ; build met déjà à jour engine/reference), puis check
```

Le premier `fetch` est volontairement lent : FotMob est lu à raison d'une page toutes les ~3 s (environ 520 matchs ; ici environ 3 h). Les lancements suivants ne récupèrent que les nouveautés (~6 min). Chaque étape est idempotente et peut être relancée.

Variables d'environnement utiles :

| Variable | Défaut | Rôle |
|---|---|---|
| `FPL_EDGE_DATA` | `engine/data` | Emplacement du cache SQLite |
| `FPL_EDGE_OUT` | `web/data` | Destination des snapshots JSON |
| `FPL_EDGE_REFERENCE` | `engine/reference` | Référence versionnée (xP FPL avant deadline) |
| `FPL_EDGE_SIMS` | `20000` | Nombre de simulations Monte Carlo |
| `FPL_EDGE_UA` | user agent identifiable | User agent HTTP |
| `FPL_EDGE_MY_IDS` | vide | IDs FPL dont le plan de transferts est précalculé |

### 2. Application web

```bash
cd web
node --version               # voir .nvmrc (24) ; minimum 20.9, imposé par engine-strict (.npmrc)
npm ci                       # versions exactes de package-lock.json
npm run dev                  # http://localhost:3000
```

Le planificateur (« Mon équipe », Wildcard, Free Hit) appelle l'optimiseur Python. En local, lancez-le dans un second terminal, venv du moteur activé (PuLP et HiGHS y sont déjà installés) :

```bash
source ../engine/.venv/bin/activate
npm run api                  # sert POST /api/optimize sur 127.0.0.1:8787 ; next dev y redirige les appels
```

Version de production locale :

```bash
npm run build                # ~715 pages statiques, ~1 min
npm start
```

`npm run build` ne fait pas tourner l'optimiseur : en production locale (`next start`), « Mon équipe » ne fonctionne qu'une fois déployé sur Vercel, ou avec `npm run dev` + `npm run api`.

## Déploiement Vercel

**En ligne depuis le 2026-12-17 : https://fpl-analytics-web.vercel.app** (projet Vercel `fpl-analytics-web`, importé par le propriétaire du dépôt). Procédure suivie, à refaire pour un nouveau projet :

1. Sur vercel.com : **Add New… → Project**, puis importer le dépôt GitHub `fpl-analytics`. Si Vercel ne le voit pas, autoriser son application GitHub sur ce dépôt privé.
2. **Root Directory = `web`**. Vercel détecte deux applications (`engine` et `web`) et propose le mode « Services » : choisir **Import single project** sur `web` (Next.js), et ne pas ajouter le `vercel.json` qu'il suggère à la racine. Garder les commandes proposées (installation depuis `package-lock.json`, build `next build`).
3. Aucune variable d'environnement : toutes les données sont dans `web/data/`.
4. **Deploy**. Le build génère environ 715 pages en 1 à 2 min.

Ce qui est déployé :
- le site Next.js. Version de Node : champ `engines` de `web/package.json` (≥ 20.9) ; Vercel prend alors la dernière version majeure disponible et l'indique par un avertissement sans gravité. En local, `.nvmrc` = 24.
- la route `/api/entry/[id]` (Next.js), qui lit une équipe sur l'API publique FPL ;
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

## Rafraîchissement automatique

`.github/workflows/refresh.yml` tourne chaque jour à 06:17 UTC, et à la demande depuis l'onglet Actions (cases à cocher : relancer aussi le backtest, ou tout faire sans rien publier). **Il est actif depuis le 2026-12-17**, avec l'accord du propriétaire du dépôt. Il avait été suspendu le 2026-12-07, le temps de sécuriser la publication et de rendre les builds reproductibles. Le 17 décembre, avant l'activation, deux lancements manuels ont publié la GW16, puis vérifié qu'un second passage ne republie rien.

- Étapes : tests → `fetch` → (`backtest`) → `build` → `reference` → `export` → `check` → `publish`. Une étape en échec arrête tout : rien n'est publié.
- `publish` (`engine/fpl_edge/publish.py`) ne committe que `web/data/` et `engine/reference/`. Il ne publie aucune suppression ni aucun commit où seuls les horodatages ou les temps de calcul du solveur changent. Il revalide les snapshots, fait un `git pull --rebase` avant le push et ne force jamais. Avec `--dry-run`, il détaille les fichiers et les champs qui seraient publiés. `tools/repro_check.py` produit le même rapport pour deux exports quelconques.
- Le cache `engine/data` est conservé entre les exécutions (`actions/cache`), donc une exécution normale prend ~10 min. Après 7 jours sans exécution, GitHub purge le cache et le premier `fetch` repart de zéro (quelques heures). Les backtests publiés et la référence xP sont conservés.
- Actions épinglées par SHA, Python 3.14.3 et dépendances exactes (`engine/requirements.lock`), permission `contents: write` seulement. Contrôle hors ligne : `python engine/tools/workflow_check.py`.
- Avec l'intégration Git de Vercel, le push déclenche le redéploiement. Secret optionnel `VERCEL_DEPLOY_HOOK` : à créer seulement si le projet Vercel n'est pas relié au dépôt par Git.
- Procédures (lancement manuel, cache froid, restauration, conflits) : `docs/data-operations.md`.

## Ce que dit le backtest

Walk-forward sur 5 saisons (2022-23 à 2026-27, 155 journées, 62 457 prévisions), chaque prévision faite uniquement avec ce qui était connu avant la deadline. Chiffres du modèle du lot 1.1 (calibration, `docs/phase-2-plan.md`) ; le site les affiche après le prochain passage du workflow avec `backtest=true`. Sur les 109 journées où le xP officiel de FPL est disponible de façon équitable :

| Méthode | Erreur moyenne (pts) | Corrélation de rang |
|---|---|---|
| FPL Edge | 1,82 | 0,488 |
| xP FPL (publié avant la deadline) | 2,11 | 0,364 |
| Forme récente | 2,05 | 0,390 |
| xG seul | 1,87 | 0,391 |

Le lot 1.1 a retiré l'essentiel du biais (−0,32 → −0,06 point par joueur et par match) : la corrélation de rang et l'erreur quadratique s'améliorent, mais l'erreur moyenne augmente un peu (1,78 → 1,82 sur ces 109 journées), car une prévision sans biais vise la moyenne, plus haute que la médiane sur des points très asymétriques. Limites connues, affichées dans l'application : le module de matchups n'apporte rien et reste désactivé ; les joueurs chers restent un peu sous-estimés ; le modèle d'équipe reste un peu moins bon que les bookmakers (log-loss 0,981 contre 0,968). Le xP archivé de FPL contient une fuite (il intègre le résultat de la journée) : il est montré à part et jamais classé.

## Sources et politesse

API officielle FPL, archive vaastav/Fantasy-Premier-League, cache Understat (worldfootballR_data), football-data.co.uk et pages publiques de matchs FotMob (jamais `/api/`, respect de robots.txt, une requête toutes les ~3 s, matchs terminés mis en cache définitivement). Sofascore, FBref et Understat en direct ne sont pas utilisés (bloqués ou hors ligne ; aucun contournement).
