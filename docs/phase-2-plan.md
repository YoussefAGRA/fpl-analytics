# FPL Edge : plan de la phase 2 (rédigé le 2026-12-07)

Objectif : une application FPL complète et fiable, avec un moteur prédictif calibré, un optimiseur de transferts rapide, une gestion des chips sur toute la saison et un dashboard interactif « Mon équipe », dans la direction « Floodlit » validée (`docs/step0-report.md`).

Règles inchangées : aucun commit, push, déploiement ni collecte complète sans accord explicite ; aucune donnée supprimée ; architecture de `docs/step0-report.md` respectée.

## Point de départ (audit du 2026-12-07, avant le lot 0 ; état actuel : « État du lot 0 » plus bas)

| Sujet | État |
|---|---|
| Git | `main` = `origin/main` = `5226534`, 0 commit d'avance ou de retard. Seule modification locale : `REPRISE.md` (journal commit, remote, push), plus ce fichier. |
| GitHub | Dépôt privé, `main` non protégée, aucun secret, aucun cache Actions. Workflow « Refresh data » jamais exécuté, **suspendu le 2026-12-07 à 14:33 UTC** (`disabled_manually`) en attendant le lot 0. |
| Permissions Actions | Jeton par défaut en lecture seule ; le workflow demande `contents: write` (seule permission utile, pour committer `web/data/`). Toutes les actions tierces sont autorisées et ne sont pas épinglées par SHA. |
| Moteur | 42 tests verts. Dépendances non figées (versions locales = dernières versions PyPI, toutes disponibles en wheels Linux pour Python 3.14). |
| Backtest | 5 saisons, 155 GW, 62 289 prévisions. Sur les 109 GW comparables, modèle 1,776 / 0,455 contre xP FPL 2,107 / 0,364. Biais −0,32 ; hauls sous-estimés ; modèle d'équipes moins bon que le marché (log-loss 0,992 contre 0,968). La saison 2026-27 n'a pas encore de comparaison avec le xP FPL : cette référence (`raw/fpl_ep`) ne contient que la GW15, et uniquement dans le cache local. |
| Web | 714 pages, `tsc`, `eslint` et build propres sur un clone neuf ; QA 390/1280 sans défaut. Tous les éléments de la checklist step0 existent. Partiels : animations d'entrée (seule la carte des tirs anime), pas de service worker (PWA installable, mais pas de mode hors ligne). L'optimiseur n'a jamais tourné sur Vercel. |
| Docs | README (Fedora, non testé sur Fedora), step0-report, REPRISE. `web/README.md` est encore le texte de create-next-app. Pas de document de méthodologie. |

## Risques identifiés sur le workflow

Suite donnée :
- 1, 2 et 5 traités par le lot 0 ;
- 3 encadré par la règle 0.6 ;
- 4 traité pour les horodatages seuls ; le bruit des simulations reste (lot 1.6) ;
- 6 vérifié par le dry run 0.7 du 2026-12-07 (run `47930456952`) : toutes les sources répondent depuis GitHub, et la collecte à froid prend 36 min 25 s.

1. **Perte des backtests publiés (bloquant).** Avec un cache vide (premier passage, ou purge par GitHub après 7 jours sans exécution), le store ne contient pas de résumé de backtest. `export` écrit alors `"backtest": null` dans `captain.json` et `value.json` : le backtest capitaine et celui des signaux disparaissent du site, et `backtest.json` n'est plus aligné.
2. **Push rejeté.** Le workflow pousse sans `git pull --rebase`. Si `main` bouge pendant l'exécution (qui peut durer plusieurs heures à froid), le push échoue et la journée est perdue.
3. **Conflits locaux.** Les snapshots sont du JSON minifié sur une ligne : tout export local committé en même temps qu'un commit du robot donne un conflit sur le fichier entier. Les autres fichiers (code, docs, REPRISE.md) ne sont jamais touchés par le robot.
4. **Taille de l'historique.** Le champ `generated_at` change à chaque fois, donc un commit d'environ 9 Mo de JSON (compressés en delta) part chaque jour, même sans nouvelle donnée.
5. **Deux caches qui divergent.** Le cache du robot (Actions) et le cache local ne se voient pas. La référence xP FPL d'avant la deadline s'accumule donc à deux endroits incomplets.
6. **Accès aux sources depuis GitHub non vérifié.** FotMob, FPL et football-data n'ont jamais été appelés depuis les machines de GitHub. Une première collecte à froid peut durer plusieurs heures (limite fixée à 5 h) et consomme le quota de minutes Actions du dépôt privé.

### Recommandation : suspendre le workflow maintenant

```powershell
gh workflow disable "Refresh data" -R YoussefAGRA/fpl-analytics
```

- Réversible à tout moment (`gh workflow enable "Refresh data" -R YoussefAGRA/fpl-analytics`), sans commit ni push.
- Aucun coût de données : la GW15 est déjà enregistrée en local. La prochaine référence à capturer est celle de la GW16, à prendre avant sa deadline. Il suffit d'un `python -m fpl_edge build` local après la GW15, ou du workflow réactivé une fois corrigé.

## Lots de travail (dans l'ordre proposé)

### Lot 0 : sécuriser l'existant (avant toute nouvelle fonctionnalité)
- 0.1 Suspendre le workflow : fait le 2026-12-07 (`gh workflow disable`).
- 0.2 `export` : si le store n'a pas de résumé de backtest, conserver les blocs `backtest` déjà publiés dans `web/data/` au lieu d'écrire `null`. Test unitaire dédié.
- 0.3 Workflow :
  - `git pull --rebase` puis nouvel essai avant le push ;
  - pas de commit si seuls les horodatages changent ;
  - actions épinglées par SHA ;
  - backtest lancé automatiquement si le résumé manque (option, environ 25 min).
- 0.4 Figer les dépendances : `engine/requirements.lock` utilisé par le CI, et champ `engines` (Node ≥ 20.9) dans `web/package.json`.
- 0.5 Versionner la référence honnête : exporter les `fpl_ep` d'avant la deadline dans un petit fichier JSON suivi par git, pour qu'elle survive à la perte d'un cache.
- 0.6 Règle de travail : `web/data/` appartient au robot sur `main`. En local, on ne committe pas `web/data/` et on fait toujours `git pull` avant de committer.
- 0.7 Première exécution manuelle du workflow, suivie de bout en bout (accord requis). **VALIDÉ** le 2026-12-07 : dry run, run `47930456952`.
- 0.8 Déploiement Vercel (accord requis) :
  - Root Directory `web` ;
  - vérification en production de `/api/entry/[id]` et `/api/optimize` ;
  - choix de la version Python de la fonction (le code passe la syntaxe 3.11 et 3.12). **Tranché le 2026-12-16** : Python 3.14 (`web/.python-version`), la version des tests du moteur. Vercel accepte 3.12 (défaut), 3.13, 3.14 et 3.15, et les wheels des trois dépendances existent pour 3.12, 3.13 et 3.14 (glibc 2.34) ;
  - **import du dépôt : fait par l'utilisateur lui-même** le 2026-12-17 (projet `fpl-analytics-web`, https://fpl-analytics-web.vercel.app). Vérifications en production faites le même jour : `docs/deployment.md`, section « Déploiement Vercel » (dans le README jusqu'au 2026-12-18).

Critère de fin : un passage du workflow à froid puis un passage à chaud réussissent, sans perte de backtest publié ni push rejeté.

#### État du lot 0 au 2026-12-07 (soir) : tout ce qui se fait sans accord est terminé, commité et poussé (`d864d61`). Mis à jour le 2026-12-08 : 0.7 validé.

| Point | État | Preuve |
|---|---|---|
| 0.1 | Fait | Workflow `disabled_manually`, revérifié par l'API GitHub. 0 exécution au 2026-12-07 au soir. Réactivé ensuite 12 s seulement, pour lancer le dry run 0.7, puis suspendu à nouveau. 1 exécution au total au 2026-12-08. |
| 0.2 | Fait | `export` garde les blocs publiés (cache froid, résumé partiel ou vide) et échoue sans rien écrire si rien n'est construit. `--force-backtest` est la seule façon de publier un backtest plus petit. 12 tests (`test_snapshots.py`) ; `tools/simulate_cache.py` : 9/9 scénarios sur copies des vraies données, originaux intacts. |
| 0.3 | Fait, sauf l'option de backtest automatique | Voir le détail ci-dessous. |
| 0.4 | Fait | Voir le détail ci-dessous. |
| 0.5 | Fait | `engine/reference/fpl_ep/2026-27/gw15.json` : 679 joueurs, capturé le 2026-12-07 à 13:40 UTC, deadline 2026-12-12 à 13:30 UTC. Valeurs identiques au store. Les fichiers sont écrits en LF quel que soit l'OS. 7 tests (`test_reference.py`). |
| Portabilité Linux | Faite | Index git entièrement LF ; `.gitattributes` (`* text=auto`) ajouté, sans effet sur le contenu existant (renormalisation testée sur un clone : 0 fichier modifié). Aucune collision de casse ; 128 imports TypeScript résolus avec la casse exacte ; aucune API propre à Windows ; syntaxe Python 3.12 valide (moteur et `web/api`). |
| 0.6 | Documenté | `docs/data-operations.md` §7. La règle s'applique dès que le workflow est réactivé. |
| 0.7 | **VALIDÉ** (2026-12-07) | Dry run `47930456952` réussi en 38 min 45 s, rien publié. Voir « Résultats du premier dry run » ci-dessous. |
| 0.8 | **Fait** (2026-12-17) | En ligne sur https://fpl-analytics-web.vercel.app. Pages, `/api/entry/[id]` et `/api/optimize` vérifiés en production ; redéploiement automatique à chaque push. |
| Critère de fin | Partiellement atteint | Le passage à froid a réussi, mais en dry run. Restent un passage à chaud et une vraie publication (commit et push du robot), après le lot 1.6 et avec accord. |

Détail de 0.3 (workflow) :
- `publish` : `git pull --rebase`, 3 tentatives, jamais de force ; en cas de conflit, rebase annulé et rien poussé.
- Rien de publié si seul `generated_at` change ; suppressions refusées ; arbre non propre hors données refusé avant tout commit ; `check` rejoué.
- Nouvelles étapes `reference` et `check` ; entrée `dry_run` ; cache sauvegardé même en cas d'échec ; hook Vercel seulement après un push réel.
- Actions épinglées par SHA, toutes en node24, SHA revérifiés par l'API GitHub : checkout v7.0.1, setup-python v7.1.0, cache v6.1.0.
- Validation hors ligne (`tools/workflow_check.py`, 16 tests) :
  - syntaxe YAML ;
  - SHA et permissions ;
  - ordre des étapes et références `inputs` / `steps` / commandes ;
  - absence de push forcé ;
  - 13 mutations, toutes détectées.
- Publication rejouée sur un clone superficiel du vrai dépôt, avec un remote local : 8/8 cas conformes, dont un commit concurrent rebasé et un conflit annulé (10 tests dans `test_publish.py`).
- Le backtest automatique n'a pas été fait : la protection de 0.2 rend un backtest inutile pour publier, et `backtest=true` reste disponible à la main.

Détail de 0.4 (dépendances) :
- Python : `engine/requirements.lock` (arbre exact, 24 paquets et colorama sous Windows) et Python 3.14.3 en CI. Wheels Linux vérifiées pour CPython 3.12 à 3.14 (glibc 2.39).
- Fonction Vercel : `web/requirements.txt` aux mêmes versions (glibc 2.34).
- Node : `engines` ≥ 20.9, `.nvmrc` 24, `.npmrc` (`save-exact`, `engine-strict`) ; `package-lock.json` inchangé.
- Contrôle final : `next build` 714 pages, `tsc` et `eslint` propres.

Tests du moteur : 87/87 (69 avant la reprise, plus 16 sur le workflow et 2 sur le garde-fou d'arbre propre). Procédures : `docs/data-operations.md`.

#### Résultats du premier dry run (lot 0.7, run `47930456952`)

Run lancé à la main le 2026-12-07 avec l'accord de l'utilisateur : `dry_run=true`, `backtest=false`, `main`@`d864d61`.
- Durée : 22:06:52 → 22:45:37 UTC, conclusion **success**, 38 min 45 s.
- Coût : environ 39 min facturées, soit environ 0,23 $. À confirmer sur la page Billing.
- Procédure suivie :
  1. réactivation ;
  2. un seul lancement ;
  3. désactivation dès que le run était en cours.

  Le workflow n'a été actif que 12 s, de 22:06:48 à 22:07:00 UTC, et il est **toujours `disabled_manually`**.

| Étape | Résultat |
|---|---|
| Installation et tests | Versions figées installées en 27 s ; 86 tests réussis, 1 sauté, en 11 s (premier passage sous Linux). |
| `fetch` à froid | **36 min 25 s**, aucune erreur ni avertissement HTTP. FPL : 466 fiches. vaastav : 4 saisons. Understat : 30 046 tirs. football-data : 1 650 résultats. Photos : 639/679. **FotMob : 520/520 matchs**, environ 3,5 s par match. |
| `build` | 65 s : 679 joueurs, GW15 à GW20, 20 000 simulations. |
| `reference` | GW15 réimportée depuis le fichier versionné (cache vide). Une capture plus récente, faite avant la deadline, a été écrite dans le runner mais pas publiée. |
| `export` | Les 3 blocs de backtest publiés sont conservés, et non remplacés par `null`. |
| `check` | ok |
| `publish --dry-run` | `would-publish` : 683 fichiers, 0 ajout, 0 suppression. |
| Publication réelle et hook Vercel | **sautés** ; `main` reste à `d864d61`. |
| Caches Actions | `engine-data-47930456952` (23 Mo) et cache pip (146 Mo). Ils expirent après 7 jours sans accès, vers le 2026-12-14 à 22:45 UTC. |

Validé en conditions réelles :
- 0.7 de bout en bout ;
- accès à toutes les sources depuis GitHub (risque 6) ;
- protection des backtests à froid (0.2) ;
- réimport de la référence xP (0.5) ;
- `check` et mode `dry_run` (0.3) ;
- lancement unique sans armer le cron : désactiver le workflow n'annule pas le run en cours.

Restant à traiter :
- **lot 1.6 (builds reproductibles), prérequis avant toute activation quotidienne** : sans lui, chaque passage publierait environ 700 fichiers ;
- passage à chaud avec vraie publication (critère de fin), puis 0.8 (Vercel), avec accord ;
- corrections mineures :
  - le journal « FotMob: N new matches (M HTTP requests) » compte toutes les requêtes de `fetch` ;
  - la durée à froid est annoncée comme « plusieurs heures » dans la documentation, alors qu'elle est d'environ 37 min mesurées.

Incident sans conséquence : le moniteur local s'est arrêté (`exit 4`) quand la session Claude a été interrompue. Le run n'a pas été affecté, et son état a été relu par l'API à la reprise.

### Lot 1 : moteur prédictif fiable
- 1.1 **Calibration des points.**
  - Défaut à corriger : biais −0,32 et probabilité de haul sous-estimée (23,6 % prévus contre 30,3 % observés).
  - Piste : surdispersion des buts et passes décisives (binomiale négative), puis recalibrage isotone ajusté en walk-forward.
  - Critères : |biais| < 0,1 ; courbe de fiabilité à ±2 points ; MAE et Spearman non dégradés sur les 5 saisons.
  - **Fait le 2026-12-18 sur la branche `lot-1-calibration` (`ffa180d`), aperçu Vercel vérifié, en attente de l'accord pour fusionner dans `main`.** Toutes les mesures sont faites sur une copie des données, sans réseau.
  - **Diagnostic** (une GW sur 4, 4 000 simulations, par composante du score) :
    - le biais de −0,32 vient d'abord des minutes : apparition −0,13, clean sheets −0,09 (qui dépendent aussi des 60 minutes), buts −0,05, passes −0,03, bonus −0,03 ;
    - P(60 minutes ou plus) prévue 0,394 contre 0,494 observée, P(titulaire) 0,443 contre 0,507.
  - **Corrections** :
    1. Titularisation : un modèle logistique (`players.start_probability`, coefficients `START_COEF`) remplace la moyenne pondérée des dernières titularisations.
       - Huit variables : taux de titularisation récent et long, titulaire au dernier match, série de matchs sans minute, prix, historique disponible, gardien.
       - Ajusté sur 2022-23 à 2024-25 (40 538 joueurs-matchs), vérifié sur 2025-26 et 2026-27 (19 996) : log-loss 0,461 contre 0,520, 53,1 % de titulaires prévus pour 53,1 % observés.
       - Les a priori de P(60 | titulaire) et P(entrée en jeu | remplaçant) sont recalés sur les mêmes saisons (0,92 et 0,35).
    2. `starts` non enregistré : FPL donne 0 titularisation à tous les joueurs des GW 1 à 14 de 2022-23. Ces valeurs deviennent manquantes et le modèle retombe sur « 60 minutes ou plus » (`data.unrecorded_starts_as_missing`).
    3. Tirs Understat : le côté domicile/extérieur était perdu de 2022 à 2025, ce qui faussait le xG par équipe du début de 2022-23 (détails : `docs/data-operations.md`, section 11).
    4. Facteurs buts et passes par poste, ramenés vers le facteur de la ligue avec un poids de 20 (`players.league_factors`).
       - Passes FPL par xA : environ 2,1 pour les attaquants, 1,35 pour les milieux, 1,1 à 1,3 pour les défenseurs (un seul facteur de ligue avant).
       - Buts hors penalty par npxG : 0,75 à 0,93 pour les défenseurs.
       - Publiés dans `meta.model` (`goal_factor_pos`, `assist_factor_pos`).
    5. Joueurs sans minute cette saison : la collecte FPL ne les lit pas, et le modèle les prenait pour des recrues sans historique. 213 joueurs, surtout des gardiens remplaçants, avaient de 8 à 82 % de chances d'être titulaires (Pope 66 %, Darlow 82 %, d'après la saison passée) ; 0,7 % en moyenne maintenant (`data.unused_player_rows`, `docs/data-operations.md`, section 11).
    6. Points de reprise du backtest liés au code du moteur (`stages.engine_fingerprint`) : sans cela, un backtest relancé après ce lot aurait réutilisé les saisons de l'ancien modèle.
  - **Résultats**, backtest complet sur la copie (5 saisons, 155 GW, 2 500 simulations), comparé au backtest publié :

    | Mesure | Publié | Lot 1.1 |
    |---|---|---|
    | Biais (pts par joueur et par match) | −0,317 | −0,063 |
    | RMSE | 2,668 | 2,593 |
    | Spearman (moyenne par GW) | 0,498 | 0,549 |
    | MAE | 1,679 | 1,696 |
    | Points réels du top 10 prévu | 5,596 | 5,617 |
    | Brier P(8+) | 0,058 | 0,057 |
    | Plus grand écart de fiabilité P(8+) | 8,9 pts | 5,5 pts |
    | Capitaines, 155 GW (points doublés) | 2 462 | 2 442 |
    | Capitaines, 109 GW avec xP FPL | 1 822 | 1 868 |
    | Modèle d'équipes, log-loss 1X2 (marché 0,968) | 0,992 | 0,981 |

    - Sur les 109 GW comparables au xP FPL : MAE 1,776 → 1,824, Spearman 0,455 → 0,488, biais −0,450 → −0,108 (xP FPL : 2,107 et 0,364). Notre classement bat celui du xP FPL dans 98 % de ces GW (85 % avant).
    - Par saison, de 2022-23 à 2026-27 :
      - biais −0,655, −0,239, −0,194, −0,264, −0,264 → −0,149, −0,028, −0,015, −0,079, −0,058 ;
      - Spearman meilleur chaque saison ;
      - MAE +0,010, +0,029, +0,029, +0,009, −0,018.
    - Fiabilité P(8+) : 6 groupes sur 8 à 2,2 points ou moins (jusqu'à 8,9 avant). Le groupe prévu à 34 % (395 prévisions, 0,6 %) reste 5,5 points sous l'observé.
    - 62 457 prévisions au lieu de 62 289 : avec les lignes à 0 minute, 168 prévisions de 2026-27 entrent dans l'évaluation (joueurs actifs la saison passée), comme dans les saisons archivées.
    - **Publié le 2026-12-18 par le workflow** (run `50397128513`, commit du robot `072fd57`, avec l'accord de l'utilisateur), sur 156 GW : la GW15 de 2026-27 s'est ajoutée entre-temps. 62 855 prévisions ; MAE 1,697, Spearman 0,549, biais −0,063 ; sur les 110 GW comparables, MAE 1,826 et Spearman 0,488 contre 2,107 et 0,365 pour le xP FPL. Log-loss du modèle d'équipes 0,982 (marché 0,970). Capitaines 2 454 points (référence 2 040). Fiabilité P(8+) : 7 groupes sur 8 à 1,8 point ou moins. Ces mesures correspondent à celles de la copie à 0,002 près.
    - Build complet sur la copie : `check` ok. xP moyen de la prochaine GW pour les joueurs disponibles ayant plus de 300 minutes : 2,40 → 2,64, contre 2,82 pour le xP FPL.
  - **Critères** :
    - biais : atteint au global (−0,063) et pour 4 saisons sur 5. 2022-23 reste à −0,149, sans xG Opta jusqu'à mi-saison. Sur les 109 GW comparables, −0,108 ;
    - fiabilité : atteinte sauf pour les deux groupes les plus hauts (2,2 et 5,5 points) ;
    - Spearman : atteint, chaque saison ;
    - **MAE : non atteint**, +0,017 au global (sous le seuil de 0,02 du garde-fou 1.5) et +0,048 sur les 109 GW comparables.
  - **Pourquoi le MAE monte** :
    - les points FPL sont très asymétriques (beaucoup de 0 à 2, quelques gros scores), et le MAE est le plus bas pour la médiane, pas pour la moyenne ;
    - retirer le biais rapproche la prévision de la moyenne, ce qui coûte en MAE ;
    - à décalage optimal pour chacun, le nouveau modèle a un MAE plus bas : 1,585 contre 1,622 (1,572 contre 1,618 avec le meilleur facteur multiplicatif) ;
    - l'optimiseur et le choix du capitaine additionnent des points : ils ont besoin de la moyenne.
  - **Pistes écartées après mesure** :
    - surdispersion gamma des buts (la piste de départ) : P(8+) et biais moins bons (P(8+) moyen 0,058 → 0,056, biais −0,106 → −0,131) ;
    - multiplicateurs individuels de finition, de passes et de bonus : gain hors échantillon négligeable (RMSE 2,6347 → 2,6344) ;
    - nouveau réglage de Dixon-Coles (sigma, demi-vie, poids des buts) : les valeurs actuelles (0,5, 240 jours, 0,35) restent les meilleures ;
    - variables « titulaire aux 5 ou 10 derniers matchs » : log-loss 0,4612 → 0,4608, négligeable ;
    - recalibrage isotone : pas tenté, l'écart restant ne touche que deux groupes peu peuplés.
  - **Reste à faire** :
    - les joueurs chers (7 M£ et plus) restent sous-estimés d'environ 0,4 à 0,6 point (finition au-dessus du xG, passes au-dessus du xA, bonus) ;
    - le modèle d'équipes est un peu trop confiant pour les grands favoris (λ > 2,1 : 2,42 buts prévus contre 2,30 ; CS > 35 % : 41,5 % contre 38,5 %), à traiter avec le lot 1.2 ;
    - une recrue de mi-saison qui n'a pas encore joué est comptée absente depuis le début de la saison (FPL ne donne pas la date d'arrivée), à traiter avec le lot 1.3.
  - **Site** :
    - le texte de la page Backtest (biais, fiabilité) suit désormais les chiffres au lieu d'affirmer une sous-estimation ;
    - le backtest affiché ne change qu'après un passage du workflow avec `backtest=true` (environ 25 min en CI), qui demande l'accord de l'utilisateur ;
    - d'ici là, les projections du site viennent du nouveau modèle et la page Backtest montre encore l'ancien.
- 1.2 **Modèle d'équipes et marché.**
  - Mélanger Dixon-Coles avec les cotes disponibles **avant** la deadline (pas les cotes de clôture, pour éviter toute fuite).
  - Critère : log-loss ≤ 0,975 et gain mesurable sur le MAE joueurs.
  - **Fait le 2026-12-18 sur la branche `lot-1.2-odds`**, après la décision 7 de l'utilisateur (« Oui, utilise-les »). **Résultat : gain au niveau des équipes, aucun au niveau des joueurs. Les deux critères ne sont pas atteints** (détail ci-dessous). Fusion en attente de l'accord de l'utilisateur.
  - **Données.**
    - football-data relève ses cotes d'avant-match le vendredi après-midi pour les matchs du week-end et le mardi après-midi pour ceux de semaine (`notes.txt` du site), donc avant la deadline FPL. Les cotes de clôture sont prises au coup d'envoi, après la deadline.
    - `sources/footballdata.normalise` garde les deux jeux à part : `p_*` (clôture en priorité, référence du backtest, inchangé) et `q_*` (avant-match seulement : moyenne du marché, puis Bet365, puis Pinnacle ; plus de 2,5 buts). `fixtures.csv` (matchs à venir) n'a que des cotes d'avant-match, en général pour la prochaine journée seulement.
  - **Méthode** (`models/market.py`).
    - Les cotes sont converties en buts attendus de chaque équipe avec le même modèle de score que Dixon-Coles (Poisson et correction `rho`), par moindres carrés sur P(victoire domicile), P(victoire extérieur) et P(plus de 2,5 buts). Environ 70 ms par match.
    - Mélange géométrique : log λ = w · log λ_cotes + (1 − w) · log λ_DC, seulement pour les matchs qui ont des cotes. Les bases d'équipe (contre lesquelles se mesurent les parts des joueurs) restent celles de Dixon-Coles : des cotes qui attendent plus de buts d'une équipe augmentent ses joueurs en proportion.
    - `DCModel` reçoit des surcharges par match (`overrides`, `fitted_lambdas`, `with_overrides`) ; `lambdas`, `matrix` et `predict` les suivent.
    - **Poids choisi sans regarder l'avenir.** `choose_weight` prend le poids (grille de 0 à 1 par pas de 0,1) qui prédit le mieux les scores exacts des matchs terminés. Le backtest le refait à chaque saison, sur les seules saisons calculées avant elle : 2022-23 tourne donc sans cotes, puis 0,7 pour chaque saison suivante. Le build quotidien utilise `MARKET_WEIGHT = 0.7`, la même valeur.
  - **Étude par équipe** (1 550 matchs, Dixon-Coles réajusté à chaque deadline, cotes d'avant-match) : log-loss 1X2 0,981 avec Dixon-Coles seul, 0,972 au poids 0,7, 0,973 avec les cotes seules (clôture : 0,968). Log-loss des clean sheets 0,528 → 0,525. Choisi saison par saison sur les précédentes, le poids vaut 0,7 à chaque fois ; il améliore le score exact sur 3 saisons sur 4.
  - **Backtest complet sur une copie** (5 saisons, 2 500 tirages, 155 GW, mêmes journées que le backtest local du lot 1.1, mêmes graines) :
    - joueurs, tous : MAE 1,696 → 1,696, RMSE 2,593 → 2,591, Spearman 0,549 → 0,549, biais −0,063 → −0,059 ;
    - joueurs, sous-ensemble comparable au xP FPL : MAE 1,824 → 1,824, RMSE 2,741 → 2,739, Spearman 0,488 → 0,488, biais −0,108 → −0,104, top 10 5,857 → 5,818 ;
    - sur les 124 GW avec cotes, écart de MAE moyen +0,0002 (meilleur sur 50 % des GW, moins bon sur 48 %, t = 0,19) : **aucun effet mesurable** ;
    - capitaines : 2 442 → 2 432 points (2 028 pour la référence) ; sur les GW avec xP FPL, 1 868 → 1 826 ;
    - équipes (1 560 matchs) : log-loss 1X2 0,982 (Dixon-Coles seul) → **0,976** (mélange), cotes d'avant-match 0,974, clôture 0,970 ; sur les seules saisons avec cotes, 0,984 → 0,977. Brier 0,585 → 0,581 ;
    - la surconfiance pour les grands favoris n'est pas corrigée (λ ajusté > 2,1 : 2,45 buts prévus, 2,45 après mélange, 2,30 marqués).
  - **Verdict.** Critère 1 (log-loss ≤ 0,975) : manqué de peu (0,976 au total, 0,977 sur les saisons avec cotes). Critère 2 (gain sur le MAE joueurs) : non atteint, effet nul. Le mélange rend les probabilités de match du site (victoire, nul, clean sheet, difficulté des matchs) plus justes, sans changer les projections des joueurs en moyenne.
  - **Second passage ajouté le 2026-12-21** à la demande de l'utilisateur (« Ajoute le second passage ») : 17:17 UTC, sans backtest. Voir `docs/data-operations.md`, section 4. Texte d'origine :
  - **Limite en production.** Le passage quotidien a lieu à 06:17 UTC, avant les relevés du vendredi et du mardi après-midi. Les journées dont la deadline tombe un vendredi soir ou un mardi n'ont donc pas les cotes dans le dernier build avant la deadline. Un second passage l'après-midi réglerait ce point ; c'est une modification du workflow, à faire seulement avec accord.
  - **Site** : la page Backtest montre notre modèle seul, le mélange, les cotes d'avant-match et de clôture, et le poids de chaque saison ; l'accueil mentionne le mélange ; `meta.model` exporte `market_weight` et `market_matches`.
  - **Fusionné le 2026-12-19 et publié** (avec l'accord de l'utilisateur) : run `50415259608` avec `backtest=true`, toutes les étapes en succès, commit du robot `aceb729`. 156 GW, 62 855 prévisions : MAE 1,698, Spearman 0,548, biais −0,059 ; sous-ensemble comparable MAE 1,826, Spearman 0,487 ; équipes 0,976 (seul 0,982, avant-match 0,974, clôture 0,970) ; capitaines 2 444 (référence 2 040). Mêmes chiffres que la copie à 0,002 près. Les projections de la GW16 publiées à 00:17 UTC mélangeaient les cotes des 10 matchs, avant la deadline de 11:00.
  - **Contrôles** : 167 tests (15 nouveaux dans `tests/test_market.py`), dont 54 dans le venv `requirements.lock` seul ; `tsc` et `eslint` propres ; build, export et `check` sur une copie (cotes mélangées dans les 10 matchs de la GW16) ; `simulate_cache.py` : 9 scénarios sur 9 ; `workflow_check.py` : valide. Le backtest publié ne change qu'après un passage du workflow avec `backtest=true`, sur accord.
- 1.3 **Minutes.** Mesurer l'erreur par type de joueur (rotation, retour de blessure, `chance_of_playing`) et corriger les plus gros ratés listés dans le backtest. **Fait le 2026-12-19 sur la branche `lot-1.3-minutes`** (non fusionné) :
  - **Mesure** (copie, 62 457 cas joueur-journée, 5 saisons) : le modèle des minutes est déjà bien calibré au backtest. Titularisation 52,5 % prévue pour 52,4 % ; P(60+ | titulaire) 0,936 pour 0,934 ; P(entrée | remplaçant) 0,386 pour 0,377 ; minutes par cas à 1 minute près ; joueurs en rotation (0 à 5 titularisations sur 5) à 2 points de pourcentage près. Connaître les minutes réelles ramènerait le MAE de 1,666 à 1,280, mais l'essentiel de cet écart tient à des choix d'entraîneur que rien n'annonce avant la deadline.
  - **Raté principal, invisible au backtest** : les retours de blessure. Le terme « série de matchs sans jouer » lit une absence comme une mise à l'écart. Une fois le joueur annoncé disponible ou incertain par FPL, il gardait quelques pour cent de chances d'être titulaire (João Pedro 1,7 %, Zubimendi 0,6 %, Lacroix 1,9 % en production le 2026-12-19). Le backtest ne le voit pas : les archives ne gardent pas le statut FPL de chaque journée, et son univers exclut les joueurs sans minute sur leurs 5 derniers matchs.
  - **Correction** (`players.explained_absences`, `RETURN_FACTOR`), en production seulement : quand le statut FPL explique la série en cours, ses matchs sortent de l'historique du modèle des minutes, et P(titulaire) est multipliée par un facteur de reprise selon la longueur de la série : 0,90 (1 match), 0,74 (2-3), 0,58 (4-5), 0,51 (6 et plus). La série est expliquée quand le joueur est incertain (`d`), blessé, suspendu ou indisponible avec une date de retour (`i`, `s`, `n`), ou de nouveau disponible (`a`, news effacée) avec un signal levé après son dernier match. Un joueur disponible avant son dernier match et qui n'a pas joué a été laissé de côté : rien n'est expliqué. La disponibilité FPL (`availability`) multiplie toujours le résultat.
  - **Réglage et contrôle** : facteurs ajustés sur le premier match de retour de 1 506 titulaires (6 titularisations sur 10 au moins avant la série) en 2022-23 à 2024-25, vérifiés sur 664 retours en 2025-26 et 2026-27. Titulaires 57 % ; modèle actuel 26 % (log-loss 1,021) ; historique nettoyé sans facteur 77 % (0,749) ; avec le facteur 60 % (0,633). Au deuxième match de retour, l'historique complet reste meilleur (log-loss 0,604 contre 0,614) : la correction ne vaut que tant que le joueur n'a pas rejoué. Minutes quand il est titulaire au retour : 82, 93 % jouent 60 minutes, comme d'habitude.
  - **Recrues de mi-saison** : les lignes à zéro minute des joueurs sans minute commencent à leur arrivée (`team_join_date` de FPL) et non plus au début de la saison (`data.unused_player_rows`). 7 joueurs concernés aujourd'hui, tous remplaçants ; l'effet viendra avec le mercato de janvier.
  - **Effet sur une copie** (bootstrap du 2026-12-18) : 33 joueurs revenant d'une absence expliquée changent. Exemples : Gakpo 5 % → 47 % de chances d'être titulaire, 1,6 → 12,1 points sur 6 journées ; Saka 0,9 → 11,5 (de retour le 20 décembre). Les autres joueurs ne bougent qu'au bruit de simulation près (0,015 point en moyenne sur 6 journées pour leurs coéquipiers). Le classement des capitaines ne change pas.
  - **Backtest inchangé** : sans statut FPL, rien n'est expliqué. Les états des joueurs sont identiques à l'ancien code à 39 deadlines réparties sur les 5 saisons (écart maximal 0).
  - **Limites** : les facteurs sont mesurés sur des joueurs qui ont joué leur premier match de retour, donc un peu généreux pour un joueur laissé sur le banc. Les absences de plus de 20 matchs sont rares (11 retours, 27 % de titulaires) : pas de facteur à part. Un joueur mis à l'écart puis blessé verrait toute sa série expliquée. Une source publique (FPL-Core-Insights) archive le statut FPL de chaque journée depuis 2024-25 ; elle permettrait de mesurer la correction sur le passé, mais demande un téléchargement, sans licence affichée, et donc l'accord de l'utilisateur.
  - **Pistes écartées** : variables de rotation supplémentaires (déjà testées au lot 1.1, gain négligeable) ; nouveau réglage de P(60+) au retour (inutile, 93 % comme d'habitude).
  - **Contrôles** : 173 tests (6 nouveaux dans `tests/test_returns.py`) ; build, export et `check` sur une copie.
- 1.4 **Matchups.** Ils restent désactivés tant que le backtest ne montre pas de gain. On ne les retravaille que si 1.1 à 1.3 sont terminés.
- 1.5 **Garde-fou.** Un backtest mensuel (manuel ou planifié) ; échec si le MAE se dégrade de plus de 0,02 par rapport au backtest publié. **Fait le 2026-12-19 sur la branche `lot-1.5-guard`** (non fusionné ; la fusion modifie le workflow) :
  - **Fréquence** : `python -m fpl_edge backtest-due` lit la date du backtest publié. À 28 jours ou plus, le passage quotidien relance le backtest. Pas de second cron : un passage manqué est rattrapé le lendemain. Le backtest publié date du 2026-12-19 ; le premier passage automatique viendra vers le 16 janvier 2027.
  - **Règle** (`snapshots.backtest_guard`) : moyenne, journée par journée, de l'erreur absolue du modèle (`series`) sur les journées que le nouveau et le publié couvrent tous les deux. Les nouvelles journées ne comptent pas, pour ne pas confondre une journée plus dure avec un modèle moins bon. Échec au-delà de +0,02 point ; à moins de 20 journées en commun, rien à comparer. Le classement (Spearman) est rapporté, pas jugé.
  - **Effet** : `export` garde le backtest publié comme référence (`choose_backtest`), et la dernière étape du workflow (`guard`) termine le passage en échec après la publication des projections du jour. Un modèle dégradé ne prive donc pas le site de ses mises à jour, mais il ne devient jamais la nouvelle référence sans examen. Nouvelle entrée `accept_backtest` du workflow (et `export --force-backtest` en local) pour accepter un changement.
  - **Contrôle sur les vrais backtests** : copie locale contre robot, même code, 0,0000 (aucune fausse alerte) ; lot 1.1 publié contre lot 1.2 publié, +0,0003 ; phase 1 contre lot 1.1, +0,016 d'erreur pour +0,051 de classement. Ce recalibrage volontaire du lot 1.1 passe sous le seuil, mais de peu : un futur changement du même type pourra demander `accept_backtest`.
  - **Contrôles** : 181 tests (8 nouveaux dans `tests/test_guard.py`), dont 21 dans le venv `requirements.lock` seul ; `workflow_check.py` : valide ; `simulate_cache.py` : 11 scénarios sur 11, dont deux nouveaux (modèle dégradé de 0,03 : refusé, publié gardé, `guard` en échec ; accepté avec `--force-backtest` : publié, `guard` passe).
  - **Pistes laissées** : juger aussi le classement (il compte plus que l'erreur pour choisir des joueurs, et l'erreur moyenne favorise les prévisions basses) ; ce serait un changement de la règle du plan, sur décision de l'utilisateur.
- 1.6 **Builds reproductibles** (constat du lot 0). **Prérequis avant toute activation quotidienne du workflow** : le workflow reste `disabled_manually` tant que ce point n'est pas réglé.
  - Constat : la graine Monte Carlo change chaque heure et les modèles sont ajustés à la date du jour. Deux builds sans nouvelle donnée diffèrent donc, et chaque passage du workflow commiterait environ 700 fichiers.
  - Confirmé par le dry run du 2026-12-07 (run `47930456952`) : 683 fichiers auraient été publiés.
  - Piste : graine dérivée d'une empreinte des entrées, et pas de build si l'empreinte n'a pas changé.
  - Critère : deux builds successifs sans nouvelle donnée produisent `publish` → `unchanged`.
  - **Audit du 2026-12-09**, en lecture seule (mesures en mémoire sur une copie du store, sans build complet).
    - Les 683 fichiers s'expliquent par l'horloge et la graine seules : 674 profils joueurs (tous sauf 5 joueurs au statut `u`), 8 fichiers agrégés (`meta`, `players`, `teams`, `fixtures`, `captain`, `matchups`, `value`, `planner`) et `gw15.json`. Les 20 fichiers `teams/*.json` sont identiques.
    - Graine horaire : une autre graine change le xP de 502 des 508 joueurs qui ont des points simulés (écart médian 0,010 ; erreur Monte Carlo médiane 0,015).
    - Coupure à `now` au lieu de la deadline, comme le fait pourtant le backtest : à données égales, les taux changent pour 644 joueurs en 1 h et pour 678 en 24 h ; 45 des 60 matchs à venir changent en 24 h.
    - Planner : le temps de calcul `seconds` est publié, et le Wildcard atteignait sa limite de 12 s (6,5 à 12,3 s mesurés), donc son résultat dépendait de la machine.
  - Plan en 8 étapes :
    1. outil de diagnostic ;
    2. planner ;
    3. graines déterministes par (saison, GW, match, équipe) ;
    4. coupure des modèles à la deadline ;
    5. tri explicite des tirs ;
    6. validation locale sur copie (accord requis) ;
    7. deux runs CI, publication réelle puis `unchanged` (accord requis) ;
    8. options : `own` hors des profils, prix gelés pour le prior, empreinte des entrées.
  - **Étapes 1 et 2 faites le 2026-12-09** (commitées en local, non poussées) :
    - **1** : `engine/fpl_edge/repro.py` (comparaison champ par champ) et `engine/tools/repro_check.py`. `publish --dry-run` journalise le rapport par groupe de fichiers et par champ.
    - **2** : `seconds` ajouté à `snapshots.VOLATILE_KEYS`. Le Wildcard du `build` dispose de 120 s (`stages.PLANNER_TIME_LIMIT`), avec un avertissement s'il s'arrête avant l'optimum. `ilp.py`, ses valeurs par défaut et `web/api/_ilp.py` sont inchangés.
    - Tests : 102/102 (15 nouveaux).
  - **Étape 3 faite le 2026-12-09** (commitée en local, non poussée) : graines Monte Carlo déterministes.
    - `simulate.MatchSeeds(season, gw)` : un générateur pour le score de chaque match et un pour les joueurs de chaque équipe, tirés par `SeedSequence` de (graine de base 7, saison, GW, domicile, extérieur, équipe). `simulate_gw` accepte ces graines, ou un générateur unique comme avant.
    - `build` passe par `stages.simulate_horizon`, sans horloge. La graine horaire a disparu. Une GW est tirée de la même façon qu'elle soit la première de l'horizon ou plus loin. L'ordre des coups d'envoi et les autres matchs n'ont plus d'effet. Si une équipe change, seuls ses propres tirages changent.
    - Le backtest n'est pas modifié : il garde la graine 7 et un générateur par GW. Ses tirages sont identiques bit pour bit (test de référence, plus une comparaison ancien/nouveau code sur le GW15 réel).
    - Mesures sur une copie du store (GW15, 679 joueurs) :
      - deux exécutions sont identiques ;
      - avant le changement, le xP de 596 joueurs changeait d'une heure à l'autre ;
      - l'écart avec l'ancien tirage reste dans l'erreur Monte Carlo (0,29 % des joueurs à |z| > 3) ;
      - pas de ralentissement (environ 8,9 s par GW à 20 000 tirages).
    - Tests : `test_simulate.py` (10 nouveaux), 112/112.
  - **Étape 4 faite le 2026-12-09** (commitée en local, non poussée) : coupure des modèles à la deadline.
    - `stages.model_cutoff(ev, gw, now)` renvoie la deadline de la GW projetée. `stages.fit_models` regroupe les six ajustements qui en dépendent : Dixon-Coles, facteurs de ligue, états des joueurs, profils d'équipes et de joueurs, valeur cachée. `build` les utilise. C'est la coupure du backtest (`walkforward.run`), qui n'est pas modifié.
    - L'heure réelle (`now`) ne sert plus qu'à quatre choses : l'état de la GW, la disponibilité des joueurs, la capture du xP FPL et `generated_at`. `model_cutoff` avertit si la deadline est déjà passée (bootstrap périmé).
    - Capture du xP : `reference.capture_fpl_ep` refuse toute capture à la deadline ou après, et ne la met ni dans le store (que lit le backtest) ni dans les fichiers. Elle date la capture de `now`, l'heure même qui a été comparée à la deadline, et non plus de la fin du build. Dans le store, la seule capture existante (GW15, 7 décembre) est antérieure à sa deadline.
    - Mesures sur une copie du store (GW15, 679 joueurs) :
      - aucune donnée entre l'heure du build et la deadline ;
      - `fit_models` donne exactement les mêmes modèles que les appels d'avant, à coupure égale ;
      - mercredi 13:00 et samedi 11:05 donnent des modèles identiques ;
      - le passage de `now` à la deadline change le xP du GW15 d'un écart médian de 0,005 (maximum 0,042), sous l'erreur Monte Carlo médiane de 0,013.
    - Tests : `test_cutoff.py` (5, sur une saison synthétique) et 6 dans `test_reference.py` ; 123/123.
  - **Étape 5 faite le 2026-12-09** (commitée en local le 2026-12-16) : ordre explicite des tirs.
    - Constat :
      - les tirs FotMob suivent l'ordre dans lequel SQLite rend les matchs (`iter_raw`, sans `ORDER BY` ; c'est aujourd'hui l'ordre de l'index, donc des clés) ;
      - les tirs Understat suivent l'ordre du fichier publié par la source ;
      - rien ne garantit que ces ordres restent les mêmes d'une collecte à l'autre.
    - Effet mesuré sur une copie du store, en mélangeant les tirs sans changer leur contenu :
      - les listes de tirs publiées changent dans 20 fiches équipes sur 20 et dans 497 fiches joueurs sur 571 ;
      - les taux de 616 joueurs changent au dernier bit (3e-17) ;
      - Dixon-Coles et les profils d'équipes ne changent pas.
    - Correction : `data.sort_shots` trie les tirs unifiés selon `data.SHOT_ORDER` : saison, coup d'envoi, match, source, minute, puis toutes les colonnes qui distinguent deux tirs (valeurs manquantes à la fin). Les autres colonnes s'en déduisent : adversaire, domicile, cadré, zone. Aucune ligne n'est retirée ni modifiée. `_unified_shots` l'applique, donc le build et le backtest aussi.
    - Mesures sur une copie du store (43 462 tirs, sans build) :
      - avec le tri, des tirs mélangés donnent exactement les mêmes données, les mêmes modèles, la même simulation du GW15 et les mêmes listes exportées ;
      - par rapport à l'ancien ordre : mêmes tirs, mêmes sommes, mêmes modèles et même xP du GW15, au bit près ;
      - seul l'ordre des listes de tirs exportées change, avec le même contenu : 20 listes d'équipes sur 20 et 118 listes de joueurs sur 571. Le site trie lui-même les tirs par xG avant de les dessiner.
    - Tests : `test_shot_order.py` (5 tests) ; 128/128.
  - **Étape 6 faite le 2026-12-16** (accord du 2026-12-16 : « termine ce que tu faisais ») : deux builds réels sur une copie.
    - Copie complète du store, des tables, de `engine/reference` et de `web/data` dans un dossier temporaire. Les vrais fichiers ne sont pas touchés : `FPL_EDGE_DATA`, `FPL_EDGE_REFERENCE` et `FPL_EDGE_OUT` pointent vers la copie. `build` puis `export`, deux fois de suite, sans `fetch` (aucun appel réseau).
    - Durée : 136 à 139 s par build. Wildcard optimal en 9,25 s et 8,44 s, loin de la limite de 120 s.
    - Avertissements attendus : bootstrap périmé (deadline du GW15 passée, données du 7 décembre) et capture du xP FPL refusée (après la deadline).
    - **Critère atteint** : `repro_check out1 out2` donne « 2 timestamp-only, 706 identical », code 0. Deux builds sans nouvelle donnée publient donc les mêmes valeurs.
    - Contre la publication actuelle (`web/data` du 7 décembre) : 707 fichiers changent, 1 est identique. C'est un changement unique, dû aux étapes 3 à 5 : nouvelles graines, coupure déplacée du 7 décembre à la deadline du 12 décembre, ordre des tirs. Champs touchés : projections (xp, sd, minutes…), taux, fenêtres de valeur, histogrammes.
    - Le site a été construit sur cet export (714 pages, `tsc` et `eslint` propres) et contrôlé page par page. Voir « Contrôle du site du 2026-12-16 » ci-dessous.
  - **Étape 8 tranchée le 2026-12-16 : aucun changement.** Mesures sur le vrai bootstrap du 7 décembre (11 391 215 équipes, 2,1 jours après la deadline du GW14) :
    - `own` (arrondi à 0,1) changerait pour environ 48 joueurs par jour, et 75 joueurs bougent d'au moins 0,05 % par jour ;
    - environ 17 changements de prix par jour, et 202 joueurs ont une information (`news`) ;
    - sortir `own` des profils n'éviterait donc qu'environ 48 fichiers par jour, alors que les prix et les blessures changent de toute façon les projections. Prix gelés et empreinte des entrées : inutiles, puisque les données FPL changent chaque jour.
    - Conséquence : un passage quotidien publiera les profils dont les données ont réellement changé, et seulement eux.
  - **Étape 7 faite le 2026-12-17** (accord du 2026-12-17) : lancements manuels avec publication réelle.
    - Pour chaque lancement, le workflow est réactivé le temps du `workflow_dispatch` (10 à 13 s), puis remis en `disabled_manually`. Le run lancé continue seul ; le cron de 06:17 ne peut pas partir.
    - Run `50108795055` (17:03 UTC) : échec aux tests unitaires, en 1 min. Rien n'a été collecté ni publié. `test_repro` lance `tools/repro_check.py` comme script, et l'outil n'importait pas `fpl_edge` en CI, qui n'installe que `requirements.lock`. En local, le moteur est installé en mode éditable, ce qui masquait le défaut. Corrigé dans `056bbfe` : l'outil ajoute lui-même le dossier du moteur au chemin d'import. Vérifié dans un venv construit comme le CI (128/128), puis poussé.
    - Run `50111977321` (17:18 UTC, sur `056bbfe`) : succès en 8 min, le cache ayant été restauré (fetch 5 min 36 s, build 58 s). Publication `c7cbe67` par le robot : 713 fichiers, dont 708 modifiés et 5 ajoutés (4 nouveaux joueurs FPL et la référence du GW16). Aucune suppression. Le changement ponctuel annoncé à l'étape 6 a donc eu lieu.
    - Références du xP FPL : GW16 capturé le 2026-12-17 à 17:25 UTC, avant la deadline du 19 à 11:00. GW15 remplacé par la capture du dry run (2026-12-07 à 22:45 UTC), plus proche de sa deadline du 12 que celle de 13:40 ; c'est la règle de `save_fpl_ep`.
    - Run `50114044257` (17:28 UTC, sur `c7cbe67`) : succès en 2 min 30 s. `publish` : « no data change (2 timestamp-only files restored): nothing to publish ». **Critère de fin du lot 1.6 atteint en CI** : un second passage sans nouvelle donnée ne publie rien.
  - Commits du lot 1.6 poussés le 2026-12-16 (`d864d61..4550365`), puis `62cb961` et le correctif `056bbfe` le 2026-12-17, avec l'accord de l'utilisateur.
  - **Lot 1.6 terminé.**

#### Contrôle du site du 2026-12-16

- Build de production sur l'export de l'étape 6 : 714 pages. `tsc` et `eslint` propres. 60 pages contrôlées (code 200, aucun `NaN`, `undefined` ni erreur affichés).
- La QA d'origine ne couvrait que 390 et 1280 px. Un audit automatique de 23 pages entre 768 et 1180 px a trouvé, entre 768 et 1279 px, des blocs à deux colonnes qui écrasaient leur texte :
  - bandeau Capitaine de l'accueil : nom tronqué en « H… » à 1024 px, texte superposé à l'histogramme à 768 px ;
  - cartes de la page Capitaine ;
  - profil « against peers » ;
  - calibration, plus gros écarts et résultats de matchs du Backtest.
- Deux défauts touchaient aussi les largeurs de référence :
  - la courbe de forme débordait de son cadre (défilement horizontal de la page à 1024 px, débordement à 375 px) ;
  - le libellé « Goals prevented » du radar des gardiens était coupé à toutes les largeurs.
- Corrigé dans `4550365`. Mise en page identique à 390, 1280 et 1440 px (géométrie de tous les éléments comparée sur 23 pages), hormis ce libellé, et à 375 px la courbe, qui ne déborde plus.
- Optimiseur (`web/api/optimize.py`, Python 3.14) testé en local sur cet export : plan sur 6 GW optimal en 4,6 s pour une équipe de test, 3 GW avec comparaison des chips en 2,2 s, refus d'une équipe invalide (400). `/api/entry/[id]` : 200, 400 ou 404 selon le cas.
- Limite connue, inchangée : une fiche joueur ou équipe d'identifiant inconnu affiche la page 404 avec `noindex`, mais avec le code HTTP 200. C'est le rendu en flux de Next (`cacheComponents`). Les autres adresses inconnues renvoient bien 404.

### Lot 2 : optimiseur de transferts
- 2.1 **Performance.** Horizon 6 GW en moins de 10 s pour une vraie équipe (aujourd'hui environ 28 s, avec repli sur 3 GW). **Fait le 2026-12-18 sur la branche `lot-2.1-optimizer-speed` (`b06da57`), fusionné dans `main` le même jour avec l'accord de l'utilisateur (`76b91b3`), production vérifiée.**
  - Mesures de départ, 13 vraies équipes publiques, 6 GW, 1 hit, un seul cœur : médiane 11 s, maximum 38 s. Pire : un calcul coupé par la limite de temps rendait des plans de 10 à 65 points sous l'optimum, et la production coupait à 20 s.
  - Trois changements dans `ilp.py` (détails dans son en-tête) :
    - titulaires et capitaine en variables continues : à effectif entier, leur choix est un flot, donc entier, et le XI publié est recalculé exactement ;
    - transferts gratuits en une seule inégalité au lieu d'un interrupteur big-M. Chaque plan est revérifié avec la vraie règle FPL ; si un hit a « acheté » un transfert gratuit (ce que la FPL interdit), l'interrupteur exact est ajouté et le modèle résolu à nouveau ;
    - départ depuis un bon plan : relaxation LP (borne supérieure), puis RENS (on garde les choix entiers de la LP, petit MIP), puis une branche sur le choix fractionnaire qui engage le plus d'argent (garder ou vendre un joueur cher). Un plan à moins de 0,5 % de la borne est prouvé sans MIP complet.
  - Chaque résultat donne `proven_gap`, l'écart maximal prouvé avec le meilleur plan possible. Le site l'affiche quand la limite de temps arrête la recherche. L'API donne 7 s au plan et 3 s à la comparaison Wildcard.
  - Résultat, appel complet de l'API (plan et chips) sur un cœur : médiane 6,2 s, maximum 8,9 s, tous les plans à moins de 1,3 % du meilleur (prouvé), 8 sur 13 optimaux à 0,5 % près.
  - **Sur l'aperçu Vercel de la branche (2026-12-18)**, avec les équipes du jour : les 13 plans sur 6 GW sont optimaux à 0,5 % près. Appel complet vu du navigateur : médiane 1,3 s, maximum 7,7 s (dont 3,1 s de comparaison Wildcard). Équipe 1 : 3 GW en 1,4 s, 0 ou 2 hits en 5,5 s, Wildcard joué en 0,9 s ; équipe de 14 joueurs : 400 ; GET : 405. Parcours « Mon équipe » complet (chargement, plan et chips), aucune erreur dans la console hors ces deux tests.
  - Pistes écartées après mesure : vivier plus petit (pas plus rapide), départ par vivier réduit, plongée LP, relax-and-fix, fenêtres de deux semaines, réglages de HiGHS (gains noyés dans les variations du processeur), CBC (bien plus lent).
- 2.2 **Contraintes utilisateur.** Joueurs verrouillés ou exclus, banque cible, nombre maximal de hits, prise en compte de l'incertitude des points. **Fait le 2026-12-19 sur la branche `lot-2.2-constraints`.**
  - **Joueurs.** Dans « Mon équipe », un toucher sur un joueur le garde toutes les semaines (`locked`), un second le fait vendre, un troisième le rend au plan. Un joueur exclu déjà dans l'équipe part dès la première semaine qui permet un transfert (après une Free Hit jouée cette semaine-là) et n'entre pas non plus dans l'équipe Free Hit. Une croix à côté de chaque achat proposé l'exclut (« ne jamais acheter ») et relance le plan.
  - **Banque cible.** Argent laissé en banque après la dernière journée du plan (`min_bank`), pour un transfert prévu plus tard.
  - **Hits.** Plafond sur tout le plan (`max_total_hits` : aucun, 1, 2 ou 4 ; 2 par défaut), en plus du plafond par semaine (2 au plus). Sur six équipes, les plans par défaut prennent 0 hit en moyenne.
  - **Incertitude des points : étude.** 35 483 prévisions du walk-forward (2024-25 à 2026-27, GW2 et suivantes). L'écart-type simulé de chaque prévision est calibré : 2,49 prédit, 2,57 observé ; l'écart réduit a un écart-type de 1,045 ; prédit et observé concordent dans chaque décile (de 0,94 / 1,13 à 3,86 / 3,91). À points attendus égaux, un écart-type plus large donne bien des points plus dispersés (tranche 1,5 à 2,5 points : 2,15 contre 2,97 observés), sans biais de moyenne.
  - **Incertitude : option.** « Prefer steady scorers » : le plan maximise les points attendus moins 0,5 × l'écart-type de chaque joueur. Les points affichés restent des points attendus. Mesuré sur 6 équipes, plans de 6 GW : −0,65 % de points attendus en moyenne (jusqu'à −1,5 %) pour −1,8 % de dispersion, un joueur du XI changé sur onze en moyenne ; équipe Free Hit d'une semaine : −0,4 % de points pour −2,3 % de dispersion. Écartés après mesure : un poids de −1,0 (−6,8 % de points) et l'option inverse « potentiel » (+0,3 à +1,0 : +0,1 % de points, +0,5 à +1,5 % de dispersion). Dans nos projections, les joueurs au plus fort potentiel sont déjà ceux qui ont le plus de points attendus.
  - **Données.** `players.json` gagne `sd`, l'écart-type de chaque semaine à 2 décimales : +22 Ko (354 Ko sur la copie). L'option apparaît sur le site au premier passage du robot qui l'exporte ; avant, elle est masquée, et l'API répond 400 si on la demande.
  - **Erreurs.** Réglages contradictoires (garder et exclure le même joueur, garder un joueur sans projection) ou impossibles (trop d'argent à garder, trop de ventes pour les transferts permis) : réponse 400 avec une explication, au lieu d'un 504 « aucun plan à temps ». Le solveur s'arrête dès que la relaxation LP n'a pas de solution.
  - **Chips.** La comparaison des chips applique les mêmes réglages au plan Wildcard (joueurs gardés et exclus, banque, hits, risque) et, à l'équipe Free Hit, les exclusions et le risque.
  - **Temps de calcul.** Inchangés : 7 s au plus pour le plan, comme au lot 2.1.
  - **Contrôles.** 203 tests, dont 22 nouveaux : `tests/test_constraints.py` (9), `tests/test_api_settings.py` (3, l'API sur un `players.json` synthétique) et 10 tirages aléatoires de réglages dans `tests/test_optimizer_properties.py`, vérifiés par le code de ce fichier, indépendant du solveur. Build, export et check sur une copie des données : OK.
- 2.3 **Tests de propriétés sur des équipes aléatoires.** Toujours 15 joueurs, budget, 3 par club, formation valide, FT et hits cohérents. La copie `web/api/_ilp.py` reste testée contre le moteur. **Fait avec le lot 2.1** : `engine/tests/test_optimizer_properties.py`, 14 tests. Équipes, banques, transferts gratuits, limites de hits, chips, verrous et exclusions tirés au hasard ; chaque plan est vérifié par un code indépendant du solveur (meilleur XI par force brute). S'y ajoutent un piège à transfert gratuit acheté et un calcul coupé par la limite de temps. 142/142 en local et dans un venv construit depuis `requirements.lock` seul.

### Lot 3 : gestion des chips sur la saison
**Fait le 2026-12-19 sur la branche `lot-3-chips`, après l'accord de l'utilisateur (« Lance le lot 3 »).**
- **Règles FPL suivies** (pages officielles de la Premier League, vérifiées le 2026-12-19) : deux jeux de chips par saison ; ceux de la première moitié doivent être joués avant la deadline de la GW19 et ne sont pas reportés ; le second jeu s'ouvre en GW20 ; une chip par semaine ; pas de Free Hit deux semaines de suite (par exemple GW19 puis GW20) ; les transferts gratuits en réserve sont gardés pendant un Wildcard ou une Free Hit. Les fenêtres viennent de `meta.rules.squad.chips`.
- 3.1 **Calendrier de la saison.** `meta.json` gagne `calendar` : chaque journée restante avec son nombre de matchs, les clubs qui jouent deux fois (doubles) ou pas du tout (blanks), et le nombre de matchs reportés sans journée (+2 Ko). Calculé à partir des fixtures par `season_calendar` dans `stages.py`. Dans `/planner`, une frise « Rest of the season » montre les journées restantes, marque la GW19 (fin du premier jeu de chips) et les doubles et blanks connus. Aujourd'hui, 2026-27 n'en a aucun : les 380 matchs ont une journée, dix par journée.
- 3.2 **Plusieurs chips dans un même plan.** Le solveur accepte une liste de semaines par chip (par exemple un Bench Boost en GW19 et un autre en GW20) et refuse deux Free Hit consécutives ou deux chips la même semaine. Nouvelle fonction `chip_plan` dans `ilp.py` :
  - chaque chip restante est une instance avec sa fenêtre. Une chip qui expire dans la fenêtre du plan (les chips de la première moitié, aujourd'hui) est jouée ou perdue. Une chip qui peut attendre n'est placée que sur une double (Bench Boost, Triple Captain) ou une blank (Free Hit) : sa valeur plus tard échappe aux six semaines projetées ;
  - gains rapides par semaine, comparés au plan sans chip : le banc prévu (Bench Boost), le capitaine prévu (Triple Captain), la meilleure équipe d'une semaine moins le XI prévu (Free Hit), un plan complet par semaine pour un Wildcard qui expire ;
  - calendriers candidats : une chip par semaine, pas de Free Hit consécutives, le plus de chips qui expirent possible ; les trois meilleurs selon les gains rapides, plus le meilleur qui joue un Wildcard la semaine avant un Bench Boost ;
  - chaque candidat est résolu en entier, chips en place ; celui qui rapporte le plus de points attendus (hits compris) est recommandé. C'est le meilleur des calendriers résolus, pas une preuve sur tous les calendriers.
- 3.3 **Dans « Mon équipe ».** Le lien vers l'équipe renvoie aussi `chips_left` (chips non jouées et leur fenêtre). La case « Plan my chips (about 30 s) » (décochée par défaut, car l'ancienne comparaison prenait 3 s et celle-ci jusqu'à 25 s) affiche :
  - le calendrier recommandé et son gain sur la fenêtre, face au plan sans chip ;
  - un tableau des gains rapides de chaque chip à chaque semaine, la semaine recommandée en ambre, les chips qui expirent marquées « until GW19 » ;
  - les autres calendriers résolus en entier, et le plan complet avec ces chips ;
  - les chips perdues faute de place (une par semaine), et une phrase quand une chip recommandée pourrait aussi attendre une double plus tard.
  Sans la case, une phrase sous le plan signale les chips qui expirent dans la fenêtre. Avec une chip imposée pour la semaine en cours, l'ancienne comparaison reste utilisée.
- **Mesures** (copie des données, 6 équipes, 6 GW depuis la GW15, un cœur ; 25 s de budget pour le plan des chips, en plus des 7 s du plan) :
  - 8 chips restantes (4 qui expirent à la GW19, 4 du second jeu jouables en GW20) : 21 à 25 s ; les 4 chips de la première moitié sont toutes placées avant la GW19, pour +27 à +35 points attendus sur la fenêtre ;
  - Bench Boost et Triple Captain seuls à jouer avant la GW19 : 1 à 20 s, +17 à +25 points ;
  - deux passages complets : sur 12 cas, la recommandation est à 0,1 point près la meilleure trouvée dans l'un ou l'autre passage 11 fois ; une fois, 2,4 points en dessous (28,1 contre 30,5), parce que la limite de temps a changé les calendriers résolus en entier ;
  - dans l'application (copie) : requête complète en 11 s (équipe avec un seul Wildcard à jouer) et 22 s (Bench Boost placé sur une double de test en GW20), sous la limite de 60 s de Vercel ;
  - mise en page mobile vérifiée (375 px) : un libellé caché pour les lecteurs d'écran débordait du tableau défilant, corrigé.
- **Sur l'aperçu Vercel de la branche (2026-12-19)**, données du jour (GW17 à GW22) :
  - équipe 11, un Wildcard qui expire : Wildcard en GW17, +6,5 points ; requête complète 7,8 s ;
  - même équipe avec les 8 chips (liste fictive envoyée à l'API) : Wildcard GW17, Triple Captain GW18, Bench Boost GW19, +27,1 points, la Free Hit perdue faute de place (trois semaines pour quatre chips) ; plan des chips 3,8 s, requête 8,3 s, même résultat sur deux appels. Vercel est bien plus rapide que la machine locale ;
  - GET 405 ; liste de chips mal formée 400 ; chip inconnue ignorée ; avec une chip imposée, l'ancienne comparaison ;
  - parcours « Mon équipe » complet, pages 200, console sans erreur hors ces tests. La frise reste masquée tant que le robot n'a pas publié `calendar`.
- **Contrôles.** 220 tests, dont 17 nouveaux : `tests/test_chips.py` (16 : chip jouée deux fois, Free Hit consécutives refusées, deux chips la même semaine refusées, chips qui expirent placées et chips qui attendent gardées, chip perdue faute de place, chip qui attend placée sur une double, Wildcard suivi d'un Bench Boost essayé, calendrier des doubles, blanks et matchs reportés, et 8 calendriers de chips tirés au hasard vérifiés par le contrôleur indépendant des tests de propriétés) et 1 dans `tests/test_api_settings.py` (le plan des chips par l'API). Build, export et check sur une copie des données : OK. `tsc` et `eslint` propres.

### Lot 4 : dashboard interactif « Mon équipe »
**Fait le 2026-12-19 sur la branche `lot-4-dashboard`, après l'accord de l'utilisateur (« Lance le lot 4 ») et sa décision 6 (sixième onglet).**
- 4.3 **Navigation.** Nouvelle page `/team`, « My team », en sixième onglet mobile (six colonnes de 63 px à 375 px ; 53 px à 320 px) et dans la barre latérale avant Backtest. Aucun onglet retiré. Le Planner garde son propre import d'équipe : rien n'y change.
- 4.1 **La page**, après l'import de l'ID FPL (le même ID que le Planner, gardé dans le `localStorage` de l'appareil) :
  - en-tête : rang général, points totaux, points de la dernière journée (« so far, still being played » tant qu'elle n'est pas terminée), valeur de l'équipe (prix du marché plus la banque, comme le champ `value` de FPL, vérifié sur deux équipes), banque, transferts gratuits estimés ;
  - « Gameweek N » : le meilleur XI de l'équipe pour la prochaine journée sur un terrain, le capitaine compté deux fois, et la comparaison avec le XI et le capitaine de la dernière journée jouée ;
  - capitaine : les quatre meilleurs titulaires, avec la chance de 20 points ou plus et le risque de 2 points ou moins comme dans la page Captain ; au choix d'un joueur, sa distribution de points (histogramme), son intervalle et l'écart avec le meilleur choix ;
  - ordre du banc : le gardien remplaçant, puis les remplaçants par points attendus, avec leur chance de jouer 60 minutes ;
  - l'équipe sur six journées : points attendus par journée avec l'adversaire (barre de couleur selon la difficulté du tableau des calendriers), total, et signaux : blessure, doute (avec le pourcentage et la nouvelle FPL en info-bulle), suspension, titularisation sous 60 %, blank, double, calendrier difficile ou facile sur trois journées (moyenne de difficulté ≥ 4 ou ≤ 5/3, attaque pour milieux et attaquants, défense pour les autres ; environ un quart des clubs à chaque bout) ;
  - transferts et chips : le planner des lots 2 et 3, sur l'équipe déjà chargée (sans formulaire ni calcul automatique : le plan part au clic) ;
  - la saison : meilleure journée et moyenne (sans la journée en cours), points laissés sur le banc, points perdus en hits, rang général (échelle logarithmique, le meilleur rang en haut) et valeur de l'équipe journée par journée, et le tableau de chaque journée.
- 4.2 **Interactions dans le navigateur**, sur les données publiées, sans rien envoyer :
  - « et si » : échanger un joueur contre un joueur du même poste, abordable (banque plus prix de vente FPL) et dans la limite de 3 par club ; la page recalcule le meilleur XI de chaque journée, le total sur six journées, les hits au-delà des transferts gratuits et le gain net ; échanges annulables un par un ou tous ;
  - capitaine au choix parmi les titulaires ;
  - comparaison de 1 à 3 joueurs (de l'équipe ou par recherche) : prix, sélection, points attendus par journée avec l'adversaire, total, titularisation, 60 minutes, forme, points, statut ; le meilleur chiffre de chaque ligne projetée en ambre ;
  - filtres : poste, et « seulement les joueurs avec un signal ».
- **Calcul du meilleur XI** (`web/src/components/team/squad.ts`) : le minimum de chaque poste, puis les meilleurs restants tant que le poste a de la place. Optimal parce qu'un joueur de plus à un poste ne vaut jamais plus que le précédent. Vérifié contre une recherche exhaustive sur 300 équipes tirées au hasard (écart maximal 3e-14).
- **Données.** La route `/api/entry/[id]` renvoie en plus l'historique de la saison (`entry/{id}/history`, sans appel FPL de plus), le dernier XI, le capitaine et le vice-capitaine, et, pour les 15 joueurs, la distribution des points de la prochaine journée et les quantiles des six journées (lus dans `data/players/<id>.json`). `next.config.ts` inclut ces fichiers dans la fonction de la route ; le build le confirme (683 fiches tracées). La page envoie au navigateur les ~680 joueurs projetés en version courte : 39 Ko compressés pour le HTML de `/team`.
- **Graphiques.** `SeriesChart` gagne un axe inversé, une échelle logarithmique, un format de valeur et des graduations rondes (500k, 1M, 2M, 5M ; £100m à £104m). Une seule série par graphique, pas de double axe ; le tableau de chaque journée sert de vue texte.
- **Vérifié sur une copie du site** (`scratchpad/l4/webcopy`, une blank GW18 et une double GW20 de test ajoutées à la copie seulement) : équipe publique 11 ; signaux de blank, de double et de rotation affichés, filtre des signaux (3 joueurs) ; échange Belloumi → Gomez : +2,3 points sur six journées (Belloumi était surtout remplaçant), £0,9m restant ; capitaine Rogers : −1,0 ; comparaison Haaland, Isak et recherche ; plan de transferts depuis la page en 7,8 s ; Planner inchangé ; mobile 375 px sans débordement ; console sans erreur. Deux corrections pendant la vérification : la journée en cours comptait 0 point dans la moyenne, et les graduations des graphiques étaient coupées et pas rondes.
- **Sur l'aperçu Vercel de la branche (2026-12-19)**, données du jour (GW17 à GW22), équipe 11 : équipe chargée en 1,6 s, histogramme du capitaine affiché (les fiches joueurs sont bien lues par la fonction), deux graphiques de saison, plan de transferts en 6,0 s ; toutes les pages 200, `/api/entry/abc` 400, GET `/api/optimize` 405 ; console sans erreur. Une correction trouvée là : pendant une journée en cours, l'historique FPL garde 0 point pour cette journée alors que le total de l'en-tête (résumé de l'équipe) est à jour. La route prend maintenant les chiffres en direct du résumé (points, total, rangs) pour la journée en cours.
- **Contrôles.** `tsc` et `eslint` propres ; build de production de la copie : OK (719 pages). Le moteur n'est pas touché.

### Lot 5 : finition de l'interface Floodlit
**Fait le 2026-12-19 sur la branche `lot-5-polish`, après l'accord de l'utilisateur (« Lance le lot 5 ») et ses trois décisions : installer Playwright et ajouter un workflow de tests, ne pas faire le mode hors ligne, supprimer les fichiers du modèle create-next-app.**
- 5.1 **Animations d'entrée** (step0 : « une entrée orchestrée par page, les chiffres défilent »).
  - Une page ouverte depuis un lien fait monter ses blocs l'un après l'autre (0,42 s, 60 ms d'écart, `web/src/app/template.tsx` et `.page-enter` dans `globals.css`). Les grands chiffres (tuiles de statistiques, capitaine de l'accueil, backtest, fiche joueur, points du XI de « My team ») défilent de zéro à leur valeur en 0,7 s (`web/src/components/count-up.tsx`). Le texte rendu, côté serveur aussi, est toujours la valeur finale : lecteurs d'écran et premier affichage ont le vrai chiffre.
  - La première page d'une visite s'affiche d'un coup, sans animation (premier affichage le plus rapide). Le site garde les pages visitées en vie (`cacheComponents`) : une page revue rejoue son entrée. Deux pièges trouvés pendant la vérification : le contenu de la page s'hydrate après la mise en page (streaming), donc « l'application a démarré » ne suffit pas à reconnaître la première page (c'est l'adresse de départ de la visite qui la reconnaît) ; et l'animation ne garde rien d'appliqué une fois finie (`backwards`), sinon chaque bloc deviendrait le repère des éléments `fixed` qu'il contient.
  - Retour au toucher : les boutons s'enfoncent légèrement (`scale: 0.97`, dans la couche de base pour que les styles propres d'un bouton l'emportent). Les panneaux qui s'ouvrent (choix d'un échange, « et si », comparaison, plan des chips) apparaissent en fondu.
  - Avec « réduire les animations » : rien ne bouge, ni entrée, ni chiffres, ni retour au toucher.
- 5.2 **Mode hors ligne : non fait**, sur décision de l'utilisateur. Le site reste toujours à jour ; sans réseau, il ne s'affiche pas.
- 5.3 **Accessibilité et vitesse.**
  - axe (WCAG 2.0, 2.1 et 2.2, niveaux A et AA) sur chaque section, téléphone et ordinateur : 0 problème après corrections. Corrigé : le lien « GW 17 » et le logo annonçaient un nom qui ne contenait pas leur texte visible (WCAG 2.5.3, gênant pour la commande vocale) ; les bandes et tableaux qui défilent de côté sans lien ni bouton n'étaient pas atteignables au clavier (bandeau des matchs, calendrier d'un club, tableaux du backtest, de la fiche joueur et de Scout : ils prennent maintenant le focus, avec un nom) ; le prix maximum et la recherche de Scout faisaient 36 px de haut (44 maintenant), et la recherche n'avait aucun contour au focus ; trois noms de joueur du backtest faisaient moins de 44 px de large.
  - Vitesse : Lighthouse n'est pas installé (il faudrait le télécharger). Mesure équivalente avec Chrome et les réglages mobiles nominaux de Lighthouse appliqués (processeur ralenti 4 fois, 150 ms de latence, 1,6 Mbit/s, téléphone 412 px, cache vide), médiane de 5 à 7 chargements sur le build de production local : LCP entre 1,3 et 2,4 s selon la page et la série. Seule `/scout` est sortie une fois à 3,3 s ; mesurée ensuite en alternant les chargements, elle est à 1,4 s, et différer le rendu de ses parties hors écran (`content-visibility`) n'y change rien de mesurable : l'écart venait du bruit de la machine. Le site en ligne avant le lot 5, mesuré pareil, donne les mêmes ordres de grandeur (`/scout` 3,9 s dans une série) : le lot 5 ne ralentit rien. CLS 0 sur chaque page. Le LCP est partout un texte (titre ou sous-titre de la page), donc il arrive avec le premier affichage.
- 5.4 **Tests de l'interface** (`web/tests/`, Playwright 1.66.1 et axe-core 4.14.1 en dépendances de développement, versions exactes ; `npm run test:ui` sur le build de production) :
  - chaque section (`/`, `/captain`, `/planner`, `/scout`, `/teams`, `/backtest`, `/team`), une page de club, une fiche joueur et la page 404, sur téléphone (375 px) et sur ordinateur (1280 px) : statut 200, aucun débordement horizontal, cibles d'au moins 44 px (les liens dans un texte sont exemptés, comme dans WCAG 2.5.8), aucun problème relevé par axe, console sans erreur (les images des serveurs de la Premier League sont exclues : leurs pannes ne sont pas les nôtres) ;
  - les animations : première page sans entrée, entrée à l'ouverture d'une page, entrée rejouée sur une page revue avec le même chiffre à la fin, et rien qui bouge avec « réduire les animations ».
  - 22 tests, tous verts en local (30 s). En CI : nouveau workflow `.github/workflows/ui.yml`, à chaque pull request et à chaque push sur une branche `lot-*` ; lecture seule (`contents: read`), actions épinglées par SHA comme `refresh.yml`, Chromium de Playwright, lint, `next typegen` et `tsc`, build, tests, rapport gardé 14 jours en cas d'échec. Il ne tourne pas sur les publications quotidiennes du robot. `refresh.yml` n'est pas touché.
- 5.5 **Nettoyage**, avec l'accord de l'utilisateur : `web/README.md` (le texte de create-next-app) et les 5 SVG inutilisés de `web/public/` (`file`, `globe`, `next`, `vercel`, `window`) supprimés. Aucun n'était référencé ; les icônes du site viennent de `app/icon.tsx`, `app/apple-icon.tsx` et `app/manifest.ts`. Le build passe sans dossier `public/`.
- **Contrôles.** `tsc` et `eslint` propres ; build de production local : 719 pages ; 22 tests verts ; `workflow_check.py` valide `refresh.yml` et lit `ui.yml`. Le moteur et les données ne sont pas touchés.

### Lot 6 : documentation (en continu)
- `docs/methodology.md` : modèles, protocole walk-forward, traitement de la fuite du xP FPL, limites.
- README validé sur une vraie machine Fedora.
- Règles de collaboration avec le robot (lot 0.6).
- **Fait le 2026-12-20 sur la branche `lot-6-docs`**, après l'accord de l'utilisateur (« Lance le lot 6 ») :
  - **`docs/methodology.md`** : chaque modèle avec ses paramètres tels que le code les fixe (Dixon-Coles, cotes, titularisation, disponibilité, retours de blessure, taux par 90, facteurs par poste, penalties, simulation), les couches affichées sans entrer dans les projections (matchups, valeur cachée, avec leurs résultats au backtest), l'optimiseur et les chips, le protocole walk-forward et ses mesures, la fuite du xP FPL archivé (corrélations par saison) et la façon dont le moteur l'évite, les résultats publiés du 2026-12-19, les limites et la façon de reproduire les mesures. Chaque chiffre a été recoupé avec le code ou `web/data/backtest.json` ; ceux qui viennent d'un lot précédent le disent.
  - **Règles de collaboration avec le robot** (`docs/data-operations.md`, section 7 réécrite) : ce que fait le robot, huit règles pour le travail sur le code (partir d'`origin/main`, ne jamais commiter `web/data/` ni `engine/reference/`, fusion par avance rapide après rebase, conflit sur `web/data/`, nouveaux champs masqués jusqu'au passage du robot, garde-fou, workflow, `REPRISE.md`), et comment vérifier un passage. Constat ajouté en section 4 : les passages planifiés partent vers midi UTC (12:42, 12:02 et 12:12 les 18, 19 et 20 décembre), donc après une deadline de 11:00 le jour même. Les mentions « workflow suspendu » devenues fausses sont corrigées, ainsi que le récit du 18 décembre (le passage planifié est bien parti, à 12:42).
  - **README validé sur Fedora**, sans machine Fedora disponible ici : nouveau workflow `.github/workflows/readme-fedora.yml`, qui exécute les commandes du README telles quelles dans un conteneur `fedora:latest` (paquets `dnf`, venv et tests du moteur, `npm ci`, build, tests de l'interface ; ni collecte ni publication). Il tourne quand le README, les dépendances ou le fichier lui-même changent sur une branche de lot, et à la demande. Premier passage (Fedora 45, Python 3.15, Node 22) : moteur 219 tests et 1 ignoré (il a besoin du cache local), build réussi, mais Chromium de Playwright ne démarrait pas (`libnspr4.so` manquant). La commande `dnf` des bibliothèques nécessaires est ajoutée au README ; second passage entièrement vert, 22 tests de l'interface. Reste non couvert : une vraie machine Fedora de bureau (utilisateur non root, SELinux).
  - README : 220 tests (et non plus 203), liens vers la méthodologie, heure réelle du robot.
- **README réécrit le 2026-12-18**, à la demande de l'utilisateur, sur la branche `lot-6-readme` : présentation, fonctionnalités, performance, fonctionnement, démarrage rapide, sources, limites, structure, qualité. Les détails d'exploitation (procédure Vercel, vérifications de production du 2026-12-17, workflow) sont déplacés tels quels dans `docs/deployment.md`.

## Décisions qui vous reviennent
1. ~~Suspendre le workflow~~ : fait le 2026-12-07.
2. ~~Commit et push du lot 0~~ : faits le 2026-12-07 (`d864d61`).
3. Réactivation du workflow pour 0.7 : un passage `dry_run=true` (collecte à froid, rien publié), puis un passage réel.
   - ~~Dry run~~ : fait le 2026-12-07, run `47930456952`, success ; workflow de nouveau `disabled_manually`.
   - Reste le passage réel, à chaud avec publication : après le lot 1.6 et avec accord.
   - ~~Passage réel~~ : fait le 2026-12-17 (lot 1.6, étape 7). Run `50111977321` publié (`c7cbe67`), run `50114044257` sans rien à publier. Workflow de nouveau `disabled_manually`.
   - ~~Activation quotidienne~~ : faite le 2026-12-17 à 17:35 UTC, avec l'accord de l'utilisateur. Cron à 06:17 UTC.
   - ~~Second passage quotidien~~ : décidé par l'utilisateur le 2026-12-21 (« Ajoute le second passage ») ; 17:17 UTC, sans backtest, sur la branche `lot-robot-evening-run`.
4. Où tournent les builds de référence : CI (après le lot 0) ou en local avant chaque deadline. Le xP FPL de la GW16 a été capturé en CI le 2026-12-17. Celui de la GW17 doit l'être avant le 2026-12-26 à 11:00 UTC.
5. ~~Déploiement Vercel (0.8)~~ : fait le 2026-12-17 par l'utilisateur (import), vérifié en production le même jour.
6. ~~Navigation du dashboard~~ : sixième onglet, décidé par l'utilisateur le 2026-12-19 ; fait au lot 4.
7. ~~Utilisation des cotes des bookmakers comme entrée du modèle (lot 1.2)~~ : oui, décidé par l'utilisateur le 2026-12-18 (« Oui, utilise-les »). Résultat mesuré au lot 1.2.
