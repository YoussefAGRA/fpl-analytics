# FPL Edge

**Projections Fantasy Premier League construites sur des données réelles, et évaluées sans complaisance.**

FPL Edge prévoit les points de chaque joueur sur les six prochaines journées, recommande un capitaine, optimise les transferts de votre propre équipe et publie la performance de ses prévisions sur cinq saisons, échecs compris.

**Site en ligne : [fpl-analytics-web.vercel.app](https://fpl-analytics-web.vercel.app)** · mis à jour automatiquement trois fois par jour

---

## Fonctionnalités

| Page | Contenu |
|---|---|
| **Live** `/live` | Vos points pendant la journée, lus sur FPL : bonus provisoire tiré des BPS, remplacements automatiques dès qu'ils sont certains, capitaine passé au vice-capitaine, joueurs déjà passés, en jeu et à jouer, rang officiel, scores des matchs. Mis à jour chaque minute pendant les matchs |
| **My team** `/team` | Votre équipe FPL (par ID) face aux projections : meilleur XI et capitaine de la prochaine journée avec la distribution de ses points, ordre du banc, points attendus sur six journées avec blessures, rotation, blanks, doubles et calendrier, échanges « et si » et comparaison de joueurs calculés dans le navigateur, transferts et chips, rang et valeur de la saison |
| **Leagues** `/leagues` | Vos mini-ligues pendant la journée : classement avec les points en direct, capitaine, chip et joueurs restants de chaque équipe (50 premières), votre équipe face à celle d'un rival sur le terrain, et ce que chaque match vous rapporte par rapport à la moyenne de la ligue |
| **Fixtures** `/fixtures` | Scores de la journée en cours avec buteurs, passeurs, cartons rouges et bonus (provisoire tant que FPL ne l'a pas attribué), mis à jour chaque minute pendant les matchs ; score prédit de chaque match des six prochaines journées |
| **Accueil** `/` | Capitaine recommandé et le détail de ses points attendus, pronostics de la journée (score prédit et scores exacts les plus probables), meilleurs choix par poste, joueurs « dus » |
| **Captain** `/captain` | Classement des capitaines à partir de milliers de matchs simulés, choix populaires et différentiels |
| **Planner** `/planner` | Import de votre équipe par ID FPL, plan de transferts optimal sur 1 à 6 journées selon vos réglages (joueurs à garder, à vendre ou à ne jamais acheter, argent à garder, hits, joueurs réguliers), plan des chips (quelle puce jouer et quelle semaine, chips perdues après la GW19), calendrier de la saison (doubles et blanks), Wildcard et meilleur XI Free Hit |
| **Scout** `/scout` | Tous les joueurs projetés sur six journées, graphe de vulnérabilité par poste, avantages de matchup, joueurs « dus » |
| **Teams** `/teams` | Difficulté du calendrier selon notre modèle, et points faibles de chaque défense |
| **Fiches** `/players/[id]`, `/teams/[id]` | Historique, projections et profil de tir de chaque joueur et de chaque équipe |
| **Backtest** `/backtest` | Performance des projections journée par journée sur cinq saisons, face au xP officiel de FPL |
| **Guide** `/guide` | Pour une première visite : la semaine en cinq étapes, dans un stade en 3D que l'on traverse en faisant défiler la page, et quinze mots expliqués avec les chiffres de la semaine |

Les quatre premières pages sont dans la barre du bas sur téléphone ; les autres s'ouvrent par « More », et sont toutes dans la barre latérale sur ordinateur. Votre ID FPL est demandé une seule fois : il reste sur votre appareil et sert à toutes les pages.

## Performance

Chaque prévision est refaite comme à l'époque (*walk-forward*) : pour chaque journée de 2022-23 à 2026-27, les modèles ne voient que ce qui était connu avant la deadline. Sur les 110 journées où le xP officiel de FPL est disponible dans les mêmes conditions :

| Méthode | Erreur moyenne (points) | Corrélation de rang |
|---|---:|---:|
| **FPL Edge** | **1,83** | **0,487** |
| xG seul | 1,87 | 0,392 |
| Forme récente | 2,05 | 0,390 |
| xP officiel FPL | 2,11 | 0,365 |

- Notre classement des joueurs bat celui du xP FPL sur 98 % de ces journées.
- Biais quasi nul : −0,06 point par joueur et par match sur l'ensemble des cinq saisons (156 journées, 62 855 prévisions).
- Les probabilités de gros score (8 points ou plus) sont fiables à 2 points près pour 6 groupes de prévisions sur 8.

Les modèles, le protocole, le traitement du xP FPL et toutes les mesures sont décrits dans [`docs/methodology.md`](docs/methodology.md). Les pistes écartées, lot par lot, sont dans [`docs/phase-2-plan.md`](docs/phase-2-plan.md).

## Comment ça marche

```mermaid
flowchart LR
    S["Sources<br/>API FPL · vaastav · Understat<br/>football-data · FotMob"] --> F["fetch<br/>store SQLite"]
    F --> M["Modèles<br/>équipes · minutes · production"]
    M --> MC["Simulation<br/>Monte Carlo"]
    MC --> E["export<br/>web/data/*.json"]
    E --> W["Site Next.js<br/>pages statiques"]
    W --> V["Vercel"]
    V --> O["/api/optimize<br/>optimiseur ILP"]
    GH["GitHub Actions<br/>01:17, 06:17 et 17:17 UTC"] -.-> F
```

- **Modèle d'équipes.** Dixon-Coles ajusté sur un mélange de buts (35 %) et de xG (65 %), avec une décroissance temporelle (demi-vie de 240 jours). Il donne les buts attendus, les probabilités de score et les clean sheets. Le score affiché est le score le plus probable du résultat le plus probable : sur les matchs passés, il donne le bon résultat dans 53 % des cas, contre 40 % pour le score exact le plus probable, presque toujours 1–1.
- **Cotes des bookmakers.** Quand les cotes d'un match sont publiées avant la deadline (en général pour la prochaine journée), ses buts attendus mélangent ceux des cotes (70 %) et ceux du modèle d'équipes (30 %). Ce dosage est choisi sur les scores des saisons passées. Les cotes de clôture, fixées après la deadline, ne servent que de point de comparaison.
- **Minutes.** Un modèle logistique prédit la titularisation à partir des 15 derniers matchs de l'équipe (titularisations récentes, série d'absences, prix, poste). Il est complété par les probabilités de jouer 60 minutes ou d'entrer en jeu. Quand FPL signale qu'un joueur revient d'une blessure ou d'une suspension, les matchs manqués sortent de son historique et un facteur de reprise s'applique à son premier match : un titulaire qui revient est titulaire une fois sur deux, et non plus quelques fois sur cent.
- **Production offensive.** npxG et xA par 90 minutes, pondérés dans le temps et ramenés vers un a priori poste × prix, puis convertis en buts et passes FPL par des facteurs propres à chaque poste.
- **Simulation.** 20 000 tirages par défaut de chaque match, avec le barème FPL complet : temps de jeu, buts, passes, clean sheets, buts encaissés, arrêts, contributions défensives, bonus, cartons. Ils donnent l'espérance de points et les probabilités de 8 et 10 points ou plus. Les tirages sont reproductibles : à données égales, le résultat est identique.
- **Optimiseur.** Programme linéaire en nombres entiers (PuLP + HiGHS) sur 1 à 6 journées : budget, 3 joueurs par club, transferts gratuits, hits et puces. Chaque plan indique son écart d'optimalité prouvé. Vos réglages s'y ajoutent : joueurs à garder ou à exclure, argent à garder en banque, hits sur tout le plan, et une option qui préfère les joueurs réguliers. Elle s'appuie sur l'écart-type simulé des points de chaque joueur, calibré sur trois saisons.
- **Chips.** Pour les chips qui vous restent, le plan des chips choisit la semaine de chacune dans la fenêtre. Il suit les règles FPL : deux jeux de chips par saison, ceux de la première moitié perdus après la GW19, une chip par semaine et pas deux Free Hit de suite. Une chip qui expire est jouée dans la fenêtre. Une chip qui peut attendre n'y est placée que sur une double ou une blank gameweek. Les meilleurs calendriers sont résolus en entier, chips en place, et le meilleur est recommandé.

## Démarrage rapide

### Prérequis

| Outil | Version |
|---|---|
| Python | 3.11 minimum, validé en 3.14 (CI) et 3.15 (Fedora 45) |
| Node.js | 20.9 minimum, 24 recommandé (`web/.nvmrc`), validé aussi en 22 (Fedora 45) |
| Git | toute version récente |

Sous Fedora :

```bash
sudo dnf install -y git python3 python3-devel gcc gcc-c++ nodejs npm
```

Les commandes d'installation, de test et de build de cette section (pas la collecte des données ni les serveurs de développement) sont exécutées telles quelles sur la dernière Fedora par le workflow [`readme-fedora.yml`](.github/workflows/readme-fedora.yml), dans un conteneur `fedora:latest`. Le 2026-12-20, sur Fedora 45 (Python 3.15, Node 22) : installation, 219 tests du moteur (le seul test ignoré a besoin d'un cache local), build du site et 22 tests de l'interface passent. Le projet est aussi validé sous Windows 11 et sur Ubuntu 24.04 (CI). Si la version de Node fournie par la distribution est trop ancienne, installez Node 24 avec [fnm](https://github.com/Schniz/fnm).

### Moteur

```bash
cd engine
python3 -m venv .venv
source .venv/bin/activate                # Windows : .venv\Scripts\activate
pip install -r requirements.lock         # versions exactes, identiques à la CI
pip install --no-deps -e .
python -m pytest -q                      # 230 tests (1 ignoré sans cache local)
```

Le store (`engine/data/`) n'est pas versionné. Un premier lancement collecte tout :

```bash
python -m fpl_edge fetch       # collecte : FPL, vaastav, archive Understat, football-data, photos, FotMob
python -m fpl_edge build       # modèles et simulations sur 6 journées (2 à 4 min)
python -m fpl_edge backtest    # walk-forward sur 5 saisons (~15 à 25 min)
python -m fpl_edge export      # snapshots JSON dans web/data/
python -m fpl_edge check       # vérifie que les snapshots sont publiables
```

Le premier `fetch` est volontairement lent : FotMob est lu à raison d'une page toutes les 3 secondes environ, soit près de 3 heures pour environ 520 matchs. Les suivants ne récupèrent que les nouveautés, en quelques minutes. Chaque étape peut être relancée sans risque.

### Application web

```bash
cd web
npm ci                         # versions exactes de package-lock.json
npm run dev                    # http://localhost:3000
```

Le Planner appelle l'optimiseur Python. En local, lancez-le dans un second terminal, avec le venv du moteur activé :

```bash
npm run api                    # POST /api/optimize sur 127.0.0.1:8787, relayé par next dev
```

Build de production : `npm run build` (environ 715 pages statiques, 1 à 2 minutes), puis `npm start`.

Tests de l'interface (Playwright, sur le build de production) : `npx playwright install chromium` une fois, puis `npm run test:ui`. Avec Chrome déjà installé sur la machine, `PW_CHANNEL=chrome npm run test:ui` évite ce téléchargement.

Sous Fedora, que Playwright ne prend pas officiellement en charge, il télécharge son Chromium pour Ubuntu. Celui-ci a besoin de ces bibliothèques :

```bash
sudo dnf install -y nss nspr atk at-spi2-atk cups-libs libdrm libxkbcommon libXcomposite libXdamage libXfixes libXrandr mesa-libgbm pango cairo alsa-lib
```

### Configuration

| Variable | Défaut | Rôle |
|---|---|---|
| `FPL_EDGE_DATA` | `engine/data` | Emplacement du store SQLite |
| `FPL_EDGE_OUT` | `web/data` | Destination des snapshots JSON |
| `FPL_EDGE_REFERENCE` | `engine/reference` | Référence versionnée du xP FPL avant deadline |
| `FPL_EDGE_SIMS` | `20000` | Nombre de simulations Monte Carlo |
| `FPL_EDGE_UA` | identifiant du projet | User agent des requêtes HTTP |
| `FPL_EDGE_MY_IDS` | vide | IDs FPL dont le plan de transferts est précalculé |

Pour travailler sans toucher aux vraies données, pointez `FPL_EDGE_DATA`, `FPL_EDGE_OUT` et `FPL_EDGE_REFERENCE` vers une copie.

## Données et mise à jour

Le workflow [`refresh.yml`](.github/workflows/refresh.yml) tourne trois fois par jour sur GitHub Actions, à 01:17, 06:17 et 17:17 UTC. GitHub démarre ces passages plusieurs heures plus tard (entre 4 h 40 et 9 h en décembre 2026), et les horaires en tiennent compte : celui de la nuit vise les deadlines de 11:00 UTC, celui du soir reprend les cotes de l'après-midi. Le backtest n'est relancé qu'au passage du matin. Il enchaîne : tests → `fetch` → `backtest` (s'il est dû) → `build` → `reference` → `export` → `check` → `publish` → garde-fou. Le site se redéploie automatiquement sur Vercel à chaque publication.

Garde-fous :
- une étape en échec arrête tout, et rien n'est publié ;
- un backtest publié n'est jamais remplacé par un résultat vide ou moins complet ;
- le backtest est relancé automatiquement chaque mois. Si l'erreur du modèle augmente de plus de 0,02 point sur les mêmes journées, l'ancien backtest reste la référence et le passage échoue, ce qui déclenche une alerte ;
- seuls `web/data/` et `engine/reference/` sont commités, sans suppression ni push forcé ;
- aucun commit quand seuls les horodatages changent ;
- actions épinglées par SHA, dépendances exactes, permissions minimales.

Un lancement manuel peut aussi recalculer le backtest (`backtest=true`), accepter après examen un backtest refusé par le garde-fou (`accept_backtest=true`), ou tout exécuter sans rien publier (`dry_run=true`).

## Sources

| Source | Utilisation | Accès |
|---|---|---|
| [API officielle FPL](https://fantasy.premierleague.com) | Joueurs, prix, calendrier, saison en cours | API publique |
| [vaastav/Fantasy-Premier-League](https://github.com/vaastav/Fantasy-Premier-League) | Historique par journée des saisons passées | Archive GitHub |
| Understat, via [worldfootballR_data](https://github.com/JaseZiv/worldfootballR_data) | Tirs de 2022-23 à 2024-25 | Archive GitHub |
| [football-data.co.uk](https://www.football-data.co.uk) | Résultats ; cotes d'avant-match (mélangées au modèle) et de clôture (comparaison) | Fichiers CSV |
| [FotMob](https://www.fotmob.com) | Tirs et statistiques par match depuis 2025-26 | Pages publiques |

La collecte reste polie : FotMob est lu par ses pages publiques uniquement (jamais `/api/`), en respectant `robots.txt`, une page toutes les 3 secondes environ, et chaque match terminé n'est lu qu'une fois. Les sources bloquées ou hors ligne (Sofascore, FBref, Understat en direct) ne sont pas utilisées, et aucune protection n'est contournée.

## Limites connues

- L'ajustement par matchup n'améliore pas les prévisions au backtest. Il est affiché à titre indicatif, mais n'entre pas dans les projections.
- Les joueurs les plus chers restent légèrement sous-estimés, d'environ 0,4 à 0,6 point par match.
- Le mélange avec les cotes rend les probabilités de match plus justes, mais ne change pas les projections des joueurs en moyenne. Même mélangé, le modèle d'équipes reste un peu moins précis que les cotes de clôture, fixées au coup d'envoi (log-loss 1X2 de 0,976 contre 0,970).
- Les cotes ne sont publiées que pour la prochaine journée. Au-delà, le modèle d'équipes travaille seul.
- La correction des retours de blessure ne se mesure pas au backtest : les archives ne gardent pas le statut FPL de chaque journée. Elle est réglée sur l'historique des retours de titulaires. Elle est un peu généreuse pour un joueur laissé sur le banc à son retour, et les absences très longues (plus de 20 matchs) sont trop rares pour un réglage à part.
- L'erreur moyenne n'est pas la mesure la plus flatteuse pour une prévision sans biais. Les points FPL sont très asymétriques, et l'erreur moyenne favorise une prévision plus basse que la moyenne.
- Le xP archivé de FPL contient une fuite d'information (il intègre le résultat de la journée). Il est donc montré à part et n'est jamais classé.

## Structure du dépôt

```text
engine/                    Moteur Python
├── fpl_edge/
│   ├── sources/           Collecte : FPL, vaastav, Understat, football-data, FotMob, images
│   ├── models/            Données unifiées, Dixon-Coles, joueurs, simulation, valeur cachée
│   ├── backtest/          Évaluation walk-forward
│   ├── optimize/          Optimiseur de transferts (ILP)
│   ├── stages.py          build, backtest, export
│   └── publish.py         Publication sûre des snapshots
├── reference/             xP FPL relevé avant chaque deadline (versionné)
├── tests/                 Tests pytest
└── tools/                 Contrôles : workflow, cache, reproductibilité, dépendances
web/                       Application Next.js 16 (App Router, TypeScript, Tailwind)
├── src/app/               Pages et routes /api (équipe, points en direct, ligues, scores)
├── src/components/        Interface « Grand écran »
├── api/                   Fonction Python /api/optimize (Vercel)
├── tests/                 Tests de l'interface (Playwright, axe)
└── data/                  Snapshots JSON, publiés par le workflow
docs/                      Documentation technique
.github/workflows/         Mise à jour des données, tests de l'interface, installation sous Fedora
```

## Qualité

```bash
cd engine
python -m pytest -q                      # tests du moteur
python tools/workflow_check.py           # validité du workflow
python tools/simulate_cache.py           # protections de l'export, sur des copies
python tools/repro_check.py A B          # compare deux exports champ par champ

cd ../web
npx next typegen && npx tsc --noEmit && npm run lint && npm run build
npm run test:ui                          # chaque section sur téléphone et ordinateur
```

Les tests de l'interface ([`ui.yml`](.github/workflows/ui.yml)) tournent sur GitHub Actions à chaque pull request et à chaque push sur une branche de lot : rendu, aucun débordement horizontal, cibles tactiles de 44 px, aucune erreur d'accessibilité relevée par axe (WCAG 2.2 AA), console sans erreur, animations d'entrée et respect de « réduire les animations ».

## Documentation

| Document | Contenu |
|---|---|
| [`docs/step0-report.md`](docs/step0-report.md) | Audit des sources, architecture et direction artistique « Grand écran » |
| [`docs/methodology.md`](docs/methodology.md) | Modèles, protocole walk-forward, fuite du xP FPL, résultats et limites |
| [`docs/phase-2-plan.md`](docs/phase-2-plan.md) | Feuille de route, méthodes et mesures de chaque lot |
| [`docs/phase-3-plan.md`](docs/phase-3-plan.md) | Phase 3 : prédicteur de matchs, points en direct, mini-ligues, vulnérabilité par poste, simplification |
| [`docs/assistant.md`](docs/assistant.md) | L'assistant « Ask Edge » : modèle, entraînement, mesures et limites |
| [`docs/data-operations.md`](docs/data-operations.md) | Mise à jour, récupération et restauration des données, règles de travail à côté du robot |
| [`docs/deployment.md`](docs/deployment.md) | Déploiement Vercel et rafraîchissement automatique |
| [`engine/reference/README.md`](engine/reference/README.md) | Référence xP FPL avant deadline |
| [`REPRISE.md`](REPRISE.md) | Journal de travail, état courant |

## Mentions

FPL Edge est un projet indépendant, sans lien avec la Premier League ni avec Fantasy Premier League. Les données et images appartiennent à leurs propriétaires respectifs.

Aucune licence n'est publiée pour l'instant : sans licence explicite, aucun droit de réutilisation du code n'est accordé.
