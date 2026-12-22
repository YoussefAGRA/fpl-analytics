# Exploitation des données : mise à jour, récupération, règles

Ce document décrit comment les données de FPL Edge sont produites, publiées, protégées et restaurées. Il complète le README (installation), `docs/deployment.md` (déploiement et workflow) et `engine/reference/README.md` (référence xP FPL).

Toutes les commandes du moteur se lancent depuis `engine/`, venv activé (`source .venv/bin/activate` sous Linux, `.venv\Scripts\activate` sous Windows).

## 1. Qui écrit quoi

| Emplacement | Versionné | Écrit par | Contenu |
|---|---|---|---|
| `engine/data/` | non | `fetch`, `parse`, `build`, `backtest` | Cache de collecte (SQLite, parquet, journaux). Peut être perdu : tout se reconstruit, sauf la référence ci-dessous. |
| `engine/reference/` | oui | `build`, `reference` | xP FPL relevé avant chaque deadline. Irremplaçable : jamais supprimé, jamais modifié à la main. |
| `web/data/` | oui | `export` | Snapshots JSON lus par le site. Sur `main`, ils appartiennent au robot (workflow actif depuis le 2026-12-17). |

Le cache du workflow (cache GitHub Actions) et le cache local (`engine/data/`) sont **indépendants** : ils ne se voient pas. Seuls les fichiers versionnés (`web/data/`, `engine/reference/`) circulent de l'un à l'autre.

## 2. Garde-fous (ce que le code garantit)

**`export`** (`engine/fpl_edge/stages.py`, `snapshots.py`)
- Sans build dans le store (cache vide), `export` échoue et n'écrit rien.
- Une valeur publiée n'est jamais remplacée par `null`. Si le store n'a pas de résumé de backtest (cache froid), les blocs publiés sont conservés : `backtest.json`, le bloc `backtest` de `captain.json` et celui de `value.json`.
- Un résumé de backtest incomplet est refusé et le résumé publié est gardé. C'est le cas quand il a moins de saisons ou de prévisions que le publié, ou que ses blocs capitaines et signaux sont vides. Seul `--force-backtest` passe outre.
- Aucun fichier n'est supprimé par `export`. Par exemple, `planner.json` reste en place si le planner manque dans le store.

**`check`** (`python -m fpl_edge check`) : code de sortie 1 si les snapshots ne sont pas publiables. Il vérifie :
- les fichiers obligatoires ;
- au moins 400 joueurs et 20 équipes ;
- un profil pour chaque joueur et une fiche pour chaque équipe ;
- l'absence de `NaN` ;
- des blocs de backtest non vides et un `backtest.json` complet.

**`publish`** (`python -m fpl_edge publish [--dry-run]`, `engine/fpl_edge/publish.py`). Il ne publie que `web/data/` et `engine/reference/`, et il refuse ou s'arrête dans les cas suivants :
- **Suppressions** : toute suppression d'un fichier publié est refusée.
- **Clés volatiles seules** : si seuls `generated_at` (horodatage) et `seconds` (temps de calcul du solveur dans `planner.json`) ont changé, les fichiers sont restaurés et rien n'est committé. La liste est `VOLATILE_KEYS` dans `engine/fpl_edge/snapshots.py`.
- **Rapport du dry run** : avec `--dry-run`, rien n'est committé. Le journal donne :
  - le nombre de fichiers modifiés par groupe, par exemple `web/data/players/*.json` ;
  - les champs qui changent dans le plus de fichiers, par exemple `projection[].xp`, avec le nombre de valeurs touchées et le plus grand écart.

  C'est le même rapport que `tools/repro_check.py` (section 9).
- **Arbre non propre** : refus si des fichiers suivis par git sont modifiés en dehors de ces deux dossiers. `git pull --rebase` exige un arbre propre, et ces fichiers n'ont rien à faire dans un commit de données. En local, avec du travail en cours, `publish` refuse donc : c'est voulu.
- **Validation** : `check` est rejoué avant tout commit.
- **Envoi** : un commit, puis `git pull --rebase` et push, avec 3 tentatives. En cas de conflit, le rebase est annulé, rien n'est poussé et l'étape échoue. **Jamais de push forcé.**
- **Sortie pour le workflow** : `status` et `changed` sont écrits dans la sortie GitHub. Le hook Vercel ne part que si un commit a été poussé.

## 3. Mettre à jour les données en local

```bash
python -m fpl_edge fetch       # incrémental si le cache existe (~6 min) ; à froid : plusieurs heures (FotMob)
python -m fpl_edge build       # projections + capture du xP FPL avant deadline (~4 min)
python -m fpl_edge reference   # synchronise engine/reference <-> store
python -m fpl_edge export      # écrit web/data/ (backtests publiés protégés)
python -m fpl_edge check       # doit afficher "snapshot check: ok"
```

- Ne lancez pas `fetch` sur un cache vide sans raison : c'est une collecte complète.
- Avant la deadline de chaque journée, un `build` suffit à relever le xP FPL. C'est la seule donnée qui ne se rattrape pas après coup.
- Ces commandes écrivent dans les vrais dossiers (`engine/data/`, `web/data/`, `engine/reference/`). Tant que le robot est actif, travaillez sur une copie (`FPL_EDGE_DATA`, `FPL_EDGE_OUT`, `FPL_EDGE_REFERENCE`) : c'est lui qui publie (section 7).
- Le site peut lire une copie des snapshots : `FPL_EDGE_DATA_DIR=/chemin/de/la/copie npm run dev` (dans `web/`). C'est utile pour voir un changement du moteur avant que le robot ne le publie, sans toucher à `web/data/`.
- Publier ces données à la main (commit de `web/data/` et `engine/reference/`) ne se fait que si le workflow est suspendu, et après `git pull`.

## 4. Le workflow « Refresh data »

État au 2026-12-22 : **actif**, avec l'accord du propriétaire du dépôt, trois fois par jour (01:17, 06:17 et 17:17 UTC ; le passage du soir est ajouté le 2026-12-21 et celui de la nuit le 2026-12-22, à sa demande). Suspendu du 7 au 17 décembre. Avant l'activation, il a tourné quatre fois, lancé à la main : le dry run du 7 décembre, puis trois lancements le 17 décembre (un échec aux tests corrigé par `056bbfe`, la première publication réelle `c7cbe67`, un passage sans rien à publier). Pour le suspendre : onglet Actions, « Refresh data », « Disable workflow ».

GitHub démarre les tâches planifiées quand il a de la place : les passages de 06:17 du 18 au 22 décembre sont partis à 12:42, 12:02, 12:12, 15:15 et 13:58 UTC, et ceux de 17:17 des 21 et 22 à 23:34 et 21:57, soit 4 h 40 à 9 h de retard. Depuis le lot 16, chaque page à projections dit leur âge et prévient quand elles sont en retard (`web/src/lib/freshness.ts`). Le jour d'une deadline à 11:00 UTC, le passage du matin arrive donc après elle. D'où les deux autres :
- **17:17 UTC** : après les cotes d'avant-match que football-data relève l'après-midi (le vendredi pour le week-end, le mardi pour la semaine) et après les nouvelles des équipes de la journée. Même parti six heures en retard, il précède une deadline du samedi à 11:00 UTC ;
- **01:17 UTC** : pour les deadlines de 11:00 UTC (GW17 et GW21, par exemple) ; il sert aussi quand la deadline tombe en début d'après-midi (GW22, 13:30). Avec les retards mesurés, il part entre 06:00 et 10:15 UTC : les dernières projections et la dernière capture du xP FPL portent alors les nouvelles du matin. **Ce n'est pas garanti** : avec plus de 9 h 30 de retard, ou si GitHub saute le passage, ce sont celles de la veille au soir. S'il part à l'heure, il n'apporte presque rien de plus que celui du soir ;
- ces deux passages font tout comme celui du matin, sauf le backtest : ils ne cherchent pas si un backtest est dû (`if:` sur `github.event.schedule`), donc ne lancent ni le backtest ni le garde-fou. Sans cela, un backtest refusé par le garde-fou serait relancé (environ 25 min) à chaque passage, et celui de la nuit pourrait finir après la deadline ;
- les trois passages partagent le groupe de concurrence `refresh-data` : si l'un tourne encore, le suivant attend ;
- coût : un passage sans backtest prend 4 à 9 min, soit au plus 270 min d'Actions par mois pour chaque passage quotidien, et au plus une publication par passage (seuls les fichiers dont les données ont changé) ;
- `tools/workflow_check.py` refuse une comparaison avec `github.event.schedule` qui ne nomme pas un cron déclaré : si l'heure du soir ou de la nuit change, la condition doit changer avec elle ;
- ne comptez pas sur une heure précise pour fusionner ou vérifier : regardez l'état des passages (section 7).

```bash
gh workflow enable  "Refresh data" -R YoussefAGRA/fpl-analytics
gh workflow disable "Refresh data" -R YoussefAGRA/fpl-analytics
gh workflow run "Refresh data" -R YoussefAGRA/fpl-analytics -f dry_run=true            # tout sauf la publication
gh workflow run "Refresh data" -R YoussefAGRA/fpl-analytics -f dry_run=false -f backtest=true
gh workflow run "Refresh data" -R YoussefAGRA/fpl-analytics -f dry_run=false -f accept_backtest=true   # après examen d'un garde-fou en échec
gh run watch -R YoussefAGRA/fpl-analytics
```

- Étapes, dans l'ordre :
  1. tests ;
  2. `fetch` ;
  3. `backtest-due` (seulement au passage du matin, ou lancé à la main) : le backtest est dû si le publié a 28 jours ou plus ;
  4. `backtest`, s'il est dû ou demandé (`backtest=true`, `accept_backtest=true`) ;
  5. `build` ;
  6. `reference` ;
  7. `export` (`--force-backtest` avec `accept_backtest=true`) ;
  8. `check` ;
  9. sauvegarde du cache (toujours, même en cas d'échec) ;
  10. `publish` (ou `publish --dry-run`) ;
  11. hook Vercel si un commit a été poussé ;
  12. `guard`, quand un backtest a tourné sans `accept_backtest` : échec si le modèle s'est dégradé (section 5).
- Toute étape en échec arrête la suite : rien n'est publié. Seule exception, le garde-fou du backtest vient en dernier : les projections du jour sont publiées, puis le passage échoue.
- Premier passage conseillé : `dry_run=true`. Il fait la collecte à froid (plusieurs heures, limite 300 min) et remplit le cache Actions sans rien publier.
- Le cache Actions est enregistré sous `engine-data-<run_id>` et restauré depuis le plus récent (`engine-data-`). GitHub le purge après 7 jours sans accès : le passage suivant repart à froid, ce qui est sans danger (section 5).
- Valider le fichier après toute modification : `python tools/workflow_check.py`. Ce contrôle hors ligne vérifie :
  - la syntaxe YAML ;
  - les actions épinglées par SHA ;
  - les permissions (`contents: write` seulement) ;
  - l'ordre des étapes et les références `inputs` / `steps` ;
  - l'absence de push forcé.

## 5. Cache froid ou incomplet : ce qui se passe

| Situation | Comportement |
|---|---|
| Cache vide (premier passage, purge) | `fetch` complet. Le backtest n'est pas recalculé : les blocs publiés sont conservés. La référence xP est réimportée depuis `engine/reference/` avec ses heures de capture d'origine. |
| Store sans build | `export` échoue, `web/data/` intact, rien n'est publié. |
| Résumé de backtest partiel ou vide | Refusé, le résumé publié est conservé. |
| Modèle dégradé de plus de 0,02 point au backtest | Refusé, le résumé publié est conservé ; projections publiées, puis passage en échec. |
| Aucun snapshot publié et aucun backtest | `check` échoue : impossible de publier un site sans backtest. |

Recalculer le backtest :
- workflow avec `backtest=true` ;
- ou en local `python -m fpl_edge backtest` (~25 min), puis `export`.

Le nouveau résumé ne remplace le publié que s'il couvre au moins autant de saisons et de prévisions. `python -m fpl_edge export --force-backtest` force le remplacement : à n'utiliser qu'après un backtest complet et vérifié.

Garde-fou (lot 1.5) :
- le robot relance le backtest de lui-même, au passage du matin, quand le publié a 28 jours ou plus (`backtest-due`), donc au moins une fois par mois ;
- `export` compare le nouveau résumé au publié sur les journées que les deux couvrent : moyenne, journée par journée, de l'erreur absolue moyenne du modèle (`series`). Les nouvelles journées, plus faciles ou plus dures, ne comptent pas ;
- si l'erreur augmente de plus de 0,02 point (`snapshots.GUARD_TOLERANCE`), le backtest publié reste la référence et le passage finit en échec (`guard`, dernière étape), ce qui déclenche l'alerte de GitHub. Les projections du jour sont publiées quand même ;
- le classement (Spearman) est rapporté, pas jugé ;
- à moins de 20 journées en commun, il n'y a rien à comparer : le garde-fou laisse passer ;
- tant que rien n'est fait, le backtest reste dû et le passage quotidien reste rouge. Pour accepter le changement après examen : `accept_backtest=true`, ou en local `export --force-backtest` ;
- le walk-forward est déterministe (graines fixes) : même code, mêmes données, mêmes chiffres. Une hausse vient donc du code ou de données sources révisées. Repères : la copie locale contre le robot, 0,0000 ; lot 1.1 contre lot 1.2, +0,0003 ; le recalibrage volontaire du lot 1.1, +0,016 d'erreur pour +0,051 de classement.

Points de reprise (depuis le lot 1.1) :
- chaque saison terminée est enregistrée dans le store avec l'empreinte du code du moteur (`stages.engine_fingerprint`, hachage des sources Python) ;
- elle n'est réutilisée que par le même code ;
- après une modification du moteur, `backtest` recalcule donc les 5 saisons, au lieu de mêler l'ancien et le nouveau modèle ;
- les points de reprise écrits avant le lot 1.1 n'ont pas d'empreinte : ils sont recalculés, puis remplacés sous la même clé.

Rejouer ces scénarios sur des copies, sans réseau et sans toucher aux vraies données (environ 3 min) : `python tools/simulate_cache.py`.

## 6. Restaurer des snapshots depuis l'historique Git

```bash
git log --oneline -- web/data                       # trouver le dernier bon commit
git checkout <sha> -- web/data                      # tout restaurer (ou un seul fichier : web/data/backtest.json)
git checkout <sha> -- engine/reference              # idem pour la référence
cd engine && python -m fpl_edge check               # doit être "ok"
```

- Puis commit, après accord et `git pull`.
- Jamais de `git reset --hard` sur une branche partagée, jamais de push forcé.
- Si le cache local est perdu, rien à restaurer pour la référence : `python -m fpl_edge reference` la réimporte depuis les fichiers versionnés.

## 7. Travailler à côté du robot (règles de collaboration)

Le robot (`github-actions[bot]`, workflow « Refresh data ») pousse sur `main` jusqu'à trois fois par jour. Ces règles évitent qu'un travail sur le code et une publication de données se gênent.

### Ce que fait le robot

- Il ne commite que `web/data/` et `engine/reference/`. Il ne touche jamais au code, aux docs ni à `REPRISE.md`.
- Il ne supprime aucun fichier et ne force jamais un push : `publish` commite, fait `git pull --rebase`, puis pousse, en réessayant. Un conflit arrête le passage sans rien écraser.
- Il calcule avec le code de `main` au moment où il démarre. Un commit de code poussé sur `main` pendant son passage est repris par son rebase, et sert au passage suivant.
- Son heure de départ varie de plusieurs heures (section 4).

### Règles pour le travail sur le code

1. **Partir de `origin/main` à jour** : `git fetch origin`, puis une branche par lot (`lot-<n>-<sujet>`), créée depuis `origin/main`.
2. **Ne jamais commiter `web/data/` ni `engine/reference/` depuis une machine de travail**, sur aucune branche. Pour tester un export ou un build, faites pointer `FPL_EDGE_DATA`, `FPL_EDGE_OUT` et `FPL_EDGE_REFERENCE` vers une copie. Les fichiers JSON sont minifiés sur une ligne : un conflit porterait sur le fichier entier.
3. **Fusionner une branche dans `main`**, uniquement par avance rapide :

   ```bash
   git fetch origin
   git checkout lot-x && git rebase origin/main        # le robot a pu publier depuis la création de la branche
   # retester : tests du moteur, build du site, tests de l'interface
   git push --force-with-lease origin lot-x             # sa propre branche de lot seulement
   git checkout main && git merge --ff-only origin/main && git merge --ff-only lot-x
   git push origin main
   ```

   - Jamais de push forcé sur `main`. Si `git push origin main` est refusé, le robot vient de publier : recommencez au `git fetch`.
   - Les tests de l'interface (`ui.yml`) tournent sur chaque push d'une branche `lot-*` : attendez qu'ils passent sur le commit rejoué avant de fusionner.
4. **Conflit sur `web/data/` pendant un rebase** : gardez la version du robot.

   ```bash
   git checkout --ours -- web/data   # pendant un rebase, "ours" = la branche sur laquelle on rejoue (origin/main)
   git add web/data && git rebase --continue
   ```

5. **Nouveau champ dans les snapshots** : le site doit fonctionner sans lui tant que le robot ne l'a pas publié. C'est ainsi que l'option « Prefer steady scorers » (champ `sd`, lot 2.2) et la frise « Rest of the season » (champ `calendar`, lot 3) sont restées masquées jusqu'au premier passage du robot après leur fusion. Vérifiez le site après ce passage.
6. **Changement du modèle** : le garde-fou peut refuser le prochain backtest (section 5). Examinez l'écart, puis acceptez-le avec `accept_backtest=true` si le changement est voulu.
7. **Le workflow lui-même** : toute modification de `refresh.yml` passe par `python tools/workflow_check.py`. Tout lancement manuel, toute désactivation ou réactivation se fait sur décision du propriétaire du dépôt.
8. **`REPRISE.md`** : sur `main`, une note de fin de lot qui n'est pas encore commitée part avec la branche du lot suivant, plutôt qu'en commit direct sur `main`.

### Vérifier un passage du robot

```bash
gh run list --workflow "Refresh data" -R YoussefAGRA/fpl-analytics --limit 5
gh run view <id> -R YoussefAGRA/fpl-analytics --log | grep -E "backtest due|players back from|odds blended|nothing to publish"
git fetch origin && git log --oneline -3 origin/main -- web/data
```

- `backtest due: no (published backtest … days old …)` : le backtest n'était pas dû, les étapes Backtest et Backtest guard sont sautées.
- `minutes: N players back from an absence …` : la correction des retours de blessure du lot 1.3.
- `bookmaker odds blended into N of M upcoming matches` : le nombre de matchs à venir qui ont des cotes.
- `no data change … nothing to publish` : aucune donnée nouvelle, aucun commit.
- Un passage rouge à la seule étape « Backtest guard » veut dire que les projections du jour sont publiées, mais que le nouveau backtest a été refusé (section 5).

## 8. Mettre à jour les dépendances

**Python (moteur et CI)**
- Les bornes larges sont dans `engine/requirements.txt`. Les versions exactes sont dans `engine/requirements.lock`, installé par le CI.
- Le CI n'installe pas le paquet : il lance `python -m ...` depuis `engine/`.

```bash
pip install -U -r requirements.txt       # dans le venv, puis :
python tools/deps.py lock                # régénère requirements.lock (arbre exact, marqueurs Windows)
python tools/deps.py wheels requirements.lock --python 3.14 --glibc 2.39     # runner ubuntu-24.04
python -m pytest -q
```

**Fonction Vercel** (`web/requirements.txt`, mêmes versions que le lock ; Python 3.14 imposé par `web/.python-version`)

```bash
python tools/deps.py wheels ../web/requirements.txt --python 3.14 --glibc 2.34   # Amazon Linux 2023
```

**Node** (`web/`)
- `.nvmrc` (24), `engines` (≥ 20.9) et `.npmrc` (`save-exact`, `engine-strict`).
- Les versions exactes sont dans `package-lock.json`. Pour mettre à jour : `npm install <paquet>@<version>`, puis `npm run build`, `npx tsc --noEmit` et `npx eslint .`.

**Actions GitHub** (épinglées par SHA, version en commentaire)

```bash
gh api repos/actions/checkout/commits/v7.0.1 --jq .sha
python tools/workflow_check.py
```

## 9. Contrôles après toute modification du moteur

```bash
python -m pytest -q                  # 230 tests
python tools/workflow_check.py       # workflow valide
python tools/simulate_cache.py       # protections de l'export sur des copies (~3 min)
python -m fpl_edge check             # snapshots publiables
```

`simulate_cache.py` compare un export du store avec les snapshots publiés. Depuis que le robot publie, le store local est plus ancien que `web/data`, et les scénarios qui supposent « même store que le dernier export » échouent pour cette seule raison. Il faut alors une copie construite et exportée d'un seul tenant (`build` puis `export` avec `FPL_EDGE_DATA`, `FPL_EDGE_OUT` et `FPL_EDGE_REFERENCE` pointés vers la copie), à passer à l'outil :

```bash
SIM_STORE=COPIE/data/edge.sqlite SIM_WEB=COPIE/out SIM_REFERENCE=COPIE/reference python tools/simulate_cache.py
```

Pour comparer deux exports champ par champ, en lecture seule :

```bash
python tools/repro_check.py ANCIEN_DOSSIER NOUVEAU_DOSSIER [--top N] [--json]
```

- Code de sortie 0 : mêmes données, clés volatiles mises à part.
- Code de sortie 1 : les exports diffèrent.
- Code de sortie 2 : arguments invalides.

Usage typique : deux exports faits sur une copie des données (`FPL_EDGE_OUT` pointé ailleurs). C'est l'outil de mesure du lot 1.6 (builds reproductibles).

## 10. Limite connue

Jusqu'au lot 1.6, deux builds successifs différaient même sans nouvelle donnée : la graine des simulations changeait chaque heure, et les modèles étaient ajustés à l'heure du build. Le diagnostic complet est dans `docs/phase-2-plan.md`, lot 1.6.

Ce qui est déjà réglé :
- le temps de calcul du solveur n'est plus une différence ;
- le Wildcard précalculé dispose de 120 s au lieu de 12 s, pour s'arrêter sur son écart d'optimalité et non sur l'horloge ;
- les simulations ne dépendent plus de l'heure. Chaque match et chaque équipe a son propre flux aléatoire, tiré de (saison, GW, match, équipe) : `MatchSeeds` dans `engine/fpl_edge/models/simulate.py`. À données égales, deux builds simulent donc les mêmes points. Le backtest garde son générateur (graine 7) et reste reproductible à l'identique ;
- les modèles sont ajustés à la deadline de la prochaine GW, et non plus à l'heure du build (`stages.model_cutoff`). C'est aussi la coupure du backtest pour chaque GW. L'heure réelle ne sert plus qu'à quatre choses :
  - l'état de la GW ;
  - la disponibilité des joueurs ;
  - la capture du xP FPL, refusée à la deadline ou après (`reference.capture_fpl_ep`) ;
  - `generated_at` ;
- les tirs sont toujours dans le même ordre, quel que soit l'ordre de lecture des sources (`data.sort_shots`) : par match, dans l'ordre chronologique, puis par minute et par contenu. Cet ordre se retrouvait dans les listes de tirs publiées et dans les sommes en virgule flottante.

Vérifié le 2026-12-16 (lot 1.6, étape 6) : deux builds réels successifs sur une copie des données ne diffèrent que par les horodatages (`repro_check` : 2 fichiers horodatage seul, 706 identiques).

Vérifié en CI le 2026-12-17 (étape 7) :
- le premier passage publié (`c7cbe67`) a changé une fois 713 fichiers par rapport à la publication du 7 décembre (nouvelles graines, coupure à la deadline, ordre des tirs, 4 nouveaux joueurs) ;
- le passage suivant, dix minutes plus tard, n'a rien publié (« no data change »).

Ce qui reste :
- **Données FPL** : la propriété (`own`), les prix et les blessures changent chaque jour. Ce sont de vraies données, présentes dans chaque profil joueur : un passage quotidien publie donc les profils réellement touchés. Les mesures du 7 décembre donnent environ 48 joueurs par jour pour `own` et 17 changements de prix. Sortir `own` des profils (option 8 du lot 1.6) a été écarté le 2026-12-16 : le gain serait faible.
- **Activation quotidienne** : faite le 2026-12-17 à 17:35 UTC, avec l'accord du propriétaire du dépôt. Le 2026-12-18, aucun passage planifié n'avait démarré à 12:20 UTC. Avec l'accord du propriétaire, un passage manuel a été lancé (run `50294292212`, 12:22 UTC) et a publié `3f6c623`. Le passage planifié est finalement parti à 12:42 UTC (run `50297611851`), avec six heures de retard ; les suivants aussi partent vers midi UTC (section 4).
- **Taille d'une publication quotidienne** : ce passage a changé 642 fichiers, pour environ 0,9 Mo d'historique Git compressé (mesuré avec `git bundle`). Le changement de statut d'un seul joueur modifie les simulations de toute son équipe (un flux aléatoire par équipe et par match), donc les profils de tous ses coéquipiers. C'est voulu : le résultat reste reproductible à données égales. Pour 7,7 Mo de snapshots, cela fait environ 30 Mo par mois dans l'historique.

## 11. Données dérivées : correctifs appliqués sans toucher aux données

- **Tirs Understat** (lot 1.1). Le fichier d'archive a renommé le champ domicile/extérieur (`h_a` jusqu'en 2021, `home_away` ensuite). Le code ne lisait que `h_a`. Tous les tirs de 2022-23 à 2024-25 étaient donc comptés à l'extérieur, ce qui faussait le xG par équipe des matchs sans xG Opta (début de 2022-23).
  - Correction dans `sources/understat_cache.unify`, qui lit les deux champs et échoue si un tir n'a pas de côté.
  - La table `us_shots` est reconstruite à chaque `fetch` depuis l'archive en cache : le robot applique la correction à son prochain passage, sans collecte ni modification manuelle.
- **Joueurs sans minute** (lot 1.1). La collecte FPL ne lit `element-summary` que pour les joueurs qui ont joué. Les saisons archivées, elles, ont une ligne par joueur de l'effectif et par match.
  - `data.unused_player_rows` ajoute au chargement une ligne à 0 minute par match terminé de l'équipe actuelle de ces joueurs.
  - Rien n'est écrit dans le store.
