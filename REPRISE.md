# FPL Edge : point de reprise

## 000. Phase 2, depuis le 2026-12-18 — lire cette section en premier

**Décisions de l'utilisateur (2026-12-18)** : lancer la phase 2 ; d'abord le lot 2.1 (optimiseur), puis le lot 1 (calibration), puis les lots 3 à 6 ; **une branche par lot**, poussée sur GitHub pour un aperçu privé Vercel, **fusion dans `main` seulement avec son accord**.

**Workflow** : actif, et les passages planifiés partent bien, mais avec 5 h 45 à 9 h de retard (celui de 06:17, du 18 au 22 décembre : 12:42, 12:02, 12:12, 15:15 et 13:58 UTC, tous réussis). Le 18, un passage manuel lancé avec accord à 12:22 (run `50294292212`, publication `3f6c623`) a précédé le passage planifié. Ne pas relancer ni modifier le workflow sans accord. Détails : `docs/data-operations.md` §4 et §10.

**Lot 2.1 (et 2.3) : FUSIONNÉ dans `main` le 2026-12-18, avec l'accord de l'utilisateur (« Yes, merge it »).** Avance rapide `3f6c623..76b91b3`, poussée. Production vérifiée juste après : `/api/optimize` sert la nouvelle version (équipe 1, 6 GW, « optimal », écart prouvé 0,44 %, 5,8 s), et les pages `/`, `/planner`, `/captain`, `/scout`, `/teams`, `/backtest`, `/players/411` et `/teams/1` répondent 200. La branche distante `lot-2.1-optimizer-speed` existe encore : ne la supprimer qu'avec accord. Ce paragraphe est commité avec la branche du lot 1.

Historique du lot, sur sa branche :
- Commit `b06da57` (rebasé sur `3f6c623`). Aperçu Vercel construit (statut « success »), protégé par la connexion Vercel : https://fpl-analytics-web-git-lot-21-opt-d0e68a-agras-projects-412d01dc.vercel.app
- Code : `engine/fpl_edge/optimize/ilp.py` et sa copie identique `web/api/_ilp.py`, `web/api/optimize.py` (7 s pour le plan, 3 s pour le Wildcard), `my-team.tsx` et `types.ts` (affichage de `proven_gap`). Méthode et mesures : `docs/phase-2-plan.md`, lot 2.1.
- Tests : `engine/tests/test_optimizer_properties.py` (14 nouveaux). Dans `test_optimizer.py`, le test des hits vise désormais les meilleurs milieux titulaires : un remplaçant rendu inutile peut légitimement rester, si garder le transfert gratuit rapporte plus. 142/142 en local et dans un venv `requirements.lock` seul ; `tsc`, `eslint` et `next build` propres (sur une copie).
- Mesure, un cœur, 13 vraies équipes, 6 GW, appel complet de l'API : médiane 6,2 s, maximum 8,9 s (avant : solveur seul, médiane 11 s, maximum 38 s).
- **Aperçu vérifié le 2026-12-18** (connexion Vercel de l'utilisateur dans le navigateur intégré) : 13 plans sur 13 optimaux à 0,5 % près ; appel complet en 1,3 s de médiane, 7,7 s au maximum ; cas d'erreur 400 et 405 ; parcours « Mon équipe » sans erreur. Détails : `docs/phase-2-plan.md`, lot 2.1.
- Après la fusion, le prochain build du robot publiera `planner.json` avec le champ `proven_gap` en plus (une fois).

**Lot 1.1 (calibration) : FUSIONNÉ dans `main` le 2026-12-18, avec l'accord de l'utilisateur (« Fusionne-le »).** Avance rapide `76b91b3..5ed41ac`, poussée. Production vérifiée juste après : la page Backtest sert le nouveau texte (« Bias −0.45: we forecast fewer points… »), les pages `/`, `/captain`, `/scout`, `/planner`, `/teams`, `/backtest`, `/players/411` et `/teams/1` répondent 200, `/api/optimize` répond 405 à un GET et 400 à une équipe vide. La branche distante `lot-1-calibration` existe encore : ne la supprimer qu'avec accord. Ce paragraphe a été commité depuis.

Historique du lot 1.1 : fait le 2026-12-18 sur la branche `lot-1-calibration` (commits `ffa180d` et `5ed41ac`). Méthode, mesures et pistes écartées : `docs/phase-2-plan.md`, lot 1.1.
- Aperçu Vercel construit (statut « success ») et vérifié le 2026-12-18 dans le navigateur intégré : https://fpl-analytics-web-git-lot-1-calibration-agras-projects-412d01dc.vercel.app
  - `/`, `/captain`, `/scout`, `/planner`, `/teams`, `/players/411` et `/teams/1` répondent 200 ;
  - la page Backtest suit les chiffres publiés, encore ceux de l'ancien modèle (« Bias −0.45… », points au-dessus de la diagonale) ;
  - les données de l'aperçu sont celles du robot : le nouveau modèle n'y apparaît qu'après la fusion et le passage suivant du robot.
- Corrections :
  - modèle logistique de titularisation ;
  - `starts` absents en 2022-23 ;
  - côté domicile/extérieur Understat ;
  - facteurs buts et passes par poste ;
  - lignes à 0 minute pour les joueurs qui n'ont pas joué cette saison ;
  - points de reprise du backtest liés au code.
- Backtest complet sur une copie des données :
  - biais −0,317 → −0,063 ;
  - Spearman 0,498 → 0,549 ;
  - RMSE 2,668 → 2,593 ;
  - log-loss du modèle d'équipes 0,992 → 0,981 ;
  - MAE 1,679 → 1,696 : effet attendu d'une prévision sans biais sur des points asymétriques. C'est le critère non atteint, expliqué dans le plan.
- Tests : 152/152 en local et dans le venv `requirements.lock` seul. `tsc` et `eslint` propres sur une copie du web.
- Données réelles non modifiées. Le robot reconstruira `us_shots` (correctif Understat) à son prochain `fetch` après la fusion.
- **Backtest republié le 2026-12-18**, avec l'accord de l'utilisateur (« Lance-le ») : run `50397128513` avec `backtest=true`, toutes les étapes en succès, commit du robot `072fd57`.
  - 156 GW et 62 855 prévisions. MAE 1,697, Spearman 0,549, biais −0,063, log-loss du modèle d'équipes 0,982 (marché 0,970) : identique à la copie à 0,002 près.
  - Production vérifiée : la page Backtest affiche 156 GW et « Bias −0.11 » (sous-ensemble comparable au xP FPL), les points de fiabilité sont proches de la diagonale (0,5 point d'écart en moyenne), et les pages répondent 200.
  - Les projections publiées viennent du nouveau modèle : les 216 joueurs sans minute sont à 0,7 % de titularisation en moyenne (Pope 0,9 %).
  - Le robot a aussi recapturé le xP FPL de la GW16 (22:08 UTC, avant la deadline du 19 à 11:00 UTC).
  - Le passage planifié du 18 avait bien démarré, avec plus de 6 h de retard (run `50297611851`, 12:42 UTC).

**README (lot 6) : réécrit le 2026-12-18 à la demande de l'utilisateur, FUSIONNÉ dans `main` le même jour avec son accord (« Fusionne-le »)** : avance rapide `072fd57..4f0b287`, poussée, rendu GitHub vérifié (11 sections, 6 tableaux, schéma), site redéployé (200). La branche distante `lot-6-readme` existe encore : ne la supprimer qu'avec accord. Ce paragraphe sur la fusion a été commité depuis. Le texte est en français, plus court et orienté lecteur. Les détails d'exploitation sont déplacés tels quels dans `docs/deployment.md`, et les deux renvois vers l'ancienne section sont mis à jour. Chaque affirmation est vérifiée sur le code, tous les liens existent, et `next typegen`, `tsc` et `lint` sont propres. Les chiffres de performance sont ceux du backtest publié par le run `50397128513`.

**Lot 1.2 (cotes des bookmakers) : fait le 2026-12-18 sur la branche `lot-1.2-odds`, après la décision 7 de l'utilisateur (« Oui, utilise-les ») ; FUSIONNÉ dans `main` le 2026-12-19 à 00:01 UTC avec son accord (« Fusionne-le »), informé que les critères du plan n'étaient pas atteints.** Avance rapide `4f0b287..48657bc`, poussée. Production vérifiée juste après : l'accueil mentionne le mélange, la page Backtest montre les nouveaux libellés (encore sur le backtest publié), `/`, `/captain`, `/scout`, `/planner`, `/teams`, `/backtest`, `/players/411` et `/teams/1` répondent 200, `/api/optimize` 405 à un GET et 400 à une équipe vide. Les projections passent au nouveau modèle au prochain passage du robot (les cotes de la GW16 sont déjà dans son cache ; deadline le 2026-12-19 à 11:00 UTC). La branche distante `lot-1.2-odds` existe encore : ne la supprimer qu'avec accord. Ce paragraphe sur la fusion part avec la branche `lot-1.2-readme`. Les cotes d'avant-match (relevées avant la deadline) comptent pour 70 % des buts attendus des matchs qui en ont, le modèle d'équipes pour 30 %. Le poids est choisi saison par saison sur les saisons précédentes (2022-23 sans cotes).
- **Backtest publié le 2026-12-19**, avec l'accord de l'utilisateur (« Lance-le ») : run `50415259608` (`backtest=true`), toutes les étapes en succès, commit du robot `aceb729` à 00:17 UTC. 156 GW, MAE 1,698, Spearman 0,548, biais −0,059 ; équipes 0,976 contre 0,982 sans les cotes ; identique à la copie à 0,002 près. Projections de la GW16 avec les cotes des 10 matchs, publiées avant la deadline de 11:00. Production vérifiée : la page Backtest montre les cinq lignes et le poids par saison, les pages répondent 200.
- Le passage planifié du 19 est encore parti avec près de 6 h de retard (run `50484874980`, 12:02 UTC, après la deadline de la GW16) : il a publié la GW17 (`5fea29a`), qui n'a pas encore de cotes.
- Mesures sur une copie : probabilités de match meilleures (log-loss 0,982 → 0,976), projections des joueurs inchangées (MAE 1,696 → 1,696, Spearman 0,549 → 0,549, aucun effet sur les 124 GW avec cotes). Les critères du plan (log-loss ≤ 0,975 et gain joueurs) ne sont donc pas atteints ; le dire à l'utilisateur avant toute fusion.
- Limite : le passage quotidien de 06:17 UTC précède les relevés du vendredi et du mardi après-midi ; un second passage l'après-midi demanderait une modification du workflow, sur accord seulement.
- Tests 167/167 ; contrôles et détails : `docs/phase-2-plan.md`, lot 1.2. Copie de travail : `scratchpad/l12` (données, exports, backtest).
- Ce paragraphe part avec la branche du lot 1.2, comme les notes de fusion du lot 1.1 et du README ci-dessus.
- Commit `2dfba3c`, poussé. Aperçu Vercel construit et vérifié le 2026-12-18 dans le navigateur intégré : https://fpl-analytics-web-git-lot-12-odds-agras-projects-412d01dc.vercel.app
  - la page Backtest, encore sur le backtest publié, garde ses trois lignes avec les nouveaux libellés, sans débordement ;
  - l'accueil mentionne le mélange avec les cotes ;
  - `/captain`, `/scout`, `/planner`, `/teams`, `/backtest`, `/players/411` et `/teams/1` répondent 200, `/api/optimize` 405 à un GET ; console sans erreur.
  - Le rendu complet de la section (cinq lignes, poids par saison) a été vérifié sur une copie locale du site, avec le backtest de la copie.

**Mise à jour du README (chiffres du lot 1.2) : FUSIONNÉE le 2026-12-19 avec l'accord de l'utilisateur (« Fusionne-le »).** Avance rapide `5fea29a..0331ed4`, poussée ; README affiché par GitHub et site vérifiés. La branche distante `lot-1.2-readme` existe encore : ne la supprimer qu'avec accord.

**Lot 1.3 (minutes) : fait le 2026-12-19 sur la branche `lot-1.3-minutes`, après l'accord de l'utilisateur (« Oui, lance le 1.3 ») ; FUSIONNÉ dans `main` le 2026-12-19 vers 13:15 UTC avec son accord (« Fusionne-le »).** Avance rapide `0331ed4..615bf4a`, poussée ; déploiement Vercel réussi, pages 200, `/api/optimize` 405 à un GET. Les projections passent au nouveau modèle au prochain passage du robot. La branche distante `lot-1.3-minutes` existe encore : ne la supprimer qu'avec accord. Ce paragraphe sur la fusion part avec la branche `lot-1.5-guard`.
- Mesure sur une copie (62 457 cas, 5 saisons) : le modèle des minutes est déjà calibré au backtest (titularisation 52,5 % prévue pour 52,4 %, chaque composante à moins d'un point).
- Raté principal, invisible au backtest : un joueur qui revient de blessure gardait quelques pour cent de chances d'être titulaire (João Pedro 1,7 %, Zubimendi 0,6 % en production), parce que la série de matchs manqués se lisait comme une mise à l'écart.
- Correction, en production seulement (`players.explained_absences`, `RETURN_FACTOR`) : quand le statut FPL explique la série, ses matchs sortent de l'historique et un facteur de reprise s'applique (0,90 / 0,74 / 0,58 / 0,51 selon la longueur). Vérifié hors échantillon sur 664 retours : 57 % titulaires, 26 % prévus avant, 60 % maintenant (log-loss 1,02 → 0,63).
- Recrues de mi-saison : leurs lignes à zéro minute commencent à `team_join_date`.
- Backtest inchangé (états identiques à 39 deadlines) ; sur une copie, seuls les 33 joueurs de retour changent, le classement des capitaines ne bouge pas.
- Limites et piste (statuts FPL archivés par FPL-Core-Insights, téléchargement sur accord) : `docs/phase-2-plan.md`, lot 1.3. Tests 173 (6 nouveaux, `tests/test_returns.py`). Copie de travail : `scratchpad/l13`.

**Lot 2.2 (réglages de l'optimiseur) : fait le 2026-12-19 sur la branche `lot-2.2-constraints`, après l'accord de l'utilisateur (« Lance le 2.2 ») ; FUSIONNÉ dans `main` le 2026-12-19 avec son accord (« Fusionne-le »).** Avance rapide `2057e40..8ab3bb8`, poussée. Production vérifiée : pages 200, GET `/api/optimize` 405, `risk: "upside"` refusé (400), plan équipe 1 sur 3 GW avec `min_bank` 1,0 et 0 hit : « optimal », banque finale 1,3 M£, 0 hit. **À vérifier au prochain passage du robot** : `players.json` doit contenir `sd`, et la case « Prefer steady scorers » apparaître dans « Mon équipe ». La branche distante `lot-2.2-constraints` existe encore : ne la supprimer qu'avec accord. Ce paragraphe sur la fusion est commité avec la branche `lot-3-chips`. Détails et mesures : `docs/phase-2-plan.md`, lot 2.2.
- Moteur (`engine/fpl_edge/optimize/ilp.py`, copié tel quel dans `web/api/_ilp.py`) : `min_bank`, `max_total_hits`, `risk` ; un joueur exclu déjà possédé est vendu dès la première semaine qui permet un transfert ; un joueur gardé n'est jamais vendu (une équipe Free Hit peut le laisser de côté pour sa semaine) ; statuts « invalid » (réglages contradictoires) et « infeasible » (aucune équipe possible, arrêt dès la relaxation LP). `chip_report(settings=...)` applique les réglages au plan Wildcard et à la Free Hit.
- Export (`stages.py`) : `players.json` gagne `sd` (écart-type de chaque semaine, 2 décimales, +22 Ko). Il n'apparaît qu'au premier passage du robot après la fusion ; d'ici là, l'option « Prefer steady scorers » est masquée et l'API répond 400 si on la demande.
- API (`web/api/optimize.py`) : `min_bank`, `max_total_hits`, `risk` (« balanced » ou « steady » = −0,5 × sd), `locked`, `banned` ; 400 explicatif pour les réglages contradictoires ou impossibles ; `settings` et les noms des joueurs gardés ou exclus dans la réponse.
- Page (`my-team.tsx`, `plan-view.tsx`) : hits sur tout le plan (aucun, 1, 2, 4 ; 2 par défaut), argent à garder en fin de plan, option joueurs réguliers, joueurs à garder ou vendre (toucher le joueur), croix « ne jamais acheter » à côté de chaque achat.
- Étude de l'écart-type : walk-forward sur une copie (`scratchpad/l22/study_sd.py`, `analyse_sd.py`) ; mesures du risque : `measure_risk.py`, `measure_fh.py` sur un build de copie (`l22/data`, `l22/out`). Option « potentiel » écartée (ne change presque rien).
- Contrôles : 203 tests ; les 22 tests du moteur et de l'API de l'optimiseur aussi verts dans le venv `requirements.lock` ; tsc et eslint propres. Parcours vérifié sur une copie locale du site (`l22/webcopy`, données de la copie) avec l'équipe publique 1 : garder, vendre, exclure (nom affiché), banque 2 M£ respectée (2,3 M£ en GW20), 0 hit, option régulière, réglage impossible expliqué en 0,2 s, affichage mobile.
- Commits : `88d8dfe` (le lot), puis ce complément de REPRISE.

**Lot 3 (chips sur la saison) : fait le 2026-12-19 sur la branche `lot-3-chips` (créée depuis `8ab3bb8`), après l'accord de l'utilisateur (« Lance le lot 3 ») ; FUSIONNÉ dans `main` le 2026-12-19 avec son accord (« Fusionne-le »).** Avance rapide `8ab3bb8..743878b`, poussée ; déploiement Vercel réussi. Production vérifiée : pages 200, GET `/api/optimize` 405, `/api/entry/11` renvoie `chips_left`, plan des chips de l'équipe 11 : Wildcard GW17, +6,5, 10,9 s. **À vérifier au prochain passage du robot** : `meta.json` doit contenir `calendar`, et la frise « Rest of the season » apparaître dans `/planner`. La branche distante `lot-3-chips` existe encore : ne la supprimer qu'avec accord. Ce paragraphe sur la fusion est commité avec la branche `lot-4-dashboard`.
- Code : `ilp.py` et sa copie identique `web/api/_ilp.py` (chips sur plusieurs semaines, `chip_plan`), `stages.py` (`season_calendar`, `meta.json` gagne `calendar`, +2 Ko), `web/api/optimize.py` (`chips_left`, 25 s pour le plan des chips), route `/api/entry/[id]` (`chips_left`), `chip-plan.tsx` (nouveau), `my-team.tsx` (case « Plan my chips », décochée par défaut), `planner/page.tsx` (frise « Rest of the season »), `types.ts`.
- Tests : 220/220 (17 nouveaux : `tests/test_chips.py` et 1 dans `test_api_settings.py`) ; `tsc` et `eslint` propres ; build, export et check sur la copie `l3` : OK.
- Vérifié sur une copie du site (données `l3`, doubles et blanks de test ajoutés à la copie seulement) : équipe 11 (Wildcard GW15, +6,8, 11 s), équipe 1 (Bench Boost sur la double de test en GW20, 22 s), frise, mobile 375 px (un débordement corrigé), console sans erreur.
- Commits `8d8ef66` (code) et `fc26c7c` (docs), poussés. Aperçu Vercel construit et vérifié le 2026-12-19 (connexion Vercel de l'utilisateur dans le navigateur intégré) : https://fpl-analytics-web-git-lot-3-chips-agras-projects-412d01dc.vercel.app — équipe 11 : Wildcard GW17, +6,5, 7,8 s ; avec les 8 chips (liste fictive) : +27,1 en 8,3 s ; erreurs 405 et 400 ; pages 200 ; console propre.
- Le robot publiera `calendar` dans `meta.json` au premier passage après la fusion ; avant, la frise est masquée et le plan des chips voit des semaines sans double ni blank.
- Détails et mesures : `docs/phase-2-plan.md`, lot 3.

**Lot 17 (guide en 3D) : fait le 2026-12-23 sur la branche `lot-17-guide-3d`, à la demande de l'utilisateur (« je veux que le guide soit profesionnel et en 3D avec les pops ups et les animations »). FUSIONNÉ dans main le 2026-12-23 avec son accord (« Fusionne-le ») : avance rapide `f8d77cf..0869262`. Production vérifiée : 13 pages à 390 et 1440 px, sans erreur ni débordement, et les cinq étapes du guide en 3D. La branche distante est gardée (la supprimer seulement avec accord).**
- Page `/guide` : la semaine en cinq étapes dans un stade en 3D (WebGL2, sans bibliothèque), quinze mots expliqués dans des fenêtres animées, le tout avec les données de la semaine. Détails : `docs/phase-3-plan.md`, lot 17, et `docs/step0-report.md` §3.
- Tests de l'interface : 150 passés, 34 sautés (réservés à l'autre taille d'écran), 0 échec. `tsc`, `eslint` et `next build` propres. Un essai a échoué une fois sur `/fixtures` parce que le serveur de FPL a répondu 502 ; refait, il passe.
- Pour les tests, le film de Playwright est coupé sur cette page (`screenshots: false` dans `guide.spec.ts`) : une scène qui bouge sans arrêt le rendait très lourd, et chaque test durait une minute.
- Reste à faire par l'utilisateur : l'essayer sur son vrai téléphone.

**Lot 16 (date des prévisions) : fait le 2026-12-22 sur la branche `lot-16-date-previsions`, à la demande de l'utilisateur (« La date des prévisions »). FUSIONNÉ dans main le 2026-12-22 avec son accord (« Fusionne-le ») : avance rapide `1b5baf2..55cc03c`, production vérifiée (12 pages à 390 et 1440 px : la ligne et la bonne heure sur les neuf pages à projections, rien sur Live, Leagues et Backtest). Branche distante conservée.** Contenu, règle de l'avertissement et limite : `docs/phase-3-plan.md`, lot 16. Autres idées données le même jour, non demandées : page des blessures, bouton Partager, liste de joueurs à suivre. Passage du soir du 22 : parti à 21:57 UTC (4 h 40 de retard), publié `1b5baf2`.

**Lot 15 (carte de partage) : fait le 2026-12-22 sur la branche `lot-15-carte-partage`, à la demande de l'utilisateur (« La carte de partage »). FUSIONNÉ dans main le 2026-12-22 avec son accord (« Fusionne-le ») : avance rapide `1f3aa63..f1808ec`, production vérifiée (12 pages en 200, chacune avec la carte ; image de 73 Ko lue sans connexion). Reste à voir dans WhatsApp même. Branche distante conservée.** Contenu, choix et limites : `docs/phase-3-plan.md`, lot 15. Autres suggestions faites le même jour, non demandées : bilan de journée, dates limites dans le calendrier, changements de prix, ligues H2H.

**Lot 14 (première page animée) : fait le 2026-12-22 sur la branche `lot-14-accueil`, à la demande de l'utilisateur (animations, logos Premier League et Fantasy, présentation de toutes les fonctionnalités). FUSIONNÉ dans main le 2026-12-22 avec son accord (« Fusionne-le ») : avance rapide `fb299ad..a0df026`, production vérifiée (12 pages en 200, accueil lu jusqu'en bas à 1440 et 390 px sans erreur, sans image cassée ni débordement). Branche distante conservée.** Contenu et limites : `docs/phase-3-plan.md`, lot 14 ; règles : `docs/step0-report.md`, section 3. Briques : `components/home/opening.tsx` et `scenes.tsx`, animations à la fin de `globals.css`, `CountUp` avec `whenSeen`. En local, le serveur de développement peut servir un `globals.css` périmé après une modification faite par script : modifier de nouveau le fichier suffit.

**Passage de nuit du robot (01:17 UTC) : fusionné dans main le 2026-12-22 (`b0bc88e`), à la demande de l'utilisateur (« Oui, ajoute-le », puis « Fusionne-le »).** Reste à vérifier : l'heure de départ des premiers passages, surtout celui du samedi 26 décembre (deadline de la GW17 à 11:00 UTC). S'il part après 10:45, avancer le cron, avec la condition de « Is a backtest due » et `tests/test_workflow.py`. But : des projections du matin même avant une deadline de 11:00 UTC, le passage de 06:17 partant trop tard. Sans backtest, comme celui du soir. Contrôles : `workflow_check.py` valide, 241 tests du moteur (1 nouveau). Raisons, mesures et limites : `docs/data-operations.md`, section 4.
- Après la fusion : regarder l'heure de départ des premiers passages de nuit, puis surtout celui du samedi 26 décembre (deadline de la GW17 à 11:00 UTC). S'il part après 10:45, avancer l'heure du cron, la condition de « Is a backtest due » et le test avec.

**Lot 13 (design « Grand écran ») : fait le 2026-12-22 sur la branche `lot-13-grand-ecran`, à la demande de l'utilisateur, qui trouvait le lot 12 trop discret (« changer totalement le font premium et tous ») ; direction choisie par lui parmi trois maquettes (« 1. Grand écran »). FUSIONNÉ dans main le 2026-12-22 avec son accord (« Fusionne-le ») : avance rapide `36b9250..47f9670`, production vérifiée (pages 200, accueil sans image cassée ni erreur). Branche distante conservée.** Interface seulement (`web/src`) ; moteur, données, API, workflows, calculs et tests non touchés, aucune dépendance ajoutée. « Floodlit » n'est plus la direction du site, même si des sections plus anciennes de ce fichier la citent.
- Règles : `docs/step0-report.md`, section 3. Vérifications et limites : `docs/phase-3-plan.md`, lot 13.
- Briques : `components/stage.tsx` (`Stage`, `LitPanel`, `StageName`), `cut-out.tsx`, `poster.tsx`, `best-picks.tsx`, `miss.tsx`, `shell/top-bar.tsx` (remplace `score-bug.tsx`) ; couleur d'un club : `litColor` dans `lib/color.ts` (remplace `kitColor`).
- Contrôles : typegen, lint, tsc, build propres ; tests de l'interface 103 passés, 33 sautés, 0 échec, avant et après le passage du robot `36b9250`.

**Lot 12 (refonte visuelle avec le skill « unslop ») : fait le 2026-12-22 sur la branche `lot-12-unslop`, à la demande de l'utilisateur ; audit et plan par page approuvés (« Oui, lance le plan »). FUSIONNÉ dans main le 2026-12-22 avec son accord (« Fusionne-le ») : avance rapide `f73469c..d7c70f0`, production vérifiée. Branche distante conservée.** Interface seulement (`web/src`), identité « Floodlit » gardée ; moteur, données, API, workflows et calculs de `web/src/lib/` non touchés, aucune dépendance ajoutée.
- Neuf passes, un commit chacune : espacement (grille de 4 px, filtres à 44 px, classes `.seg` et `.data`), couleur (jaune réservé au chiffre clé, à l'action principale, à la page active et au capitaine ; choix sélectionnés en neutre), icônes (lucide, 16 px, trait 1,5), textes, typographie (dix tailles dans `globals.css`, 12 px minimum, SVG compris), mise en page, détails, graphiques dessinés à leur taille réelle (`charts/use-size.ts`), animations (une seule courbe, `--swift`). Un dernier commit corrige ce que la comparaison avant/après a montré.
- Règles pour la suite : `docs/step0-report.md`, section 3. Mesures et limites : `docs/phase-3-plan.md`, lot 12.
- Piège : `cn()` vient du paquet npm `cn`, qui prend une taille au nom inconnu (`text-micro`) pour une couleur et la supprime. Garder les noms de Tailwind (`text-xs` à `text-6xl`).
- Le skill est dans `.claude/skills/unslop` (commit `7b01aa9`), non suivi par Git : ne pas le commiter.
- Vérifications sur le code final : `npm run lint`, `npx next typegen`, `npx tsc --noEmit` et `npm run build` sans erreur ; `npm run test:ui` (Chrome local) : 103 tests passés, 33 ignorés (réservés à l'autre taille d'écran ou à des données d'un autre état), 0 échec. Aucun test modifié.

**Phase 3, lot 9 (mini-ligues) : fait le 2026-12-21 sur la branche `lot-9-leagues`, à la demande de l'utilisateur (« Lance le lot 9 ») ; FUSIONNÉ dans `main` le 2026-12-21 à 20:57 UTC avec son accord (« Fusionne-le »).** Avance rapide `986ed72..5ff2055` ; UI tests et Fedora verts. Page `/leagues`, routes `/api/leagues/[entry]` et `/api/league/[id]` : classement en direct, face-à-face avec un rival, impact de chaque match par rapport à la moyenne de la ligue. Règles dans `web/src/lib/league.ts`. Vérifié sur trois vraies ligues (92 équipes) pendant un match : aucun écart avec un recomptage séparé. Corrigé au passage : bonus compté deux fois un court instant, mise à jour automatique arrêtée par un refus de FPL, fonctions du serveur trop lourdes. Docs : méthodologie §15, déploiement, README, plan.

**Phase 3, lot 10 (graphes de vulnérabilité) : fait le 2026-12-21 sur la branche `lot-10-vulnerability`, à la demande de l'utilisateur (« Lance le lot 10 ») ; FUSIONNÉ dans `main` le 2026-12-21 à 21:25 UTC avec son accord (« Fusionne-le »).** Avance rapide `5ff2055..8d4ba7a` ; UI tests et Fedora verts ; production vérifiée. À vérifier au prochain passage du robot : `index` dans `matchups.json` et le graphe sur `/scout`. Moteur : `vulnerability.pairing_index` et `stages.vulnerability_rows`, champ `index` de `matchups.json`. Site : section de `/scout`, `web/src/components/scout/vulnerability-chart.tsx`, règles dans `web/src/lib/vulnerability.ts`. Le graphe n'apparaît qu'après le premier passage du robot qui suit la fusion ; la CI saute ses tests de page jusque-là (pour les lancer : `FPL_EDGE_DATA_DIR` vers une copie exportée, au build et aux tests). Mesures : méthodologie §7. Corrigé au passage : le filtre de prix de Scout cachait les joueurs à plus de 15,5 M£ (Haaland).

**Phase 3, lot 11 (simplification, dernier lot du plan) : fait le 2026-12-21 sur la branche `lot-11-simple`, à la demande de l'utilisateur (« Lance le lot 11 ») ; FUSIONNÉ dans `main` le 2026-12-21 à 22:06 UTC avec son accord (« Fusionne-le »).** Avance rapide `8d4ba7a..58f5c7c` ; UI tests et Fedora verts ; production vérifiée (pages 200, `/api/gameweek` identique à FPL sur les 10 matchs de la GW16, console propre). Le plan de la phase 3 est terminé. Barre du bas Live / My team / Leagues / Fixtures / More (`web/src/components/shell/nav.tsx`, raccourcis `section-tabs.tsx`), ID FPL partagé (`web/src/components/entry.tsx`, `follow-team.tsx`), page `/fixtures` et route `/api/gameweek` (`web/src/lib/gameweek.ts`). Tests : `navigation`, `entry`, `fixtures-page`, `gameweek-logic` ; équipe fictive dans `web/tests/team.ts`. 136 tests de l'interface, 99 passés, 37 ignorés (graphe pas encore publié, ou réservés à l'autre taille d'écran). Docs : README, méthodologie §14, déploiement, plan.

**Phase 3, lot 8 (points en direct) : fait le 2026-12-21 sur la branche `lot-8-live`, à la demande de l'utilisateur (« Lance le lot 8 ») ; FUSIONNÉ dans `main` le 2026-12-21 à 20:26 UTC avec son accord (« Fusionne-le »).** Avance rapide `b540801..986ed72`, après rebase sur le passage du robot de 15:15 UTC ; UI tests et Fedora verts ; production vérifiée (pages 200, `/api/live` pendant Chelsea–Aston Villa). Page `/live` et route `/api/live/[id]` : points de la journée lus sur FPL, bonus provisoire tiré des BPS, remplacements automatiques dès qu'ils sont certains, capitaine passé au vice-capitaine, joueurs passés / en jeu / à jouer, rangs officiels, matchs ; mise à jour chaque minute pendant les matchs. Règles dans `web/src/lib/live.ts` (14 tests), page testée avec une équipe fictive, 44 tests de l'interface verts. Vérifié sur la GW16 réelle : bonus identique à FPL sur 9 matchs, total d'une équipe identique au résumé FPL. Onglet Live ajouté, lien depuis My team. Docs : méthodologie §14, déploiement, README, plan.

**Phase 3, lot 7 (prédicteur de matchs) : fait le 2026-12-21 sur la branche `lot-7-predictor`, à la demande de l'utilisateur (« corrige l'AI predictor pour les matchs ») ; FUSIONNÉ dans `main` le 2026-12-21 vers 13:45 UTC avec son accord (« Fusionne-le »).** `main` n'avait pas bougé (le robot n'avait pas encore tourné ce jour-là) : avance rapide `47bf42a..9b22fdd`, poussée. Déploiement Vercel réussi, 7 pages en 200, 404 pour une adresse inconnue, nouveau sous-titre des pronostics en ligne. Les scores restent 1–1 jusqu'à ce que le robot publie `pick` et `top` : à vérifier au passage suivant. Branche `lot-7-predictor` gardée. Cette note de fusion n'est pas encore commitée : elle partira avec la prochaine branche. Plan de la phase 3 dans `docs/phase-3-plan.md` (lots 7 à 11 : prédicteur, points en direct, mini-ligues, graphes de vulnérabilité, simplification), avec les décisions de l'utilisateur : prédicteur d'abord, rang officiel seulement (pas d'estimation en direct), site en anglais. Le prédicteur affichait 1–1 pour 54 matchs sur 60 : c'était le score exact le plus probable de la matrice de Dixon-Coles (ρ = −0,115). Il affiche maintenant le score le plus probable du résultat le plus probable (`dixon_coles.score_pick`) et la liste des trois scores exacts les plus probables. Mesuré sur 1 560 matchs passés : bon résultat 53,2 % contre 39,6 %, score exact 9,0 % contre 11,6 %. Les probabilités ne changent pas. `fixtures.json` gagne `p_score`, `pick` et `top` ; le site garde l'ancien affichage tant que le robot n'a pas publié ces champs. Nouveau `FPL_EDGE_DATA_DIR` pour lire une copie des snapshots en local. Docs : méthodologie §3, data-operations §3, README, plan.

**Second passage quotidien du robot : préparé le 2026-12-21 sur la branche `lot-robot-evening-run`, à la demande de l'utilisateur (« Ajoute le second passage ») ; FUSIONNÉ dans `main` le 2026-12-21 vers 13:00 UTC avec son accord (« Fusionne-le »).** `main` n'avait pas bougé et le robot n'avait pas encore tourné ce jour-là : avance rapide `9210aca..47bf42a`, poussée. Workflow « Refresh data » toujours `active`, aucun run en erreur de fichier ; tests de l'interface et vérification Fedora verts sur la branche ; déploiement Vercel réussi, site 200. La branche distante `lot-robot-evening-run` est gardée. Cette note de fusion n'est pas encore commitée : elle partira avec la prochaine branche. Nouveau cron `17 17 * * *` dans `refresh.yml`. L'étape « Is a backtest due » ne tourne pas au passage du soir (`if: github.event.schedule != '17 17 * * *'`) : ni backtest ni garde-fou le soir, pour qu'un backtest refusé ne soit pas relancé deux fois par jour. `tools/workflow_check.py` vérifie qu'une comparaison avec `github.event.schedule` nomme un cron déclaré ; `tests/test_workflow.py` couvre les deux crons et cette règle. Raison : les passages de 06:17 partent vers midi UTC, donc après une deadline du samedi à 11:00 ; celui du soir reprend les cotes du vendredi après-midi et les nouvelles des équipes. Coût : environ 8 min d'Actions par passage (environ 240 min par mois). Après la fusion, vérifier le premier passage du soir : déclenché par `schedule`, étapes « Is a backtest due », « Backtest » et « Backtest guard » sautées, publication normale. Docs mises à jour : `docs/data-operations.md` §4, §5 et §7, README, `docs/deployment.md`, `docs/methodology.md` (limite des cotes), plan.

**Lot 6 (documentation) : fait le 2026-12-20 sur la branche `lot-6-docs`, après l'accord de l'utilisateur (« Lance le lot 6 ») ; FUSIONNÉ dans `main` le 2026-12-20 vers 16:07 UTC avec son accord (« Fusionne-le »).** Le robot n'avait rien publié depuis `8a6d1aa` : avance rapide `8a6d1aa..9210aca`, poussée, sans rejouer le commit ; les vérifications vertes de la branche (tests de l'interface, README sur Fedora, aperçu Vercel) portent donc exactement sur ce qui est fusionné. Déploiement de production Vercel réussi (16:08 UTC) ; pages 200, 404, 400 et 405 attendus. La branche distante `lot-6-docs` est gardée. Cette note de fusion n'est pas encore commitée : elle partira avec la prochaine branche. Nouveau `docs/methodology.md` (modèles et paramètres, walk-forward, fuite du xP FPL, résultats publiés, limites), section 7 de `docs/data-operations.md` réécrite en règles de collaboration avec le robot, heure réelle des passages planifiés (vers midi UTC) notée. README validé sur Fedora par un nouveau workflow `readme-fedora.yml` (conteneur `fedora:latest`, Fedora 45, Python 3.15, Node 22) : le premier passage a montré qu'il manquait à Chromium des bibliothèques système, la commande `dnf` est ajoutée au README, le second passage est vert (moteur 219 + 1 ignoré, build, 22 tests de l'interface). Le site n'est pas modifié. Ce commit emporte aussi la note de fusion du lot 5. Détails : `docs/phase-2-plan.md`, lot 6.

**Lot 5 (finition de l'interface) : fait le 2026-12-19 sur la branche `lot-5-polish` (créée depuis `b1fe421`), après l'accord de l'utilisateur (« Lance le lot 5 ») et ses décisions : Playwright installé avec un workflow de tests, pas de mode hors ligne, fichiers create-next-app supprimés. FUSIONNÉ dans `main` le 2026-12-20 avec son accord (« Fusionne-le »).** Le robot avait publié `be3b152` entre-temps : le commit du lot a été rejoué dessus (`8a6d1aa`, code identique à `919dea0`), rebuild et 22 tests verts sur les données du jour en local puis sur GitHub (run `50642965087`), puis avance rapide `be3b152..8a6d1aa`, poussée ; déploiement Vercel réussi. Production vérifiée : toutes les pages 200, 404 et 400 et 405 attendus, première page sans entrée et Planner ouvert depuis le menu avec entrée, lien « GW17, home », équipe 11 chargée (944 points, GW16 en cours à 72, histogramme du capitaine, deux graphiques, pas de débordement), console sans autre erreur que les vérifications volontaires. La branche distante `lot-5-polish` existe encore : ne la supprimer qu'avec accord. Ce paragraphe sur la fusion est commité avec la branche `lot-6-docs`.
- 5.1 animations d'entrée (`web/src/app/template.tsx`, `web/src/components/count-up.tsx`, `useEntrance` dans `motion-provider.tsx`, `.page-enter` dans `globals.css`) : la première page d'une visite s'affiche d'un coup, les suivantes montent bloc par bloc et leurs chiffres défilent ; rien ne bouge avec « réduire les animations ».
- 5.3 axe : 0 problème sur chaque section après corrections (noms du lien GW et du logo, bandes et tableaux défilants atteignables au clavier, contrôles de Scout à 44 px avec contour au focus, liens du backtest à 44 px). LCP mobile mesuré avec les réglages nominaux de Lighthouse (Lighthouse lui-même n'est pas installé) : 1,3 à 2,4 s, pareil que le site en ligne.
- 5.4 `web/tests/` (22 tests Playwright, axe-core) et `.github/workflows/ui.yml` (pull requests et branches `lot-*`, lecture seule). `npm run test:ui` ; en local, `PW_CHANNEL=chrome` utilise le Chrome installé (aucun navigateur téléchargé ici).
- 5.5 `web/README.md` et les 5 SVG de `web/public/` supprimés.
- 5.2 (hors ligne) non fait, sur décision de l'utilisateur.
- Détails et mesures : `docs/phase-2-plan.md`, lot 5. Scripts de mesure : `scratchpad/l5` (`lcp150.mjs`, `cv2.mjs`, `motion-check.mjs`).

**Lot 4 (dashboard « My team ») : fait le 2026-12-19 sur la branche `lot-4-dashboard` (créée depuis `743878b`), après l'accord de l'utilisateur (« Lance le lot 4 ») et sa décision 6 (« Sixth tab ») ; FUSIONNÉ dans `main` le 2026-12-19 avec son accord (« Fusionne-le »).** Avance rapide `743878b..b1fe421`, poussée ; déploiement Vercel réussi. Production vérifiée : toutes les pages 200 (dont `/team`), GET `/api/optimize` 405, `/api/entry/abc` 400 ; `/api/entry/11` renvoie les projections des 15 joueurs et les points en direct de la GW16 (59, total 931) ; page chargée avec l'équipe 11 (histogramme du capitaine, 15 lignes, deux graphiques, sixième onglet), console sans erreur. La branche distante `lot-4-dashboard` existe encore : ne la supprimer qu'avec accord. Ce paragraphe sur la fusion est commité avec la branche `lot-5-polish`.
- Code : page `web/src/app/team/page.tsx` ; composants `web/src/components/team/` (`dashboard.tsx`, `next-gameweek.tsx`, `squad-table.tsx`, `compare.tsx`, `season.tsx`, `squad.ts` pour le meilleur XI, les échanges et les signaux) ; route `/api/entry/[id]` (historique, dernier XI, distributions des 15 joueurs) ; `next.config.ts` (fiches joueurs incluses dans la fonction de la route) ; `my-team.tsx` (option `preset` : équipe déjà chargée, plan au clic) ; `series.tsx` (axe inversé, échelle log, format, graduations) ; `nav.tsx` (sixième onglet) ; `types.ts`.
- Le Planner n'a pas changé. Le moteur n'est pas touché (pas de nouveau test Python ; le calcul du meilleur XI est vérifié contre une recherche exhaustive sur 300 équipes, script `scratchpad/l4/test-squad.ts`).
- Vérifié sur une copie du site (`scratchpad/l4/webcopy` ; le dossier `l22` de la session précédente a été effacé du scratchpad) avec l'équipe 11. Détails, mesures et corrections : `docs/phase-2-plan.md`, lot 4.
- `tsc`, `eslint` et build de la copie : OK.
- Commits `dcd0d9a` (le lot) et la correction des points en direct, poussés. Aperçu Vercel vérifié le 2026-12-19 : https://fpl-analytics-web-git-lot-4-dashboard-agras-projects-412d01dc.vercel.app/team — équipe 11 chargée en 1,6 s, plan en 6,0 s, pages 200, erreurs 400 et 405, console propre.

**Lot 1.5 (garde-fou du backtest) : fait le 2026-12-19 sur la branche `lot-1.5-guard`, après l'accord de l'utilisateur (« Lance le lot 1.5 ») ; FUSIONNÉ dans `main` le 2026-12-19 vers 13:45 UTC avec son accord (« Fusionne-le »), informé que la fusion modifie le workflow.** Avance rapide `615bf4a..2057e40`, poussée ; déploiement Vercel réussi, pages 200 ; GitHub lit le nouveau workflow (« Refresh data » actif). La branche distante `lot-1.5-guard` existe encore : ne la supprimer qu'avec accord. Ce paragraphe sur la fusion est commité avec la branche `lot-2.2-constraints` (commit `88d8dfe`).
- `python -m fpl_edge backtest-due` : le passage quotidien relance le backtest quand le publié a 28 jours ou plus (premier passage automatique vers le 16 janvier 2027).
- `snapshots.backtest_guard` : erreur moyenne du modèle, journée par journée, sur les journées que les deux backtests couvrent. Au-delà de +0,02 point, `export` garde le backtest publié et la dernière étape (`python -m fpl_edge guard`) met le passage en échec, après la publication des projections du jour. Entrée `accept_backtest` pour accepter un changement après examen.
- Contrôle sur les vrais backtests : même code 0,0000 ; lot 1.1 → 1.2 +0,0003 ; phase 1 → lot 1.1 +0,016 (recalibrage volontaire, +0,051 de classement), sous le seuil mais de peu.
- Tests 181 (8 nouveaux, `tests/test_guard.py`) ; `workflow_check.py` valide ; `simulate_cache.py` avec deux scénarios de plus (modèle dégradé refusé, puis accepté). Détails : `docs/phase-2-plan.md`, lot 1.5. Copie de travail : `scratchpad/l15`.

**Prochaines étapes** :
1. ~~Lot 2.1~~ : aperçu vérifié, fusion faite, production vérifiée.
2. ~~Lot 1.1~~ : fusionné, backtest republié, production vérifiée.
3. ~~Lot 1.2 (cotes)~~ : fusionné le 2026-12-19, backtest publié, README fusionné, production vérifiée. Reste une décision de l'utilisateur : un second passage quotidien l'après-midi (modification du workflow).
4. ~~Lot 1.3 (minutes)~~ : fusionné le 2026-12-19. Au prochain passage du robot, vérifier dans le journal du robot la ligne « players back from an absence » et, dans `players.json`, les chances de titularisation des joueurs de retour.
5. ~~Lot 1.5 (garde-fou)~~ : fusionné le 2026-12-19. Au prochain passage, vérifier l'étape « Is a backtest due » (attendu : non, backtest publié le 19). Premier backtest automatique vers le 16 janvier 2027.
6. ~~Lot 3 (chips)~~ : fusionné le 2026-12-19. Au prochain passage du robot, vérifier `calendar` dans `meta.json` et la frise du Planner.
7. ~~Lot 4 (My team)~~ : fusionné le 2026-12-19, production vérifiée.
8. ~~Lot 5 (finition)~~ : fusionné le 2026-12-20, production vérifiée.
   Vérifié au passage du robot du 2026-12-20 (run `50623513566`, parti à 12:12 UTC au lieu de 06:17, réussi, publication `be3b152`) : `calendar` publié et la frise « Rest of the season » s'affiche (lot 3) ; `sd` publié et l'option « Prefer steady scorers » s'affiche (lot 2.2) ; ligne « 36 players back from an absence » dans le journal (lot 1.3) ; « backtest due: no (published backtest 1.5 days old) » (lot 1.5).
9. ~~Lot 6 (documentation)~~ : fusionné le 2026-12-20. Avec lui, le plan de la phase 2 est terminé, hors lot 1.4 (matchups, facultatif) et les décisions qui attendent l'utilisateur.
10. ~~Second passage quotidien (17:17 UTC)~~ : fusionné le 2026-12-21. Premier passage du soir vérifié (run `50926400446`, déclenché par `schedule`, parti à 23:34 UTC, réussi, publication `f73469c`) : étapes « Is a backtest due », « Backtest » et « Backtest guard » sautées, GW17 publiée, graphe de vulnérabilité en ligne sur `/scout` (lot 10). Passage du matin vérifié ensuite (run `51075752976`, 2026-12-22, réussi, publication `36b9250`) : « Is a backtest due » a bien tourné.
11. ~~Lot 12 (refonte visuelle)~~ : fusionné le 2026-12-22 (`d7c70f0`).
12. ~~Lot 13 (design « Grand écran »)~~ : fusionné le 2026-12-22 (`47f9670`).
13. ~~Passage de nuit du robot (01:17 UTC)~~ : fusionné le 2026-12-22 (`b0bc88e`). Vérifier son heure de départ le samedi 26 décembre.
14. ~~Lot 14 (première page animée)~~ : fusionné le 2026-12-22 (`a0df026`).
15. ~~Lot 15 (carte de partage)~~ : fusionné le 2026-12-22 (`f1808ec`).
16. ~~Lot 16 (date des prévisions)~~ : fusionné le 2026-12-22 (`55cc03c`).
17. ~~Lot 17 (guide en 3D)~~ : fusionné le 2026-12-23 (`0869262`).

**Lot 20 (assistant « Ask Edge ») : FUSIONNÉ dans main le 2026-12-27 avec accord (« Fusionne-le »), avance rapide `aa81b6c..db26a50`. Production vérifiée : 14 pages, et quatre questions posées avec une vraie équipe, sans erreur. La branche distante est gardée.** Page `/ask` : un petit modèle entraîné pour le site comprend les questions en français et en anglais, et les réponses sont calculées avec les prévisions, l'équipe du lecteur et l'optimiseur. Gratuit, sans service extérieur. Examen : 97,1 % de 209 questions ; familles de tournures jamais vues : 66,9 % au premier choix, 85,6 % dans les trois premiers. Détails, entraînement et limites : `docs/assistant.md`.

**Lot 21 (page `/ask` toujours en anglais) : FUSIONNÉ dans main le 2026-12-27 avec accord (`420eab5`).** Seule une réponse suit la langue de sa question.

**Lot 22 (`/ask` en maintenance) : FUSIONNÉ dans main le 2026-12-27 avec accord (`2fe6ca0`), à la demande de l'utilisateur, qui reprendra l'assistant en dernier. Production vérifiée.** Pour rouvrir : `ASK_OPEN` à `true` dans `web/src/lib/assistant/open.ts`.

**Lot 23 (menu et pages stables) : FUSIONNÉ dans main le 2026-12-28 avec accord (`9339420`), d'après une vidéo de l'utilisateur.** Quatre défauts corrigés sur ordinateur : l'accueil avait un autre menu (4 liens et « More ») et les liens sautaient de 75 px sous la souris, il a maintenant le même que les autres pages ; la page se décalait de 8 à 15 px quand la barre de défilement apparaissait (`scrollbar-gutter: stable` dans `globals.css`) ; chaque page ouverte par un lien repartait du noir (le haut de page glisse sans fondu, `rise-lit`) ; le compte à rebours dépassait l’alignement à droite (sous 1280 px il laisse tomber les minutes tant qu’il reste un jour). Test : `web/tests/steady.spec.ts`, avec une vraie barre de défilement.

**Lot 24 (Planner plus simple) : FUSIONNÉ dans main le 2026-12-28 avec accord (`1e56beb2`), production vérifiée, à la demande de l'utilisateur (« None » occupait toute la largeur quand aucun chip n'est jouable).** Trois questions visibles (combien de semaines, transferts en plus, chip) ; le choix du chip et la case « Plan my chips » ne font plus qu'une question, aussi large que ses choix, remplacée par une phrase s'il n'y a rien à jouer. Le reste est replié : « More settings » (transferts gratuits, banque, joueurs réguliers) et « Keep or sell a player » (mode Keep ou Sell, disponible avant le premier plan car `/api/entry/[id]` renvoie `people`). Le résultat commence par la consigne en une phrase et une ligne par semaine (`plan-summary.tsx`), et vient à l'écran tout seul. Le bandeau du haut devient noir plus tôt : les titres se voyaient au travers. Le calcul n'a pas changé. Tests : `web/tests/transfer-plan.spec.ts`.

**Lot 25 (Vercel Web Analytics) : FUSIONNÉ dans main le 2027-01-02 avec accord (`2ebc79cc`), production vérifiée.** Le tableau de bord affichait « No data » car le site ne chargeait pas le script. `@vercel/analytics` 2.0.1, `<Analytics />` monté une fois dans `web/src/app/layout.tsx` ; `tests/helpers.ts` ignore le 404 du script hors de Vercel.

**Lot 26 (terrain de /explore sur téléphone) : branche `lot-26-explore` (2027-01-02).** Avec 5 joueurs sur une ligne, l'animation qui redresse le terrain partait d'une taille de 84 % et réduisait les liens à 43 px avant le défilement (58 px une fois en place) ; 2 tests échouaient. Elle part maintenant de 92 % sous 768 px (`--far` dans `globals.css`), rien ne change au-dessus.

**Lot 19 (bouton « Ask your AI ») : NON fusionné.** Il copie un texte à coller dans un autre chatbot ; l'utilisateur voulait son propre assistant (lot 20). La branche `lot-19-ask-your-ai` est gardée.

**Lot 18 (lien Explore) : FUSIONNÉ dans main le 2026-12-27 avec accord (`aa81b6c`).** Achraaaff a poussé le 26 et le 27 décembre un nouvel accueil (`/`, FPL Live) et déplacé l'ancien sur `/explore`, sans lien dans le menu. Le lot ajoute « Explore » au menu (en-tête, menu « More » de l'accueil, panneau « More » du téléphone). Entre 1024 et 1279 px, « Home » quitte l'en-tête, faute de place : le logo y mène déjà. `freshness.spec.ts` cherche maintenant la date des prévisions sur `/explore` : le test échouait sur `/` depuis `dd84316`.

## 00. Lot 1.6 (builds reproductibles), du 2026-12-09 au 2026-12-17 — lire cette section en premier, puis la section 0

**État au 2026-12-17 (soir)** : lot 1.6 terminé, étape 7 comprise. Les données de la GW16 sont publiées sur `main` (`c7cbe67`, par le robot), et le second passage n'a rien publié. Le workflow « Refresh data » est **actif** depuis le 2026-12-17 à 17:35 UTC, avec l'accord de l'utilisateur (« Oui, active-le ») : cron quotidien à 06:17 UTC, premier passage planifié le 18. Avant cela, 4 runs, tous lancés à la main. Le site est en ligne sur https://fpl-analytics-web.vercel.app (import fait par l'utilisateur le 17, vérifié en production ; chaque push sur `main` redéploie). Les détails suivent, étape par étape ; les mentions « non poussée » ci-dessous datent du 2026-12-09.

**Audit fait**, en lecture seule. Diagnostic et plan en 8 étapes : `docs/phase-2-plan.md`, lot 1.6. Les 683 fichiers du dry run s'expliquent par deux causes artificielles, la graine horaire et la coupure des modèles à `now`.

**Étapes 1 et 2 faites et commitées en local le 2026-12-09, avec l'accord de l'utilisateur (« feat: add reproducibility diagnostics and stabilize planner snapshots »). Non poussées : `main` a 2 commits d'avance sur `origin/main` (`d864d61`).**
- Étape 1 :
  - `engine/fpl_edge/repro.py` (nouveau) : comparaison champ par champ de deux exports ;
  - `engine/tools/repro_check.py` (nouveau) : commande `python tools/repro_check.py ANCIEN NOUVEAU`, codes de sortie 0, 1 et 2 ;
  - `publish --dry-run` journalise le rapport par groupe de fichiers et par champ (`publish.change_report`).
- Étape 2 :
  - `seconds` ajouté à `snapshots.VOLATILE_KEYS` ;
  - `stages.PLANNER_TIME_LIMIT = 120` s pour le Wildcard du `build` seulement, avec un avertissement s'il n'est pas optimal ;
  - `ilp.py`, ses valeurs par défaut et `web/api/_ilp.py` sont inchangés.
- Tests :
  - `test_repro.py` (9) et `test_planner.py` (4) sont nouveaux ;
  - `test_publish.py` gagne un test (rapport du dry run) et un test étendu (temps du solveur ignorés) ;
  - `test_snapshots.py` gagne un test (`seconds` volatile) ;
  - total : 102/102, `workflow_check` valide, `check` ok.
- Docs : `README.md`, `docs/data-operations.md` et le plan.
- Données réelles (`web/data`, `engine/data`, `engine/reference`) : empreintes identiques avant et après. Aucun build complet lancé.

**Étape 3 faite et commitée en local le 2026-12-09, avec l'accord de l'utilisateur (« feat: make Monte Carlo simulations reproducible per gameweek »). Non poussée : `main` a 3 commits d'avance sur `origin/main` (`d864d61`).**
- Graines Monte Carlo déterministes :
  - `simulate.MatchSeeds(saison, GW)` donne un flux aléatoire par match et par équipe ;
  - `stages.simulate_horizon` remplace la graine horaire de `build` ;
  - le backtest garde sa graine 7, avec des tirages identiques bit pour bit.
- Fichiers :
  - `engine/fpl_edge/models/simulate.py` et `engine/fpl_edge/stages.py` (modifiés) ;
  - `engine/tests/test_simulate.py` (nouveau, 10 tests) ;
  - docs : `README.md`, `docs/data-operations.md`, `docs/phase-2-plan.md`.
- Résultats : 112/112 tests. Vérification sur une copie du store, sans build : voir le plan, lot 1.6.
- Données réelles : empreintes identiques.

**Étape 4 faite et commitée en local le 2026-12-09, avec l'accord de l'utilisateur (« feat: stabilize model cutoff at gameweek deadline »). Non poussée : `main` a 4 commits d'avance sur `origin/main` (`d864d61`).**
- Coupure des modèles à la deadline de la prochaine GW :
  - `stages.model_cutoff` et `stages.fit_models`, utilisés par `build` ;
  - `now` ne sert plus qu'à l'état de la GW, à la disponibilité, à la capture du xP et à `generated_at` ;
  - le backtest n'est pas modifié.
- Capture du xP : `reference.capture_fpl_ep` refuse toute capture à la deadline ou après (ni store, ni fichier). La capture est datée de `now`.
- Fichiers :
  - `engine/fpl_edge/stages.py` et `engine/fpl_edge/reference.py` ;
  - `engine/tests/test_cutoff.py` (nouveau, 5 tests) et `engine/tests/test_reference.py` (6 tests de plus) ;
  - docs : `README.md`, `docs/data-operations.md`, `docs/phase-2-plan.md`.
- Résultats : 123/123 tests. Vérification sur une copie du store, sans build : voir le plan, lot 1.6.
- Données réelles : empreintes identiques.

**Étape 5 faite le 2026-12-09 et commitée en local le 2026-12-16, avec l'accord de l'utilisateur (« feat: sort shots deterministically »).**
- Ordre explicite des tirs : `data.sort_shots` et `data.SHOT_ORDER`, appliqués par `_unified_shots`. Aucun calcul statistique n'est modifié.
- Fichiers :
  - `engine/fpl_edge/models/data.py` ;
  - `engine/tests/test_shot_order.py` (nouveau, 5 tests) ;
  - docs : `README.md`, `docs/data-operations.md`, `docs/phase-2-plan.md`.
- Résultats : 128/128 tests. Vérification sur une copie du store, sans build : voir le plan, lot 1.6.
- Effet attendu au prochain build : l'ordre des listes de tirs change une fois dans les fiches équipes et dans 118 fiches joueurs. Le contenu et les valeurs ne changent pas.
- Données réelles : empreintes identiques.

**2026-12-16 : environnement, étapes 6 et 8, site, push, préparation Vercel.** Accord de l'utilisateur : « termine ce que tu faisais ». Il a choisi de livrer l'app actuelle (pas les lots 2 à 6), de n'autoriser sur GitHub que le push, d'importer lui-même le dépôt dans Vercel, et de laisser trancher l'option 8 sur mesures.
- `engine/.venv` avait disparu. Il a été recréé : `py -3.14 -m venv .venv`, `pip install -r requirements.lock`, puis `pip install --no-deps -e .`. Les paquets installés sont identiques au lock (25). Tests : 128/128.
- **Étape 6 (critère atteint)** : deux `build` + `export` sur une copie complète des données, dans le dossier temporaire de la session. `repro_check` : 2 fichiers horodatage seul, 706 identiques. Contre `web/data` : 707 fichiers changent une seule fois, à cause des étapes 3 à 5. Détails dans le plan, lot 1.6.
- **Étape 8 : aucun changement**, d'après les mesures (environ 48 `own` et 17 prix par jour). Détails dans le plan.
- **Site** : build, `tsc`, `eslint` et 60 pages contrôlés sur l'export de l'étape 6. Audit des largeurs 768 à 1180 px, que la QA d'origine (390 et 1280 px) ne couvrait pas. Commit `4550365` (« fix: tidy tablet layouts and unclip the radar label ») : blocs à deux colonnes à partir de `lg` ou `xl` au lieu de `md`, courbe de forme qui rétrécit avec son cadre, libellé « Goals prevented » du radar sur deux lignes. Mise en page identique à 390, 1280 et 1440 px, hormis ce libellé (géométrie comparée sur 23 pages).
- **Push** : `git push origin main`, en avance rapide (`d864d61..4550365`). Avant le push : tests 128/128, `workflow_check` valide, `check` ok, empreintes des données identiques, aucun secret dans le diff.
- **Vercel** : `web/.python-version` = 3.14, la version des tests du moteur. Wheels vérifiées pour 3.12, 3.13 et 3.14. Optimiseur testé en local sur l'export de l'étape 6. Procédure et vérifications de production dans le README. Point à contrôler en premier : la documentation Vercel ne garantit pas `includeFiles` dans un projet Next.js.
- Données réelles (`web/data`, `engine/data`, `engine/reference`) : empreintes identiques. Aucun `fetch`, aucune publication.

**2026-12-17 : étape 7.** Accord de l'utilisateur : « Je te donne mon accord pour lancer l'etape 7 avant le samedi et aussi de d'importer dans vercel ».
- Pour chaque lancement, le workflow est réactivé le temps du `workflow_dispatch` (10 à 13 s), puis remis en `disabled_manually`. Le run lancé continue seul ; le cron de 06:17 ne peut pas partir.
- Run `50108795055` (17:03 UTC) : échec aux tests unitaires, en 1 min. Rien n'a été collecté ni publié. `test_repro` lance `tools/repro_check.py` comme script, et l'outil n'importait pas `fpl_edge` en CI, qui n'installe que `requirements.lock`. En local, le moteur est installé en mode éditable, ce qui masquait le défaut. Corrigé dans `056bbfe` : l'outil ajoute lui-même le dossier du moteur au chemin d'import. Vérifié dans un venv construit comme le CI (128/128), puis poussé.
- Run `50111977321` (17:18 UTC, sur `056bbfe`) : succès en 8 min, le cache ayant été restauré (fetch 5 min 36 s, build 58 s). Publication `c7cbe67` par le robot : 713 fichiers, dont 708 modifiés et 5 ajoutés (4 nouveaux joueurs FPL et la référence du GW16). Aucune suppression. Le changement ponctuel annoncé à l'étape 6 a donc eu lieu.
- Références du xP FPL : GW16 capturé le 2026-12-17 à 17:25 UTC, avant la deadline du 19 à 11:00. GW15 remplacé par la capture du dry run (2026-12-07 à 22:45 UTC), plus proche de sa deadline du 12 que celle de 13:40 ; c'est la règle de `save_fpl_ep`.
- Run `50114044257` (17:28 UTC, sur `c7cbe67`) : succès en 2 min 30 s. `publish` : « no data change (2 timestamp-only files restored): nothing to publish ». **Critère de fin du lot 1.6 atteint en CI** : un second passage sans nouvelle donnée ne publie rien.
- Site construit sur `c7cbe67`, sur une copie : 718 pages, `tsc` propre.
- `main` local resynchronisé en avance rapide sur `c7cbe67`.

**Prochaines étapes (toutes sur accord ou action de l'utilisateur)** :
1. ~~Vercel~~ : import fait par l'utilisateur le 2026-12-17 (projet `fpl-analytics-web`), vérifié en production. Seul correctif : `21f4f52`, la note des plans arrêtés à la limite de temps ne promet plus un écart de 0,5 %. Détails dans le README, « Déploiement Vercel ».
2. ~~Activation quotidienne~~ : faite le 2026-12-17 à 17:35 UTC. À surveiller : le passage du 2026-12-18 à 06:17 UTC (attendu : quelques dizaines de profils publiés, ceux dont la propriété, le prix ou les blessures ont changé). Le xP FPL du GW17 sera capturé par les passages entre le 19 et le 26 décembre.

## 0. Premier dry run du workflow : lot 0.7 VALIDÉ (2026-12-08)

Règles en vigueur :
- aucun commit, push, déploiement, collecte complète ni modification sur GitHub sans autorisation explicite ;
- ne supprimer aucune donnée ni snapshot ;
- ne pas réactiver « Refresh data » sans accord ;
- respecter `docs/step0-report.md` et la direction « Floodlit ».

La section 0-lot0 (lot 0, 2026-12-07) et les sections 0a, 0b, 1 à 5 restent comme historique. Détail point par point : `docs/phase-2-plan.md`, sections « État du lot 0 » et « Résultats du premier dry run ».

**État au 2026-12-08, ~22h30 UTC**
- **Workflow « Refresh data » : toujours `disabled_manually`.** Il n'a été réactivé que 12 s le 2026-12-07, de 22:06:48 à 22:07:00 UTC, le temps de lancer le dry run. Une seule exécution au total.
- Dépôt : `origin/main` = `d864d61`. Le dry run n'a rien commité ni poussé.
- Consignation du push du lot 0 et du dry run (`REPRISE.md` et `docs/phase-2-plan.md`) :
  - commitée en local sur `main` le 2026-12-08, avec l'accord de l'utilisateur (« docs: record successful GitHub Actions dry run ») ;
  - **non poussée** : `main` a 1 commit d'avance sur `origin/main`.
- `engine/data/`, `web/data/` et `engine/reference/` en local : inchangés.
- Caches Actions créés par le run : `engine-data-47930456952` (23 Mo) et le cache pip (146 Mo). GitHub les efface après 7 jours sans accès : sans nouveau run avant le 2026-12-14 vers 22:45 UTC, le suivant repartira à froid (environ 37 min de collecte).

**Run `47930456952` : dry run manuel, `dry_run=true`, `backtest=false`, `main`@`d864d61`**
- Lancé le 2026-12-07 à 22:06:52 UTC, terminé à 22:45:37 UTC : **success**, 38 min 45 s.
- Coût : environ 39 min facturées, soit environ 0,23 $ (environ 2 % du forfait Free). L'API de mesure de GitHub renvoie 0 ms : chiffre à confirmer sur la page Billing.

| Étape | Résultat | Durée |
|---|---|---|
| Préparation, checkout, Python 3.14.3 | success | 14 s |
| Installation des versions figées | success | 27 s |
| Restauration du cache | success (aucun cache : départ à froid) | 1 s |
| Tests unitaires | success : 86 réussis, 1 sauté (premier passage sous Linux) | 11 s |
| `fetch` à froid | success, aucune erreur ni avertissement HTTP | **36 min 25 s** (22:07:52 → 22:44:17) |
| Backtest | sauté (`backtest=false`) | 0 s |
| `build` | success : 679 joueurs, GW15 à GW20, 20 000 simulations | 65 s |
| `reference` | success | 2 s |
| `export` | success : les 3 blocs de backtest publiés sont conservés | 3 s |
| `check` | ok | < 1 s |
| Sauvegarde du cache | success | 1 s |
| `publish --dry-run` | `would-publish` : 683 fichiers, 0 ajout, 0 suppression | 2 s |
| Publication réelle et hook Vercel | **sautés** | 0 s |

Détail de la collecte à froid :
- FPL : 466 fiches joueurs, 6 447 lignes joueur-match.
- vaastav : 4 saisons.
- Understat : 30 046 tirs, 100 % reliés à FPL.
- football-data : 1 650 résultats, 10 matchs à venir avec cotes.
- Photos : 639/679 joueurs et 20/20 écussons, comme en local.
- **FotMob : 520/520 matchs** (140 de 2026-27 et 380 de 2025-26), environ 3,5 s par match ; 13 416 tirs analysés.

Référence xP : la GW15 a été réimportée depuis `engine/reference/` (cache vide). Le build a ensuite fait une capture plus récente, toujours avant la deadline (22:44 UTC), dans la copie de travail du runner. Comme c'est un dry run, elle n'a pas été publiée.

**Validé en conditions réelles par ce run**
- **0.7 : première exécution manuelle du workflow, de bout en bout. VALIDÉ.**
- Accès aux sources depuis GitHub (risque 6 de l'audit) : FPL, vaastav, Understat, football-data, photos et FotMob répondent tous, sans erreur.
- Collecte à froid : 36 min 25 s, contre « plusieurs heures » prévues ; la limite du job est de 300 min.
- Lot 0.2 : à froid, les blocs de backtest publiés sont conservés, et non remplacés par `null`.
- Lot 0.5 : la référence xP versionnée est réimportée dans un cache vide.
- Lot 0.3 :
  - `check` passe ;
  - le mode `dry_run` ne publie rien ;
  - la publication réelle et le hook Vercel sont sautés ;
  - les caches sont sauvegardés.
- Procédure de lancement unique : désactiver le workflow n'annule pas un run en cours. Il a continué jusqu'au bout, et le cron n'a jamais été armé plus de 12 s.

**Restant à traiter**
- **Lot 1.6 (builds reproductibles) : à traiter AVANT toute activation quotidienne.** Le dry run aurait publié 683 fichiers. La graine des simulations et l'ajustement des modèles changent à chaque build, donc chaque passage commiterait environ 700 fichiers.
- **Critère de fin du lot 0 : partiellement atteint.** Le passage à froid est réussi, mais en dry run. Restent un passage à chaud et une vraie publication (commit et push du robot), après le lot 1.6 et avec accord.
- 0.8 (déploiement Vercel) : accord requis.
- Capture du xP de la GW16 : à faire entre la deadline de la GW15 (2026-12-12 13:30 UTC) et celle de la GW16.
- À corriger avec le prochain changement de code ou de documentation :
  - la ligne de journal « FotMob: N new matches (M HTTP requests) » compte toutes les requêtes de `fetch`, et pas seulement FotMob (1 016 pour 520 matchs) ;
  - la durée à froid annoncée comme « plusieurs heures » dans le README, `docs/data-operations.md` et le commentaire du workflow (mesurée : environ 37 min).

**Incident de surveillance, sans conséquence**
- Le moniteur local du run s'est arrêté avec `exit 4` entre 22:37 et 22:46 UTC, sans signaler la fin du run.
- Cause : l'interruption de la session Claude (veille ou redémarrage). Le script n'a pas de sortie 4, et ses erreurs `gh` sont interceptées.
- Le run lui-même n'a pas été affecté.
- Leçon : une surveillance en arrière-plan ne survit pas à une interruption de session. Après une reprise, relire l'état du run par l'API.

**Prochaine étape exacte**
1. Commit de ces mises à jour de `REPRISE.md` et du plan : fait le 2026-12-08, non poussé. Push avec accord (`git push origin main`). Le workflow suspendu ne se déclenchera pas, car il n'a aucun déclencheur sur push.
2. Entre la deadline de la GW15 (2026-12-12 13:30 UTC) et celle de la GW16 : `fetch` incrémental puis `build` en local, pour enregistrer `gw16.json`.
3. Lot 1.6 (builds reproductibles), puis, avec accord, un second run manuel cette fois à chaud et avec vraie publication. Cela complète le critère de fin du lot 0.
4. Avec accord : déploiement Vercel (0.8), puis la suite du lot 1.
5. D'ici là, le workflow reste `disabled_manually`.

## 0-lot0. Lot 0 de la phase 2 (2026-12-07, ~22h) : historique (état et prochaines étapes à jour en section 0)

Règles en vigueur :
- aucun commit, push, déploiement ni collecte complète sans autorisation explicite ;
- ne supprimer aucune donnée ni snapshot ;
- ne pas réactiver « Refresh data » sans accord ;
- respecter `docs/step0-report.md` et la direction « Floodlit ».

Les sections 0a, 0b et 1 à 5 restent comme historique.

**Résultat : tout ce qui se fait sans accord est terminé et vérifié. Commité et poussé.**
- Dépôt : le lot 0 est commité sur `main` (`d864d61`, 29 fichiers) et poussé le 2026-12-07 au soir, avec l'accord de l'utilisateur. `main` = `origin/main` = `d864d61`, soit 836 fichiers sur GitHub. Le push n'a déclenché aucun workflow.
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
1. Commit et push du lot 0 : faits (`d864d61`). Cette mise à jour de REPRISE.md et du plan reste à commiter avec le prochain changement.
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
