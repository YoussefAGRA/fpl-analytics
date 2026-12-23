# FPL Edge : plan de la phase 3 (rédigé le 2026-12-21)

Objectif : un site aussi simple à utiliser au quotidien qu'un outil de suivi en direct, pour l'utilisateur et ses amis. Points en direct de son équipe avec les joueurs restants, mini-ligues en direct, un prédicteur de matchs qui donne un score parlant, des graphes de vulnérabilité par poste.

Demande de l'utilisateur (2026-12-21), avec trois captures d'écran en exemple : « simple et facile à utiliser comme livefpl et fplgameweek », « voir les points live avec les joueurs restants », « corrige l'AI predictor pour les matchs », « ajoute des graphes pour positional vulnerability comme dans la photo », « avoir les leagues comme fpl gameweek ».

Décisions de l'utilisateur (2026-12-21) :
- ordre : le prédicteur d'abord, puis les points en direct et les mini-ligues ensemble, puis les graphes, la simplification en dernier ;
- rang : le rang officiel FPL seulement, pas d'estimation du rang en direct (elle demanderait des milliers d'appels à l'API FPL) ;
- langue : le site reste en anglais.

Règles inchangées : une branche par lot ; commits et push sur la branche ; fusion dans `main` seulement avec l'accord explicite de l'utilisateur ; aucune donnée réelle modifiée (tests sur des copies) ; `web/data` n'est jamais committé à la main ; règles de `docs/data-operations.md` §7 pour travailler à côté du robot.

Les captures servent d'exemple de fonctions, pas de modèle graphique : le site garde son propre design (« Floodlit »), et l'indice de vulnérabilité est le nôtre, calculé sur nos données de tirs.

## Point de départ (2026-12-21)

| Sujet | État |
|---|---|
| Prédicteur | 54 des 60 matchs des six prochaines journées affichent 1–1. Les probabilités sont bonnes (log-loss 0,976 sur 1 570 matchs, contre 0,974 pour les cotes d'avant-match et 0,970 pour les cotes de clôture), mais le score affiché est le score exact le plus probable de la grille de Dixon-Coles : avec ρ = −0,115, c'est presque toujours 1–1. |
| Points en direct | Absents. La page « My team » lit l'équipe par `/api/entry/[id]` (proxy de l'API FPL, rien n'est stocké), sans les points de la journée en cours. |
| Mini-ligues | Absentes. |
| Vulnérabilité | Le moteur a déjà un modèle (`models/vulnerability.py`) : composition du xG concédé par chaque défense (zones, côtés, têtes, coups de pied arrêtés, contres) contre le profil de tir de chaque joueur. Publié dans `matchups.json`, à titre indicatif (le backtest ne montre pas de gain). Aucun graphe. |
| Navigation | Six onglets (Home, Captain, Planner, Scout, Teams, My team), plus Backtest. |

## Lots

### Lot 7 : prédicteur de matchs

- **Score affiché** : le score le plus probable *du résultat le plus probable*. On prend l'issue la plus probable (victoire à domicile, nul, victoire à l'extérieur), puis le score le plus probable parmi ceux de cette issue.
- Mesuré sur les 1 560 matchs du walk-forward local (2022-23 à 2026-27) :
  - le score affiché aujourd'hui donne le bon résultat 39,6 % du temps et le score exact 11,6 % du temps, et il montre 1–1 dans 63 % des matchs ;
  - la nouvelle règle donne le bon résultat 53,2 % du temps et le score exact 9,0 % du temps ;
  - arrondir les xG : 47,7 % et 10,2 % ;
  - avec un barème courant de pronostics (3 points pour le score exact, 1 pour le bon résultat), 0,71 point par match contre 0,63 aujourd'hui.
- **Les trois scores exacts les plus probables**, avec leur probabilité, sous chaque match : le 1–1 reste visible quand il est le plus probable.
- **L'issue choisie et sa probabilité** en clair (« AVL win 40% »).
- Les probabilités du modèle ne changent pas : seul le choix du score affiché change.
- Moteur (`fixtures.json` : `score`, `p_score`, `pick`, `top`), site (carte de match), méthodologie, tests.

**État du lot 7 (2026-12-21) : fait sur la branche `lot-7-predictor`, fusionné dans `main` le même jour (`9b22fdd`) avec l'accord de l'utilisateur.**
- Moteur : `dixon_coles.score_pick`, appelée par `stages.build`. `fixtures.json` gagne `p_score`, `pick` et `top`, et `score` change de sens. Tests : `tests/test_score_pick.py`.
- Site : carte de match avec le score prédit, l'issue choisie mise en avant et la ligne « Likeliest scores ». Les snapshots d'avant le lot (sans `pick`) restent affichés comme avant.
- `FPL_EDGE_DATA_DIR` permet à un serveur local de lire une copie des snapshots. Vérifié ainsi sur une copie de `web/data` dont `fixtures.json` a été recalculé avec la nouvelle règle : sur la GW17, 2–1, 1–0, 0–1, 1–2… au lieu de dix 1–1. Pas de débordement à 375 px.
- Après la fusion, c'est le robot qui publiera les nouveaux champs, au passage suivant : le site gardera les 1–1 jusque-là.
- Vérifié au passage suivant du robot (run `50831722058`, 2026-12-21 à 15:15 UTC, `b540801`) : les 60 matchs ont `pick` et `top`, chaque score appartient au résultat choisi, et aucun 1–1 n'est plus affiché.

### Lot 8 : points en direct de son équipe

- Nouvelle page **Live**, et un encart en direct dans « My team » pendant une journée.
- Sources (API publique FPL, lues côté serveur, rien n'est stocké) :
  - `event/{gw}/live/` pour les points ;
  - `fixtures/?event={gw}` pour l'état des matchs et les BPS ;
  - `entry/{id}/event/{gw}/picks/` pour la composition ;
  - `bootstrap-static/` pour les joueurs.
- Calculs :
  - points de la journée en direct ;
  - **bonus provisoire** tiré des BPS tant que FPL ne l'a pas ajouté, avec les règles d'égalité FPL ;
  - **remplacements automatiques** projetés, avec les formations valides et le gardien remplacé seulement par le gardien ;
  - capitaine ou vice-capitaine, triple capitaine, bench boost, hits.
- Affichage :
  - le terrain avec les points de chaque joueur ;
  - les compteurs **joueurs déjà passés / en jeu / à jouer** ;
  - le rang officiel FPL (pas d'estimation).
- Le site se met à jour toutes les 60 secondes pendant les matchs, et pas du tout en dehors.

**État du lot 8 (2026-12-21) : fait sur la branche `lot-8-live`, fusionné dans `main` le même jour (`986ed72`) avec l'accord de l'utilisateur.**
- Règles dans `web/src/lib/live.ts`, sans dépendance, pour servir aussi aux mini-ligues ; assemblage dans `web/src/lib/live-view.ts` ; route `/api/live/[id]` ; lecture de l'API FPL avec un cache en mémoire par instance (`web/src/lib/fpl.ts`).
- Page `/live` :
  - points nets de la journée, total de la saison en direct, rangs officiels, points du banc ;
  - compteurs de joueurs déjà passés, en jeu et à jouer ;
  - terrain avec les points, le capitaine, les entrées et sorties, et l'état de chaque joueur ;
  - tableau du détail des points de FPL, bonus provisoire signalé ;
  - matchs de la journée.
  - Mise à jour chaque minute pendant les matchs, puis à la prochaine coupe d'envoi, en pause quand l'onglet est caché.
- Onglet « Live » dans la navigation (7 onglets sur téléphone, 54 px chacun). Lien vers le direct dans « My team » pendant une journée.
- Tests :
  - 14 tests des règles (`tests/live-logic.spec.ts`) ;
  - 2 tests de la page avec une équipe fictive servie à la place de l'API FPL (`tests/live-page.spec.ts`) ;
  - `/live` ajoutée aux contrôles de chaque section ;
  - les contrôles communs sont passés dans `tests/helpers.ts` ;
  - 44 tests de l'interface passent.
- Vérifié sur les vraies données de la GW16 : bonus identique à celui de FPL sur les 9 matchs terminés ; 80 points pour une équipe, comme le résumé de FPL.
- Vu pendant un match en cours, Chelsea–Aston Villa, le 2026-12-21 (13e à 18e minute, 0–1, bonus pas encore ajouté par FPL) :
  - sept équipes publiques recomptées à part, à partir des réponses brutes de FPL : mêmes points joueur par joueur, bonus provisoire compris, et mêmes totaux (dont deux Triple Captain et un Free Hit) ;
  - FPL a ensuite ajouté le bonus lui-même en plein match (absent à la 18e minute, présent à la 26e) : la page a cessé d'ajouter le sien, sans double compte ;
  - ce soir-là, aucun remplacement automatique n'était à faire dans ces équipes : ce cas reste couvert par les tests seulement.

### Lot 9 : mini-ligues

- **Liste des ligues** classiques de l'équipe (lue sur `entry/{id}/`), puis le **classement en direct** de la ligue choisie, pour les 50 premières équipes (une page FPL).
- Colonnes du classement :
  - capitaine ;
  - chip ;
  - joueurs en jeu et à jouer ;
  - points de la journée moins les hits ;
  - total en direct.
- **Comparaison côte à côte** de son équipe avec celle d'un rival, sur le terrain.
- **Fil d'événements de la journée** :
  - buts, passes, bonus, cartons, clean sheets, tirés des statistiques des matchs ;
  - pour chacun, l'**impact** sur soi comparé à la moyenne de la ligue (possession effective dans la ligue).
  - L'API ne date pas les événements : le fil est rangé par match.
- Coût : un appel par équipe de la ligue et par journée. La composition ne change pas pendant une journée : elle est mise en cache jusqu'à la deadline suivante.

**État du lot 9 (2026-12-21) : fait sur la branche `lot-9-leagues`, fusionné dans `main` le même jour (`5ff2055`) avec l'accord de l'utilisateur.**
- Page `/leagues` : choix de la ligue (celles créées par des joueurs d'abord, la plus petite en tête), position et écart, classement en direct, face-à-face avec un rival, matchs et impact pour soi. Règles dans `web/src/lib/league.ts`, méthodologie §15.
- Navigation : « Leagues » dans la barre latérale ; sur téléphone, un onglet « My points / My leagues » en haut de Live, la barre du bas ayant déjà sept entrées (à revoir au lot 11).
- Limites : ligues classiques seulement (pas les ligues en face-à-face de FPL) ; 50 équipes au plus.
- Le fil range les événements par joueur, avec l'impact du joueur sur le match : c'est ce qui permet à la somme de retomber sur l'écart à la moyenne.
- Corrigé au passage :
  - le bonus pouvait être compté deux fois pendant quelques dizaines de secondes, au moment où FPL l'ajoute (lot 8) ;
  - un seul refus de FPL arrêtait la mise à jour automatique de la page Live (lot 8) ;
  - « Bonus ×3 +3 » s'affiche maintenant « Bonus +3 » (lot 8) ;
  - les fonctions du serveur embarquaient tout le projet à cause de `FPL_EDGE_DATA_DIR` (lot 7) : seules les données le sont maintenant.
- Vérifié sur trois vraies ligues pendant un match (méthodologie §15), ce qui couvre aussi les remplacements automatiques du lot 8 sur de vraies équipes.

### Lot 10 : graphes de vulnérabilité par poste

- Pour la prochaine journée et un poste choisi (milieux, attaquants, défenseurs), un nuage de points :
  - en abscisse, la production du joueur (npxG/90, ou xG + xA par 90) ;
  - en ordonnée, un **indice de vulnérabilité de l'adversaire face à ce profil**, de 0 à 100. Il combine le niveau de xG concédé par l'adversaire et l'écart de composition du modèle de matchups.
- Filtres :
  - poste ;
  - minutes minimales ;
  - prix maximal.
- Infobulle sur chaque point ; vue en tableau pour l'accessibilité.
- Le graphe dit clairement que l'indice est indicatif : le backtest des matchups ne montre pas de gain sur les projections.

**État du lot 10 (2026-12-21) : fait sur la branche `lot-10-vulnerability`, fusionné dans `main` le même jour (`8d4ba7a`) avec l'accord de l'utilisateur.**
- Section « Positional vulnerability » de la page Scout : nuage de points, filtres (poste, production avec ou sans passes, minutes, prix, disponibilité), infobulle au survol ou au toucher, vue en tableau triable, raccourcis en haut de la page.
- L'indice combine la note de défense de l'adversaire, le terrain et l'effet du style. Le terrain a été ajouté au plan : il améliore nettement l'accord avec la production passée. Calcul et mesures : méthodologie §7.
- **Le graphe apparaît après le premier passage du robot qui suit la fusion** : c'est lui qui publie le champ `index` de `matchups.json`. D'ici là, Scout s'affiche sans cette section.
- Vérifié sur une copie des données (GW15) : le moteur ne change rien d'autre dans les snapshots (`repro_check` : un seul champ ajouté, 712 fichiers identiques).
- Corrigé au passage : dans le tableau de Scout, « Max price : Any » voulait dire 15,5 M£. Haaland (15,9 M£) n'y figurait plus.

### Lot 11 : simplification

- Navigation recentrée sur l'usage quotidien : **Live**, **My team**, **Leagues**, **Fixtures**. Le reste (Captain, Planner, Scout, Teams, Backtest) reste accessible.
- L'ID FPL est demandé une fois et retenu sur l'appareil.
- Barre de navigation en bas de l'écran sur téléphone.
- Vérification complète sur téléphone et sur ordinateur, avec des tests de l'interface pour chaque nouvelle page.

**État du lot 11 (2026-12-21) : fait sur la branche `lot-11-simple`, fusionné dans `main` le même jour (`58f5c7c`) avec l'accord de l'utilisateur. Le plan de la phase 3 est terminé.**
- Téléphone : barre du bas à cinq entrées (Live, My team, Leagues, Fixtures, More). « More » ouvre un panneau avec Home, Captain, Planner, Scout, Teams et Backtest. Deux raccourcis en haut de page : Squad / Planner dans My team, Matches / Difficulty dans Fixtures. L'onglet « My points / My leagues » du lot 9 disparaît, chaque page ayant sa place dans la barre.
- Ordinateur : les quatre pages de tous les jours en tête de la barre latérale, les autres dessous.
- ID FPL : un seul formulaire (`web/src/components/entry.tsx`), proposé sur l'accueil à la première visite, puis une ligne « FPL ID … Change » sur chaque page. L'équipe se charge seule sur Live, My team, Leagues et Planner ; un changement sur une page vaut pour les autres. Un numéro inconnu de FPL n'est pas retenu. Dans le planner, le plan de transferts, plus long, attend qu'on le demande.
- Page `/fixtures` : scores de la journée en cours et prédictions des six suivantes. Règles : méthodologie §14.
- Corrigé au passage, sur les pages My team et Planner avec une équipe chargée, que les tests n'ouvraient pas : boutons et liens de moins de 44 px, deux champs sans étiquette, un nom de bouton différent de son texte, et un saut de la page au chargement du planner (décalage de 0,35 à 0 sur téléphone).
- Reste une petite descente du contenu du planner pour un visiteur sans ID sur ordinateur (décalage de 0,09, sous le seuil de 0,1).

### Lot 12 : refonte visuelle

Demandé par l'utilisateur après la fin du plan : passer le site au skill « unslop » en gardant l'identité « Floodlit ».

**État (2026-12-22) : fait sur la branche `lot-12-unslop`, fusionné dans main le même jour avec l'accord de l'utilisateur (`d7c70f0`), production vérifiée.**
- Mesuré sur les mêmes 33 captures (1440 et 390 px), avant et après : textes sous 12 px, graphiques compris, 3 265 sur 15 546 → 0 (le plus petit faisait 6,4 px, dans le nuage de points de Scout sur téléphone) ; tailles de texte à l'écran 38 → 11 (les dix de l'échelle, et le radar, agrandi avec son dessin).
- Corrigé au passage : champ de recherche de Scout écrasé sur téléphone, chiffres du club posés sur son nom, repère « 8 » des histogrammes placé sous la colonne 10, écusson de Tottenham invisible sur le fond, bouton d'exclusion du planner à 32 px au lieu de 44.
- Règles du skill écartées parce que « Floodlit » l'emporte : graisses 700 à 900 des titres, surfaces bleu nuit, bandeau biseauté, chiffres légèrement resserrés.
- Limites : sur le terrain à 375 px, un nom très long peut encore être coupé (« Thomas-Asante » dans le planner) ; le fondu des tableaux qui défilent n'existe que dans les navigateurs qui gèrent `animation-timeline`, les autres affichent le tableau sans fondu.
- Vu au passage, non modifié : en local, juste après une construction, la première visite d'un club inexistant affiche bien la page 404, mais avec le statut 200 ; les visites suivantes répondent 404.

### Lot 13 : design « Grand écran »

Demandé par l'utilisateur, qui trouvait le lot 12 trop discret : changer totalement l'interface, en premium. Direction choisie par lui parmi trois maquettes.

**État (2026-12-22) : fait sur la branche `lot-13-grand-ecran`, fusionné dans main le même jour avec l'accord de l'utilisateur (`47f9670`), production vérifiée.**
- Toutes les pages refaites : fond noir, éclairage à la couleur du club, grandes photos détourées, chiffres jusqu'à 112 px, une seule police (Mona Sans), barre de navigation en haut sur ordinateur. Règles : `docs/step0-report.md`, section 3.
- Retiré : le bandeau des matchs de la journée (écussons) en haut de chaque page sur ordinateur ; les mêmes matchs restent sur l'accueil et sur Fixtures. Toutes les autres fonctions et données sont là. Moteur, données, API, workflows et tests non modifiés ; aucune dépendance ajoutée. La police vient de `next/font`, comme avant.
- Vérifié sur captures à 390 et 1440 px (toutes les pages), à 1024 et 1920 px (accueil, joueur, club), et sans débordement de 320 à 1280 px sur quatorze pages ; joueurs sans photo, noms longs et clubs noirs ou blancs compris. Tests de l'interface : 103 passés, 33 sautés (réservés à l'autre taille d'écran), 0 échec.
- Vu et corrigé pendant le lot : débordement de 10 px à 320 px sur les pages qui demandent l'ID FPL ; nom posé sur le visage à 1024 px.
- Limites : les grandes photos viennent du site de la Premier League et passent par l'optimiseur d'images de Vercel ; sur le terrain à 375 px, « Thomas-Asante » reste coupé.

### Lot 14 : première page animée

Demandé par l'utilisateur : une première page avec des animations, les logos de la Premier League et de Fantasy, qui présente toutes les fonctionnalités du projet, moderne et luxueuse.

**État (2026-12-22) : fait sur la branche `lot-14-accueil`, fusionné dans main le même jour avec l'accord de l'utilisateur (`a0df026`), production vérifiée.**
- Ouverture : « FPL Edge » sur toute la largeur et, devant, les cinq meilleures projections de la semaine (trois sur téléphone), chacune dans la lumière de son club. Les lumières s'allument des bords vers le centre ; le choix de capitaine en dernier. Moins de deux secondes, texte lisible dès la première image.
- Visite : capitaine, équipe et transferts (My team, Planner), direct et ligues (Live, Leagues), matchs prédits, joueurs, calendrier des clubs, backtest. Les neuf autres pages du menu sont à un clic. Tout est illustré par les données de la semaine, rien n'est inventé.
- Animations liées au défilement : le terrain se redresse, les barres poussent, les affiches glissent, les cases du calendrier se déroulent. En CSS seul ; page fixe et complète si l'appareil demande moins d'animations.
- Logos officiels téléchargés avec l'accord de l'utilisateur (fantasy.premierleague.com et www.premierleague.com), en blanc, sous la mention « An unofficial companion to ». Ce sont des marques déposées : à retirer (`web/src/components/home/opening.tsx`, `Marks`) si le site devient commercial ou si la Premier League le demande.
- Gardé de l'ancien accueil : choix de capitaine et ses trois suivants, « Why? », formulaire de l'ID FPL, prédictions, meilleurs joueurs, « Due a turn », comparaison du backtest. Seul changement de contenu : « Due a turn » ne propose plus un joueur forfait.
- Moteur, données, API et workflows non modifiés ; aucune dépendance ajoutée. Tests ajoutés : `web/tests/home.spec.ts`.
- Tests de l'interface : 111 passés, 33 sautés (réservés à l'autre taille d'écran), 0 échec. Captures relues à 320, 375, 390, 768, 1024, 1440 et 1900 px.
- Trouvé par les tests et corrigé : sur téléphone, une carte qui entrait par la droite élargissait la page (434 px pour un écran de 390) et la barre du bas sortait de l'écran. `.page` coupe maintenant ce qui dépasse, et `checkShown` compare à la largeur de l'écran, plus à `innerWidth`, qui grandit avec la page.
- Mesuré en local sur la version de production : images du premier écran 198 Ko sur ordinateur et 141 Ko sur téléphone (655 et 232 Ko sur l'ancienne page en ligne), décalage de mise en page au chargement 0,0004 et 0.
- Limite : entre 1024 et 1280 px de large, les cinq noms de l'ouverture passent sur deux lignes.

### Lot 15 : carte de partage

Choisi par l'utilisateur parmi cinq suggestions (« La carte de partage ») : quand il envoie le lien du site à ses amis, une image s'affiche au lieu d'un simple texte.

**État (2026-12-22) : fait sur la branche `lot-15-carte-partage`, fusionné dans main le même jour avec l'accord de l'utilisateur (`f1808ec`), production vérifiée.**
- L'image (1200 x 630, JPEG) montre « FPL Edge », le choix de capitaine de la semaine dans la lumière de son club, son nom et ses points projetés. Elle vaut pour toutes les pages ; chaque page garde son titre et sa description.
- Dessinée à la construction du site (`web/src/app/opengraph-image.tsx`) : chaque publication du robot la renouvelle. Son adresse contient la journée et le joueur (`gw17-426`) : une application qui garde les images en mémoire demande donc la nouvelle.
- Si la photo du joueur ne répond pas, la petite photo la remplace, sinon la carte se fait sans photo : la construction du site n'échoue jamais pour cela.
- Poids : 73 Ko. WhatsApp demande moins de 600 Ko, et des sources conseillent moins de 300 Ko ; en PNG, sans la lumière, elle en faisait 427.
- `sharp` (conversion en JPEG) est maintenant déclaré dans `web/package.json` : il était déjà installé par Next, à la même version. Aucun autre paquet.
- Police : deux versions fixes de Mona Sans (largeur 125, graisse 850 ; largeur 105, graisse 550), latin seulement, tirées des fichiers déjà servis par le site. Licence OFL ; le nom « Mona » étant réservé, elles s'appellent « FPL Edge Stage ». Licence et origine sont écrites dans les fichiers.
- Vérifié sur huit cas : noms les plus longs, accents, clubs clairs, sombres et sans couleur, gardien, joueur sans photo. Tous les noms de la saison tiennent sur une ligne. Tests ajoutés : `web/tests/share.spec.ts`. Tests de l'interface : 115 passés, 33 sautés (réservés à l'autre taille d'écran), 0 échec.
- Limite : une application peut garder un ancien aperçu d'un lien déjà envoyé ; les nouveaux messages prennent l'image du moment.

### Lot 16 : date des prévisions

Choisi par l'utilisateur (« La date des prévisions ») : le site ne disait nulle part de quand dataient ses projections. Le robot part avec des heures de retard, et le jour d'une deadline à 11:00 UTC le lecteur ne pouvait pas savoir s'il lisait celles du matin ou de la veille.

**État (2026-12-22) : fait sur la branche `lot-16-date-previsions`, fusionné dans main le même jour avec l'accord de l'utilisateur (`55cc03c`), production vérifiée.**
- Une ligne « Projections updated 3 hours ago » sur l'accueil, Captain, Planner, Scout, Teams, My team, Fixtures (« Predictions »), les fiches joueur et club. Pas sur Live, Leagues ni Backtest, qui montrent autre chose.
- Avertissement « Later team news is not included. » si les projections ont plus de 24 h, ou plus de 6 h quand la deadline est dans moins de 6 h. Règle : `web/src/lib/freshness.ts`.
- L'âge se calcule dans le navigateur, à partir de `generated_at` (`meta.json`) ; sans JavaScript, la page donne la date (heure de Londres, comme les deadlines).
- Limite : quand un passage du robot ne trouve rien de nouveau, il ne publie rien et `generated_at` ne bouge pas. L'âge affiché est donc celui du dernier changement, et peut dépasser celui de la dernière vérification.
- Moteur, données, API et workflow non modifiés ; aucune dépendance ajoutée. Tests ajoutés : `web/tests/freshness.spec.ts` (règle, puis neuf pages avec des projections fraîches et vieilles). Tests de l'interface : 137 passés, 33 sautés (réservés à l'autre taille d'écran), 0 échec. Captures relues de 320 à 1440 px, sans débordement.

### Lot 17 : guide en 3D

Choisi par l'utilisateur après la suggestion d'un petit guide pour ses amis : « je veux que le guide soit profesionnel et en 3D avec les pops ups et les animations ».

**État (2026-12-23) : fait sur la branche `lot-17-guide-3d`, fusionné dans main le même jour avec l'accord de l'utilisateur (`0869262`), production vérifiée.**
- Page `/guide`, en anglais comme le reste du site : la semaine en cinq étapes (équipe, capitaine, transferts, deadline, direct), dans un stade de nuit en 3D que l'on traverse en faisant défiler la page. Les joueurs, points, tirs, adversaires et le compte à rebours sont ceux de la semaine et suivent les publications du robot.
- Quinze mots (FPL ID, xG, chips, mini-league…) accrochés dans le stade : chacun ouvre une fenêtre animée avec une figure faite de vrais chiffres. La liste complète est sous le stade.
- Le stade est dessiné par le navigateur (WebGL2), sans bibliothèque ni fichier téléchargé : `web/src/lib/stadium/`, chargé sur cette page seulement.
- Accès : menu du haut, point d'interrogation dans l'en-tête du téléphone (caché sous 352 px de large, faute de place), menu More, et « New to FPL Edge? » sous le champ de l'ID.
- Trouvé par les tests de GitHub et par l'aperçu, puis corrigé : la 3D ne démarrait pas sans la police Arial (Android, Linux) ; l'image restait floue sur un écran limité à 30 images par seconde ; le menu du haut, avec une onzième entrée, débordait de quelques pixels à 1280 px sous Linux (le compte à rebours y est maintenant abrégé jusqu'à 1440 px).
- Mouvement réduit : vues fixes. Sans WebGL2 ou sans JavaScript : page simple avec les mêmes textes et les mêmes mots.
- Mesures sur l'ordinateur de l'utilisateur : 60 images par seconde, du téléphone (320 px) à l'ordinateur (1440 px). Pas encore essayé sur un vrai téléphone.
- Moteur, données, API et workflow non modifiés ; aucune dépendance ajoutée. Tests ajoutés : `web/tests/guide.spec.ts`. Tests de l'interface : 150 passés, 34 sautés (réservés à l'autre taille d'écran), 0 échec ; ceux du guide passent aussi sans carte graphique, comme sur GitHub.

## Hors du plan

- Estimation du rang en direct : écartée par l'utilisateur le 2026-12-21.
- Traduction en français : écartée par l'utilisateur le 2026-12-21.
- Ligues face à face (H2H) : seules les ligues classiques sont prévues. Les H2H pourront suivre si l'utilisateur le demande.
