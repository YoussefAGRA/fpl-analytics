# FPL Edge : point de reprise

## 0. Lot 0 de la phase 2 (2026-12-07, ~22h) : lire cette section en premier

Règles en vigueur :
- aucun commit, push, déploiement ni collecte complète sans autorisation explicite ;
- ne supprimer aucune donnée ni snapshot ;
- ne pas réactiver « Refresh data » sans accord ;
- respecter `docs/step0-report.md` et la direction « Floodlit ».

Les sections 0a, 0b et 1 à 5 restent comme historique.

**Résultat : tout ce qui se fait sans accord est terminé et vérifié. Commité, pas poussé.**
- Dépôt : le lot 0 est commité sur `main` le 2026-12-07 au soir, à la demande de l'utilisateur. C'est le commit qui suit `5226534` (`git log -1`). **Non poussé** : `main` a 1 commit d'avance sur `origin/main`, qui reste à `5226534`.
- Workflow : toujours `disabled_manually`, 0 exécution (revérifié par l'API GitHub).
- Aucune collecte, aucun déploiement.
- `web/data/`, `engine/data/` et `engine/reference/` intacts. Toutes les simulations tournent sur des copies et vérifient les empreintes avant et après.
- État détaillé, point par point avec preuves : `docs/phase-2-plan.md`, section « État du lot 0 ». Procédures : `docs/data-operations.md`.

**Fait**
- **0.2 Export protégé** :
  - blocs de backtest publiés conservés à froid ;
  - résumé partiel ou vide refusé ;
  - échec sans écriture si rien n'est construit ;
  - `--force-backtest` comme seule exception.
- **0.3 Workflow** :
  - `publish` sûr : `pull --rebase`, 3 essais, jamais de force, horodatages seuls ignorés, suppressions refusées, arbre non propre refusé, `check` rejoué ;
  - nouvelles étapes `reference` et `check`, entrée `dry_run` ;
  - actions épinglées par SHA (checkout v7.0.1, setup-python v7.1.0, cache v6.1.0, node24) ;
  - `contents: write` seulement.
- **0.4 Dépendances** :
  - `engine/requirements.lock`, Python 3.14.3 en CI, wheels Linux vérifiées ;
  - `web/requirements.txt` épinglé ;
  - Node : `engines` ≥ 20.9, `.nvmrc`, `.npmrc`.
- **0.5 Référence** : `engine/reference/fpl_ep/2026-27/gw15.json` (679 joueurs, capturé le 2026-12-07 à 13:40 UTC).
- **Portabilité** : `.gitattributes` (`* text=auto`, sans effet sur l'existant), casse des imports, syntaxe Python 3.12, index git en LF.
- **0.6** : règle documentée (`docs/data-operations.md` §7).

**Vérifications de la reprise (toutes vertes)**
- 87/87 tests moteur, en 55 s.
- `tools/workflow_check.py` : YAML valide ; 13 mutations détectées.
- `tools/simulate_cache.py` : 9/9 scénarios (froid, partiel, vide, forcé...), originaux intacts.
- Publication rejouée sur un clone superficiel du vrai dépôt avec un remote local : 8/8 cas conformes.
- `fpl_edge check` : ok.
- `next build` : 714 pages ; `tsc` et `eslint` propres.

**Problèmes trouvés et corrigés pendant la reprise**
- `publish` : un fichier suivi modifié hors `web/data/` et `engine/reference/` faisait échouer `git pull --rebase` *après* le commit, avec un message trompeur. Correction : refus avant tout commit, message précis, 2 tests.
  - Conséquence voulue : en local, avec du travail non commité, `publish --dry-run` refuse (code 1).
- `reference.py` écrivait en CRLF sous Windows. Correction : LF forcé, test.
  - `gw15.json` reste en CRLF dans l'arbre de travail : contenu identique, et git le normalise en LF au commit. Non réécrit.
- Tests de publication : clones en `core.autocrlf=false` dès le checkout, sinon instables sous Windows.

**Fichiers du lot 0** (aucun supprimé)
- Modifiés :
  - `.github/workflows/refresh.yml`, `README.md`, `REPRISE.md` ;
  - `engine/fpl_edge/{__main__,config,pipeline,stages,store}.py` ;
  - `web/package.json`, `web/package-lock.json` (racine `engines` seulement), `web/requirements.txt`.
- Créés :
  - `.gitattributes` ;
  - `docs/phase-2-plan.md`, `docs/data-operations.md` ;
  - `engine/fpl_edge/{snapshots,reference,publish}.py` ;
  - `engine/reference/` (README et `fpl_ep/2026-27/gw15.json`), `engine/requirements.lock` ;
  - `engine/tools/{deps,workflow_check,simulate_cache}.py` ;
  - `engine/tests/test_{snapshots,reference,publish,workflow}.py` ;
  - `web/.nvmrc`, `web/.npmrc`.

**Reste et limites**
- 0.7 (première exécution du workflow) et 0.8 (Vercel) : accord requis. Le critère de fin du lot 0 (un passage à froid puis à chaud) n'est donc pas atteint.
- Backtest automatique si le résumé manque : non fait, volontairement. La protection suffit, et `backtest=true` reste disponible.
- Bruit Monte Carlo :
  - graine horaire et ajustement à la date du jour ;
  - conséquence : environ 700 fichiers committés à chaque passage du workflow ;
  - prévu au lot 1.6.
- La capture du xP FPL est datée à l'heure du build, pas à celle du `fetch`. C'est prudent : une capture valable peut être refusée, une capture tardive n'est jamais acceptée.
- README Fedora toujours non testé sur une vraie machine Fedora.

**Prochaine étape exacte**
1. Commit du lot 0 : fait. Reste le push, avec l'accord de l'utilisateur (`git push origin main`). Le workflow suspendu ne se déclenchera pas.
2. Entre la deadline de la GW15 (2026-12-12 13:30 UTC) et celle de la GW16 : `fetch` incrémental puis `build` en local (ou workflow), pour enregistrer `gw16.json`. Un `build` juste avant la deadline GW15 rafraîchit aussi `gw15.json`.
3. Avec accord : `gh workflow enable`, un passage `dry_run=true` (collecte à froid, rien publié), puis un passage réel. Cela valide 0.7 et le critère de fin.
4. Avec accord : déploiement Vercel (0.8), puis lot 1, en commençant par 1.6 (builds reproductibles) si le workflow tourne chaque jour.

## 0a. État du 2026-12-07, ~13h50 (historique)

Règles en vigueur : aucun commit, push ni déploiement sans autorisation explicite ; ne supprimer aucune donnée ; respecter `docs/step0-report.md` et la direction « Floodlit ».
La section 0b (soir du 2026-12-06) et les sections 1 à 5 restent comme historique.

**Moteur : terminé et vérifié**
- Pipeline complet exécuté le 2026-12-07 (fetch → backtest → build → export, journal `engine/data/pipeline.log`, code de sortie 0).
- Backtest désormais **checkpointé par saison** (`raw backtest/part:{saison}:{n_sims}`) : une interruption reprend à la saison suivante ; la saison en cours est toujours recalculée.
- **Backtest complet** : 5 saisons (2022-23 à 2026-27), 155 GW, 62 289 prévisions, 2 500 simulations par GW.
  - Sous-ensemble équitable (GW où FPL a publié un xP avant la deadline, 109 GW) : modèle MAE 1,776 / Spearman 0,455 contre xP FPL 2,107 / 0,364, forme 2,052 / 0,390, xG seul 1,870 / 0,391. Le modèle bat le xP FPL en MAE sur 109/109 GW et en Spearman sur 93,6 %.
  - xP archivé après coup (`fpl_xp_post`, fuite) : 1,48 / 0,69, affiché seulement comme référence.
  - Matchups : aucun gain (gagnant sur 48 % des GW) → `matchup_applied = false`, affichés pour contexte seulement.
  - Faiblesse connue : biais −0,32 pt et probabilités de « haul » (8+) sous-estimées (ex. 23,6 % prévus → 30,3 % observés). Brier 0,058.
  - Modèle d'équipes : log-loss 0,992 contre marché (Pinnacle clôture) 0,968 et taux de base 1,069.
  - Capitaines : 2 462 pts contre 2 028 pour le plus possédé/capitané (proxy « plus possédé » avant 2026-27) ; 1 822 contre 1 438 pour le top xP FPL (109 GW). Sur 2026-27 seul (13 GW, vrai plus capitané) : 180 contre 186.
  - Signaux de valeur cachée : « Due a turn » +0,58 pt/match, contrôle −0,13, « Running hot » −1,17.
- Build live : 679 joueurs, GW15 à GW20, 20 000 simulations, planner (Wildcard + Free Hit par GW) précalculé ; radar percentile dans les profils.
- Tests moteur : **42/42 verts** (dont la synchro `web/api/_ilp.py` = `engine/fpl_edge/optimize/ilp.py`).

**Web (étapes 4 et 5) : pages écrites, build de production OK**
- `npx next build` : 714 pages statiques en ~1 min (accueil, capitaine, scout, 679 fiches joueurs, équipes + 20 fiches, planner, backtest, manifest, icônes). `npx eslint src` et `tsc` propres.
- Pages : `/`, `/captain`, `/scout`, `/players/[id]`, `/teams`, `/teams/[id]`, `/planner`, `/backtest`, `not-found`.
- Composants : shell (sidebar, onglets bas, score-bug + compte à rebours), graphiques (histogramme, carte des tirs, radar, sparkline, séries Recharts, nuage valeur cachée, calibration), terrain (`planner/pitch.tsx`), `plan-view`, `my-team`.
- API :
  - `src/app/api/entry/[id]/route.ts` : proxy FPL (équipe, prix de revente estimés, FT estimés, puces disponibles). Testé sur les ID publics 1, 2, 3.
  - `web/api/optimize.py` (fonction Python Vercel, `vercel.json` maxDuration 60, `requirements.txt` pulp + highspy) ; en local `npm run api` (port 8787, via `api/_dev.py`, avec le Python du venv moteur). Horizon 6 GW avec limite 20 s, repli automatique sur 3 GW.
- PWA : `app/manifest.ts`, `app/icon.tsx` (32/192/512), `app/apple-icon.tsx`. Le favicon Next par défaut a été **déplacé** (pas supprimé) dans le scratchpad de session.
- Aperçu local : `.claude/launch.json` (config « web », port 3100).

**Étape 6 (QA) : terminée**
- Captures Playwright 390×844 et 1280×800 de 11 vues (accueil, capitaine, scout, 3 fiches joueurs dont un gardien, équipes, fiche équipe, planner, backtest, 404) dans `web/screenshots/` (ignoré par git).
- Résultat final : 0 débordement horizontal, 0 image cassée, 0 erreur console (hors 404 attendu), aucune cible tactile sous 44 px (cases à cocher et champs dans des `<label>` de 44 px).
- Corrections de cette passe : texte des cartes de match empilé (victoire / clean sheet), accueil rééquilibré (gauche : matchs + « Does it work? », droite : meilleurs choix + « Due a turn » ; ordre DOM conservé sur mobile), pluriels des puces du moteur (« 1 assist », « 1 goal », dans `models/hidden_value.py`), liens du podium capitaine et résumé du backtest en 44 px, lignes FDR en 44 px.
- `engine/fpl_edge/jsonio.py` : `write` réessaie brièvement si Windows verrouille le fichier cible (un export a échoué une fois sur `players/203.json` tenu par le serveur de dev).
- Snapshot reconstruit à 13h40 (build + export), `next build` 714 pages, `tsc` et `eslint` propres, tests moteur 42/42.

**Livrables finaux**
- `README.md` (racine, en français) : installation Fedora (dnf, venv, npm), commandes du moteur et durées mesurées, `npm run api`, déploiement Vercel (Root Directory `web`), workflow, résultats du backtest et limites. Commandes Fedora non exécutées sur une vraie machine Fedora.
- `.github/workflows/refresh.yml` : cron quotidien 06:17 UTC + lancement manuel (option backtest), cache `engine/data` via actions/cache, tests → fetch → build → export → commit de `web/data/` → hook Vercel optionnel (`VERCEL_DEPLOY_HOOK`). YAML relu à la main, pas validé par un parseur (PyYAML absent du venv) ; jamais exécuté sur GitHub.

**Prochaine étape exacte**
0. Phase 2 préparée le 2026-12-07 (~14h30) : audit et plan dans `docs/phase-2-plan.md` (non commité). Workflow « Refresh data » **suspendu** le 2026-12-07 à 14:33 UTC avec l'accord de l'utilisateur (`gh workflow disable`, état `disabled_manually`, aucune exécution n'a jamais eu lieu ; dépôt GitHub inchangé : `main` = `5226534`, 818 fichiers, aucun cache). Le réactiver seulement après le lot 0 et avec son accord (`gh workflow enable "Refresh data" -R YoussefAGRA/fpl-analytics`). Avant la deadline de la GW16 : capturer le xP FPL (build local ou workflow corrigé). Ensuite : lot 0 (export qui conserve les backtests publiés à froid, pull --rebase dans le workflow, dépendances figées, référence fpl_ep versionnée).
1. Commit initial fait sur `main` le 2026-12-07 à la demande de l'utilisateur (`5226534`, 818 fichiers ; `*.egg-info/` et `.playwright-mcp/` ignorés). Toujours demander avant : création/push du dépôt GitHub, déploiement Vercel.
   - Remote `origin` configuré le 2026-12-07 → https://github.com/YoussefAGRA/fpl-analytics.git (dépôt privé créé par l'utilisateur, vide). Push fait le 2026-12-07 avec son autorisation (`git push -u origin main`, `main` suit `origin/main`, 818 fichiers sur GitHub). Le workflow « Refresh data » a été suspendu ensuite (voir le point 0) ; une fois réactivé, il committera `web/data/` sur `main`, donc penser à `git pull` avant tout nouveau commit local. Déploiement Vercel : toujours demander. Vérifié sur un clone propre du commit : tests moteur 41 + 1 sauté (cache HTTP absent), `next build` 714 pages, `tsc` et `eslint` OK.
2. Après push : lancer le workflow à la main une première fois (cache froid → premier fetch FotMob de plusieurs heures).
3. Facultatif : `web/README.md` est encore le texte généré par create-next-app (laissé tel quel).

## 0b. État du 2026-12-06 soir, ~23h30 (historique)

Les sections 1 à 5 plus bas décrivent la pause de 20h20 et restent valables comme historique.
Règles en vigueur : aucun commit, push ni déploiement sans autorisation explicite ; ne supprimer aucune donnée.

**Fait depuis la reprise**
- Audit phase 1 terminé. L'échec « exit code 4 » venait d'un arrêt externe de la session ; aucune donnée perdue.
- Collecte FotMob terminée et idempotente : 380/380 matchs 2025-26 et 140/140 matchs 2026-27, sans doublon, sans verrou résiduel. `parse` a produit 13 416 tirs FotMob.
- `sources/fpl.py` recréé. `models/` (Dixon-Coles, joueurs, simulation, vulnérabilité, valeur cachée) et `backtest/walkforward.py` sont opérationnels.
- **Fuite détectée dans le xP FPL archivé (vaastav)** : le xP du GW n suit le mieux la forme sur 4 GW *qui se termine à n* (corrélation 0,89 à 0,92, contre 0,76 à 0,81 pour une fenêtre se terminant à n-1). La base « FPL xP » du backtest utilise donc le dernier xP publié *avant* le GW. L'archive brute est conservée sous `fpl_xp_post`, affichée à part et jamais classée. Le build enregistre désormais `ep_next` avant chaque deadline (`raw/fpl_ep`) pour disposer d'une base FPL honnête sur la saison en cours.
- Correctif : FotMob omet les compteurs nuls (centres, duels aériens). Ils sont remplis à 0 pour les lignes FotMob existantes.
- Nouveaux fichiers :
  - `jsonio.py` : JSON sûr, écritures atomiques.
  - `profile.py` : stats descriptives et tirs compacts.
  - `stages.py` : build, backtest (avec résumé) et export vers `web/data/`.
  - `optimize/ilp.py` : ILP PuLP multi-GW, puces et `chip_report`. Il est autonome pour être copié en `web/api/_ilp.py`.
  - `tests/test_optimizer.py` : 9 tests au vert.
- Le build live fonctionne : 679 joueurs, GW15 à GW20, environ 80 s à 4 000 simulations.

**En cours au moment de l'écriture** : backtest complet en arrière-plan (`python -m fpl_edge backtest`, journal `engine/data/backtest.log`). S'il a été interrompu, il suffit de le relancer : il est idempotent.

**Prochaine étape exacte**
1. Une fois le backtest fini, lancer `python -m fpl_edge build` puis `python -m fpl_edge export`. Le build décide seul d'appliquer ou non le module de matchups, selon le backtest.
2. Étapes 4 et 5 : application Next.js dans `web/` (direction artistique Floodlit), alimentée par `web/data/*.json`.
3. Ajouter `web/api/optimize.py`, qui utilise la copie `_ilp.py`, et `web/api/entry`, qui importe une équipe par ID FPL.

Le rapport de l'étape 0 et la direction artistique « Floodlit » ont été validés par l'utilisateur. Toutes les étapes suivantes s'enchaînent sans redemander d'autorisation (consigne du brief).
Le rapport complet se trouve dans `docs/step0-report.md`.
Aucun commit, push ni déploiement n'a été fait.

## 1. Ce qui a été réalisé

### Outillage
- Les plugins `frontend-design`, `playwright` et `context7` sont installés (scope utilisateur), via le CLI fourni avec l'app :
  `C:\Users\agra-\AppData\Roaming\Claude\claude-code\2.1.335\b4d854cb6e07\claude.exe plugin install …`
- Les outils Playwright MCP sont disponibles.
- **context7 attend une autorisation** : l'utilisateur doit taper `/mcp` pour l'autoriser.

### Sondage des données (étape 0, terminé)
- FPL API : OK. Saison 2026/27, GW14 en cours, deadline de la GW15 le 2026-12-12 à 13:30 UTC.
- Understat est hors ligne depuis le 2 nov. 2026. On utilise à la place :
  - **FotMob**, pages publiques `/match/{id}`, pour 2025/26 et 2026/27 ;
  - l'**archive Understat** (GitHub worldfootballR_data, fichier `.rds`) pour 2014/15 à 2024/25.
- **Piège FotMob** : une URL « slug » est partagée par l'aller et le retour d'une même affiche et renvoie le mauvais match. Il faut **toujours** utiliser `https://www.fotmob.com/match/{id}`.
- Jointure FotMob → FPL : `optaId` (FotMob) = `code` (FPL). Testé : 40/40 correspondances exactes.
- vaastav : `merged_gw.csv` disponible de 2016-17 à 2025-26, et 2026-27 jusqu'à la GW10. La colonne `xP` (expected points de FPL) est quasi complète pour 2022-23 à 2024-25, mais ne couvre que 11 GW en 2025-26. Le fichier `id_dict.csv` n'existe que pour 2022-23 ; les autres saisons fournissent `understat/understat_player.csv`.
- Photos : `https://resources.premierleague.com/premierleague25/photos/players/110x140/{code}.png`. Repli sur `premierleague/photos/players/250x250/p{code}.png`, puis sur les initiales.
- Écussons : `https://resources.premierleague.com/premierleague25/badges/{team_code}.svg`.
- Sofascore et FBref sont bloqués (403 / Cloudflare) : on ne les contourne pas.

### Environnement
- `py -3.11` est **cassé** sur cette machine. Le venv utilise Python 3.14 : `engine/.venv` (pandas 3.1, numpy 2.5, scipy 1.18, scikit-learn 1.9, pyreadr, requests, pytest, pyarrow, highspy).
- **PuLP est épinglé en `>=2.9,<4` (3.3.2 installé)**. PuLP 4.x a remplacé l'API classique par un cœur Rust : `LpVariable(cat=…)` n'existe plus. Avec 3.3.2, les solveurs CBC et HiGHS fonctionnent tous les deux.
- Le dépôt git est initialisé sur la branche `main`, sans aucun commit.

### Code moteur écrit (sur disque)
- `engine/fpl_edge/config.py` : chemins, user agent honnête, intervalles de politesse par hôte (FotMob 3 s + aléa), `MY_FPL_IDS` (variable `FPL_EDGE_MY_IDS`), `HORIZON=6`, `N_SIMS`.
- `engine/fpl_edge/http.py` : client HTTP poli avec cache SQLite (zlib), retries avec backoff, prise en compte de `Retry-After`, vérification des images via `url_ok`.
- `engine/fpl_edge/store.py` : blobs bruts en SQLite (`raw(kind,key,season,…)`, timeout 120 s) ; tables dérivées en **Parquet** dans `engine/data/tables/`, pour éviter les verrous pendant la collecte.
- `engine/fpl_edge/sources/fotmob.py` :
  - `sync()` lit les fixtures de la ligue puis récupère les matchs terminés manquants ;
  - `parse()` produit les tables `fm_matches`, `fm_shots`, `fm_player_match`, `fm_lineups` et `fm_unavailable`.
  - Testé sur 2 matchs.
- Les `__init__.py` des paquets `sources`, `models`, `optimize`, `backtest` et `export` sont présents.

## 2. Opération en cours ou incomplète

1. **Collecte FotMob en arrière-plan.** Elle était lancée au moment de la pause : 44/140 matchs de 2026-27 récupérés à 20h16, puis viendront les 380 matchs de 2025-26.
   - Chaque match est enregistré dès sa récupération : on peut éteindre le PC sans risque.
   - Journal : `engine/data/fotmob_backfill.log`.
   - **Pour reprendre** (ne récupère que les matchs manquants), depuis `engine/` :
     ```
     ./.venv/Scripts/python -c "import logging; logging.basicConfig(level=logging.INFO); from fpl_edge.http import Http; from fpl_edge.store import Store; from fpl_edge.sources import fotmob; print(fotmob.sync(Http(), Store(), [2026, 2025], 2026))"
     ```
     Ensuite, lancer `fotmob.parse(Store())` pour générer les tables Parquet.
2. **`engine/fpl_edge/sources/fpl.py` n'existe pas encore.** Son écriture a été interrompue et rien n'a été enregistré. Il faut le recréer (voir la prochaine étape).
3. **Il n'y a pas encore de `.gitignore`.** Il faut le créer **avant le premier commit** pour exclure `engine/.venv/`, `engine/data/`, `web/node_modules/`, `web/.next/` et `__pycache__/`.

## 3. Prochaine étape exacte

1. Relancer la collecte FotMob (commande ci-dessus), en arrière-plan.
2. Créer `engine/fpl_edge/sources/fpl.py` :
   - `bootstrap`, `fixtures`, `season_label_from_bootstrap`, `gameweek_state` (GW courante et suivante lues dans l'API, jamais codées en dur) ;
   - `players_frame`, `teams_frame`, `fixtures_frame` ;
   - `player_gw_frame` : historique par match via `element-summary/{id}/` pour les joueurs ayant joué, TTL 10 h, même schéma que vaastav `merged_gw` ;
   - table `fpl_events` (avec `most_captained`) ;
   - `entry_bundle(entry_id)` pour l'import d'une équipe.
3. Puis, toujours dans l'étape 1, écrire :
   - `sources/vaastav.py` : `merged_gw`, `players_raw`, `teams`, `fixtures`, `understat_player` par saison ;
   - `sources/understat_cache.py` : lecture du `.rds` avec pyreadr, puis correspondance floue nom+équipe vers FPL, validée sur l'`id_dict` 2022-23 ;
   - `sources/footballdata.py` : fichiers `E0` et `fixtures.csv` (cotes) ;
   - `sources/images.py` : vérification des photos et écussons ;
   - `teams.py` : alias de noms → `code` FPL, plus couleurs de clubs ;
   - `pipeline.py` : CLI `fetch / build / backtest / export / all` ;
   - les tests pytest des loaders.
4. Lancer les captures Playwright (pas encore pertinent à ce stade), puis créer le `.gitignore` et faire le **commit de l'étape 1**.

## 4. Reste à faire (plan validé)

### Étape 2 : modèles et backtest walk-forward, sans fuite de données
- **Minutes** : probabilité de titularisation avec décroissance exponentielle, croisée avec la disponibilité et la chance de jouer.
- **Dixon-Coles** : attaque/défense, avantage domicile, correction rho ; décroissance temporelle ; mélange buts + xG ; a priori pour les promus.
- **Clean sheet** : P(clean sheet) tirée de la matrice de scores.
- **xPts sur 1 à 6 GW** : part des xG et xA de l'équipe, penalties, contributions défensives (seuil 10 CBIT pour les défenseurs, 12 CBIRT pour milieux et attaquants), arrêts, bonus empirique, cartons. Les règles de scoring sont lues dans l'API ; l'historique est géré par saison.
- **Monte Carlo** corrélé au score de l'équipe : P(8+), P(10+), plafond p90, plancher p10.
- **Vulnérabilité des équipes** : zones, situations, jeu aérien et coups de pied arrêtés, côté (orientation y à vérifier empiriquement, par exemple avec les tirs de Saka), qualité du gardien (xGOT − buts), domicile/extérieur, récence.
- **Matchups** : multiplicateur réduit par shrinkage, testé avec et sans dans le backtest.
- **Hidden value** : fenêtres 3/6/10/saison, z-score, niveau de confiance, et backtest contre les points récents.
- **Backtest** :
  - saisons 2022-23 à 2024-25 (Understat), 2025-26 et 2026-27 (FotMob) ;
  - baselines : xG seul, xP de FPL, forme ;
  - capitaine comparé au joueur le plus capitainé (2026-27 seulement ; avant, on compare au plus détenu, en l'indiquant clairement).

### Étape 3 : optimiseurs PuLP et tests
- Transferts sur plusieurs GW : budget, prix de revente, 3 joueurs par club, postes, transferts gratuits (plafond 5), malus de -4.
- Free Hit pour chaque GW à venir.
- Planificateur de chips (WC, BB, TC, FH) selon les fenêtres GW1-19 et GW20-38.
- Fonction Python Vercel `web/api/optimize.py` qui réutilise le module ILP (copie synchronisée et testée).

### Étape 4 : web
- Next.js (App Router) + TS + Tailwind + shadcn/ui + Motion + Recharts + SVG sur mesure.
- Direction « Floodlit » :
  - couleurs Night `#0B1626`, Stand `#13233A`, Turf `#0E3B2B`/`#124633`, Chalk `#F1F3EA`, Armband `#FFB81C`, Signal `#27E0BE`, Flare `#FF4F5E` ;
  - polices Big Shoulders Display et Archivo.
- Bandeau score-bug, onglets en bas sur mobile (Home, Captain, Scout, Planner, Teams), barre latérale sur ordinateur.
- PWA, safe areas, unités dvh, cibles de 44 px, respect de reduced motion.

### Étape 5 : pages, avec snapshots JSON dans `web/data/`
- `/`, `/captain`, `/scout`, `/players/[id]`, `/teams`, `/teams/[id]`, `/fixtures`, `/matchups`, `/value`, `/planner` (mon équipe, transferts, Free Hit, chips), `/backtest`.

### Étape 6 : contrôle qualité et livraison
- Captures Playwright en 390x844 (WebKit) et 1280x800, liste de défauts, corrections, et on recommence jusqu'à ce qu'il n'y ait plus rien de notable.
- Workflow `.github/workflows/refresh.yml` (cron), README pour Fedora, commit final.
- Le déploiement demandera le dépôt GitHub et le compte Vercel de l'utilisateur.

## 5. Fichiers créés ou modifiés pendant la session

- `docs/step0-report.md`
- `REPRISE.md` (ce fichier)
- `engine/fpl_edge/__init__.py`, `config.py`, `http.py`, `store.py`
- `engine/fpl_edge/sources/__init__.py`, `sources/fotmob.py`
- `engine/fpl_edge/{models,optimize,backtest,export}/__init__.py` (vides)
- Données, non versionnées : `engine/data/edge.sqlite`, `engine/data/http_cache.sqlite`, `engine/data/fotmob_backfill.log`
- `engine/.venv/` (environnement Python)
