# Méthodologie

Ce document décrit comment FPL Edge prévoit les points des joueurs, comment ces prévisions sont évaluées, et ce qu'elles ne savent pas faire. Il s'adresse à qui veut vérifier les chiffres du site ou modifier le moteur.

- Les paramètres cités sont ceux du code, dont chaque section donne le fichier (chemins relatifs à `engine/fpl_edge/`).
- Les résultats sont ceux du backtest publié dans `web/data/backtest.json`, calculé le 2026-12-19 sur 156 journées et 62 855 prévisions, sauf mention contraire.
- Le détail des mesures, lot par lot, y compris les pistes écartées, est dans [`phase-2-plan.md`](phase-2-plan.md).

## 1. Principe

Une seule règle traverse tout le moteur : **une prévision pour une journée n'utilise que ce qui était connu avant sa deadline.**

```mermaid
flowchart LR
    D["Données antérieures<br/>à la deadline"] --> T["Modèle d'équipes<br/>Dixon-Coles + cotes"]
    D --> J["Modèles des joueurs<br/>minutes · production · penalties"]
    T --> S["Simulation Monte Carlo<br/>barème FPL complet"]
    J --> S
    S --> P["Points attendus,<br/>écart-type, quantiles,<br/>probabilités de gros score"]
    P --> O["Optimiseur ILP<br/>transferts et chips"]
```

- En production, tous les modèles sont ajustés à la deadline de la journée projetée (`stages.model_cutoff`), pas à l'heure du calcul. L'heure réelle ne sert qu'à l'état de la journée, à la disponibilité des joueurs, à la capture du xP FPL et à l'horodatage.
- Le backtest applique la même coupure à chaque journée passée (`backtest/walkforward.py`).
- Les deux chemins partagent le même code : `stages.fit_models` regroupe les ajustements, `models/simulate.simulate_gw` la simulation.

## 2. Données

| Source | Contenu utilisé |
|---|---|
| API FPL | Joueurs, prix, postes, calendrier, historique par match de la saison en cours, statut et nouvelles des joueurs, ordre des tireurs de penalty, xP officiel (`ep_next`) |
| vaastav/Fantasy-Premier-League | Historique FPL par match des saisons 2022-23 à 2025-26, dont le xP archivé |
| Understat (archive worldfootballR_data) | Tirs avec xG et position, 2022-23 à 2024-25 |
| FotMob | Tirs et statistiques par match depuis 2025-26 |
| football-data.co.uk | Résultats, cotes d'avant-match et de clôture |

Conventions (`models/data.py`) :
- un joueur ou un club est identifié par son `code` FPL, stable d'une saison à l'autre ;
- le xG d'un joueur sur un match est le xG Opta fourni par FPL quand la journée l'a, sinon la somme du xG de ses tirs ; un penalty vaut 0,79 xG ;
- les tirs sont triés dans un ordre explicite (`data.sort_shots`), pour que deux collectes identiques donnent des modèles identiques au bit près.

Corrections appliquées aux données à la lecture, sans modifier les données stockées (détails dans [`data-operations.md`](data-operations.md), section 11) :
- FPL donne 0 titularisation à tous les joueurs des journées 1 à 14 de 2022-23 : ces valeurs deviennent manquantes, et le modèle se rabat sur « 60 minutes ou plus » ;
- le côté domicile ou extérieur des tirs Understat de 2022-23 à 2024-25, que le code lisait mal, est relu correctement ;
- un joueur sans minute cette saison reçoit des lignes à zéro minute à partir de son arrivée au club (`team_join_date`), au lieu d'être pris pour une recrue sans historique.

## 3. Modèle d'équipes

Fichier : `models/dixon_coles.py`.

Les buts attendus de chaque équipe suivent un modèle de Dixon-Coles :

```
log λ_domicile  = μ + avantage_domicile + attaque[domicile] + défense[extérieur]
log λ_extérieur = μ                     + attaque[extérieur] + défense[domicile]
```

Une défense positive concède plus que la moyenne.

| Réglage | Valeur | Rôle |
|---|---|---|
| Cible | 35 % buts réels + 65 % xG | Le xG rend l'ajustement beaucoup moins bruité que les seuls buts |
| Demi-vie | 240 jours | Poids d'un match : 0,5^(âge en jours / 240) |
| Fenêtre | 600 jours | Matchs plus anciens ignorés |
| A priori | écart-type 0,5 sur attaque et défense | Ramène les clubs peu observés vers la moyenne |
| Promus | attaque −0,22, défense +0,22 | A priori d'un club qui n'a pas joué la saison précédente |
| ρ | ajusté sur les scores réels, borné à ±0,2 | Corrige la fréquence des petits scores (0-0, 1-0, 0-1, 1-1) ; −0,05 avec 30 matchs ou moins |

La vraisemblance est une Poisson pondérée, minimisée par L-BFGS avec gradient exact. La matrice des scores va jusqu'à 10 buts par équipe. Elle donne les probabilités de victoire, de nul, de clean sheet et de plus de 2,5 buts.

Ce réglage (0,35, 240 jours, 0,5) a été réévalué au lot 1.1 : aucune autre combinaison testée ne faisait mieux.

### Buts projetés par équipe

Avant le match, la page d'accueil et la page des rencontres affichent **les buts projetés par équipe** à deux décimales. Les champs `xg_home` et `xg_away` correspondent aux moyennes λ à domicile et à l'extérieur, après prise en compte des cotes lorsqu'elles sont disponibles. La carte conserve les probabilités de victoire, de nul et de clean sheet. Les scores en direct et les résultats finaux proviennent de FPL.

### Ancien affichage du score exact (lot 7, 2026-12-21)

Le moteur conserve les champs `score`, `p_score`, `pick` et `top` dans les données publiées. Seul `pick` sert encore à mettre en avant l'issue la plus probable sur la carte.

Fonction : `dixon_coles.score_pick`.

- Le score exact le plus probable de toute la matrice est presque toujours 1–1, même quand une équipe est nettement favorite. Le 1–1 est le score le plus fréquent, et ρ négatif (−0,115 au 2026-12-20) le renforce encore. Le 2026-12-20, il était affiché pour 54 des 60 matchs des six journées suivantes.
- Le score retenu dans le champ `score` est **le score le plus probable du résultat le plus probable** :
  - on prend l'issue la plus probable (victoire à domicile, nul, victoire à l'extérieur) ;
  - puis le score le plus probable parmi ceux de cette issue.
- Les trois scores exacts les plus probables de toute la matrice sont publiés avec leur probabilité (`top`).
- Mesure sur les 1 560 matchs du walk-forward local (2022-23 à 2026-27, backtest du 2026-12-07) :
  - les buts attendus de chaque match sont retrouvés à partir des probabilités qu'il a publiées (victoire, nul, défaite, clean sheets), avec un écart nul ;
  - le score présenté jusque-là donnait le bon résultat dans 39,6 % des matchs, le score exact dans 11,6 %, et il affichait 1–1 dans 63 % des matchs (24 % de nuls en réalité) ;
  - la nouvelle règle donne le bon résultat dans 53,2 % des matchs et le score exact dans 9,0 % ;
  - avec les xG arrondis, on obtient 47,7 % et 10,2 % ;
  - avec un barème courant de pronostics (3 points pour le score exact, 1 point pour le bon résultat seulement), 0,71 point par match contre 0,63 jusque-là.
- Revers : cette règle choisit rarement un nul, parce que le nul est rarement l'issue la plus probable. Afficher un nul quand les deux victoires sont à moins de 3 points de pourcentage l'une de l'autre ferait tomber le bon résultat à 52,2 %.
- Les probabilités publiées (victoire, nul, défaite, clean sheet, plus de 2,5 buts) ne changent pas.

### Cotes des bookmakers

Fichier : `models/market.py`.

Quand un match a des cotes d'avant-match, ses buts attendus mélangent ceux des cotes et ceux du modèle :

```
log λ = w · log λ_cotes + (1 − w) · log λ_Dixon-Coles,   w = 0,7
```

- **Cotes utilisées.** football-data relève ses cotes d'avant-match le vendredi après-midi pour le week-end et le mardi après-midi pour la semaine, donc avant la deadline FPL. Les cotes de clôture, fixées au coup d'envoi, ne servent que de point de comparaison au backtest.
- **Conversion.** Les cotes sont traduites en buts attendus des deux équipes sous le même modèle de score (Poisson et ρ), par moindres carrés sur P(victoire domicile), P(victoire extérieur) et P(plus de 2,5 buts). Un ajustement trop éloigné des cotes est rejeté comme donnée douteuse.
- **Choix du poids sans regarder l'avenir.** `choose_weight` prend, sur une grille de 0 à 1 par pas de 0,1, le poids qui prédit le mieux les scores exacts des matchs terminés. Le backtest le choisit pour chaque saison sur les seules saisons précédentes : 2022-23 tourne sans cotes, puis le choix donne 0,7 pour chaque saison suivante. La production utilise cette même valeur.
- **Effet sur les joueurs.** Seuls les buts attendus du match changent. La base de l'équipe, contre laquelle se mesure la part de chaque joueur, reste celle de Dixon-Coles : des cotes qui attendent plus de buts d'une équipe augmentent ses joueurs en proportion.

## 4. Minutes

Fichier : `models/players.py`.

Le temps de jeu pèse lourd dans l'erreur : connaître les minutes réelles ramènerait l'erreur moyenne du backtest de 1,666 à 1,280 point (mesure du lot 1.3), et au lot 1.1 le biais d'ensemble venait d'abord des minutes (points d'apparition −0,13, clean sheets −0,09). L'essentiel de ce qui reste tient à des choix d'entraîneur que rien n'annonce avant la deadline.

### Titularisation

P(titulaire) vient d'un modèle logistique sur les 15 derniers matchs de l'équipe du joueur (`start_probability`, coefficients `START_COEF`) :

| Variable | Définition | Coefficient |
|---|---|---:|
| Constante | | −0,168 |
| Taux rapide | taux de titularisation, décroissance 0,5 par match, lissé (+0,3 titularisation, +1 match), en logit | 0,196 |
| Taux lent | idem, décroissance 0,9 | 0,450 |
| Dernier match | titulaire au match précédent | 0,856 |
| Série d'absences | matchs consécutifs les plus récents sans une minute, jusqu'à 5 | −0,636 |
| Prix | (prix − 4) / 5, borné à [0 ; 1,5] | 0,194 |
| Historique | part des 15 matchs où le joueur figure (une recrue en a peu) | 0,110 |
| Gardien | | 0,497 |

Ajusté sur 2022-23 à 2024-25 (40 538 joueurs-journées), vérifié sur 2025-26 et 2026-27 (19 996), que le modèle n'avait jamais vus : log-loss 0,461 (0,520 pour l'ancienne moyenne pondérée), 53,1 % de titulaires prévus pour 53,1 % observés.

### Le reste du temps de jeu

Sur les 10 derniers matchs de l'équipe, pondérés par 0,78 par match d'ancienneté :
- P(60 minutes ou plus | titulaire) = (somme pondérée des titularisations de 60 minutes ou plus + 4 × 0,92) / (titularisations pondérées + 4) ;
- P(entrée en jeu | remplaçant) = (entrées pondérées + 1 × 0,35) / (matchs non titulaires pondérés + 1) ;
- pour les titulaires, la fraction du match jouée est bornée à [0,67 ; 1] si le joueur atteint 60 minutes et à [0,10 ; 0,66] sinon ;
- pour les entrées de moins de 60 minutes, la durée moyenne pondérée du joueur est bornée entre 1 et 59 minutes, avec 18 minutes par défaut.

Les entrées de 60 minutes ou plus sont rares. On estime leur fréquence parmi les entrées en jeu et leur durée moyenne par poste, sur les 450 jours précédant la deadline, en utilisant uniquement les matchs où le statut de titulaire est renseigné. Sans entrée observée au poste, la probabilité est fixée à zéro. Une entrée longue compte dans la probabilité d’entrer en jeu et ne modifie ni le taux de 60 minutes des titulaires ni la durée moyenne des entrées courtes.

### Disponibilité (production seulement)

La disponibilité FPL multiplie P(titulaire) et P(entrée) pour chacune des 6 journées (`availability`) :
- `a` (disponible) : 1 ; `u` (parti du club) : 0 ;
- `d` (incertain) : la chance de jouer annoncée par FPL, puis +0,25 par journée ;
- avec une date de retour dans la nouvelle (« expected back 3 Jan ») : 0,9 dès la journée de retour ; avant, au plus 0,25 pour la prochaine journée et 0 pour les suivantes ;
- blessé ou absent sans date : la chance annoncée, puis 0,25, 0,45, 0,60, 0,70 et 0,75 sur les journées suivantes ;
- suspendu sans date : la chance annoncée, puis 0,75.

### Retour de blessure ou de suspension (production seulement)

Le terme « série d'absences » lit une absence comme une mise à l'écart. Pour un titulaire blessé, c'est faux : une fois annoncé disponible, il gardait 2 à 4 % de chances d'être titulaire. Depuis le lot 1.3 (`explained_absences`, `RETURN_FACTOR`) :
- quand le statut FPL explique la série en cours, ses matchs sortent de l'historique du modèle des minutes ;
- P(titulaire) est multipliée par un facteur de reprise selon la longueur de la série : 0,90 (1 match), 0,74 (2 ou 3), 0,58 (4 ou 5), 0,51 (6 et plus).

La série est expliquée quand le joueur est :
- incertain (`d`) ;
- blessé, suspendu ou indisponible avec une date de retour (`i`, `s`, `n`) ;
- de nouveau disponible (`a`, nouvelle effacée), si l'alerte a été levée après son dernier match.

Un joueur disponible avant son dernier match et qui n'a pas joué a été laissé de côté : rien n'est expliqué.

Les facteurs sont ajustés sur le premier match de retour de 1 506 titulaires (au moins 6 titularisations sur 10 avant la série) de 2022-23 à 2024-25, et vérifiés sur 664 retours de 2025-26 et 2026-27 : 57 % ont été titulaires, l'ancien modèle en prévoyait 26 % (log-loss 1,02), le nouveau 60 % (0,63). Dès le deuxième match de retour, l'historique complet redevient meilleur : la correction ne vaut que tant que le joueur n'a pas rejoué.

## 5. Production des joueurs

Fichier : `models/players.py`.

### Taux par 90 minutes

Pour chaque joueur : npxG, xA, cartons jaunes, arrêts (gardiens) et contributions défensives par 90 minutes.

- Pondération : demi-vie de 200 jours, fenêtre de 450 jours.
- Rétrécissement vers un a priori poste × prix : taux = (n90 × taux observé + k × a priori) / (n90 + k), où n90 est le nombre pondéré de « 90 minutes » joués.
- L'a priori est une régression linéaire du taux sur le prix, par poste, sur les joueurs qui ont au moins 5 « 90 minutes » (poids plafonné à 30).
- Force k de l'a priori : 5 pour le npxG, le xA et les contributions défensives, 12 pour les cartons, 6 pour les arrêts.

### Du xG aux points FPL

Les buts et passes FPL ne suivent pas exactement le xG et le xA Opta. Des facteurs les relient, calculés sur les 730 jours avant la deadline (`league_factors`) :
- buts hors penalty par npxG, et passes FPL par xA, pour la ligue ;
- les mêmes par poste, ramenés vers le facteur de la ligue avec un poids de 20 (en unités de xG ou de xA). FPL crédite environ 2,1 passes par xA aux attaquants, 1,35 aux milieux et 1,1 à 1,3 aux défenseurs ; les défenseurs marquent 0,75 à 0,93 but par npxG.

### Penalties

- Part des penalties de son équipe tirés par le joueur, pondérée dans le temps (demi-vie 200 jours) : ses penalties / (penalties de l'équipe + 1). Seuls comptent ceux tirés pour son club actuel.
- En production, l'ordre officiel FPL s'y ajoute : premier tireur au moins 0,85, deuxième au moins 0,10. La part est plafonnée à 0,95.
- Buts sur penalty attendus par match : part × penalties par match d'équipe dans la ligue × (λ du match / λ moyen de la ligue) × taux de réussite (mesuré au-delà de 20 penalties dans la fenêtre, 0,78 sinon).

## 6. Simulation

Fichier : `models/simulate.py`.

Chaque journée est simulée 20 000 fois en production (2 500 au backtest). Dans chaque tirage :

1. **Score du match**, tiré dans la matrice de Dixon-Coles mélangée aux cotes.
2. **Temps de jeu de chaque joueur** : titulaire ou remplaçant entré, dans les deux cas avec ou sans 60 minutes de jeu, ou absent, selon les probabilités de la section 4. La fraction f du match jouée détermine le seuil de 60 minutes pour les points de présence, la clean sheet et le bonus, quel que soit le statut de titulaire.
3. **Buts et passes**. Chaque but du score simulé est traité séparément.
   - Poids du buteur = f × (npxG90 × facteur du poste × λ du match / base de l'équipe + buts sur penalty attendus). On tire un seul buteur, proportionnellement aux poids des joueurs présents. Si tous les poids sont nuls, le but reste sans attribution.
   - Pour chaque joueur, p est sa probabilité de marquer ce but. Sa part visée des passes est f × xA90 ajusté / λ du match. On la divise par (1 − p) pour tenir compte des seuls buts marqués par un coéquipier. Le buteur est exclu.
   - On tire au plus un passeur. Si la somme des parts restantes dépasse 1, on les ramène proportionnellement à 1. Si elle est inférieure à 1, le reste donne la probabilité d'un but sans passe décisive. Les fractions de match pondèrent les joueurs sans simuler les minutes exactes de leurs entrées et sorties.
4. **Défense** :
   - clean sheet si le joueur a joué au moins 60 minutes et que son équipe n'a encaissé aucun but pendant sa présence sur le terrain ;
   - buts encaissés pendant sa présence ~ Binomiale(buts adverses, f), un point de moins par tranche de 2 pour les gardiens et défenseurs ;
   - arrêts ~ Poisson(arrêts90 × f × λ adverse / base adverse), un point par 3 arrêts ;
   - contributions défensives ~ Binomiale négative (dispersion mesurée par poste), 2 points au seuil (10 pour un défenseur, 12 pour un milieu ou un attaquant), depuis 2025-26 seulement.
5. **Carton jaune** : Bernoulli(cartons90 × f), −1 point.
6. **Bonus**, tiré dans la distribution observée du bonus selon le poste, les buts (0 à 3), les passes (0 à 2), la clean sheet et les 60 minutes. Une case observée moins de 30 fois emprunte la distribution de son poste et de son nombre de buts.

Le barème appliqué est celui de la saison simulée : celui de l'API FPL en production, celui de chaque saison passée au backtest.

Il sort de chaque joueur et de chaque journée : les points attendus (moyenne), l'écart-type, les quantiles 10 à 90 %, P(8 points ou plus), P(10 ou plus), P(15 ou plus), P(2 ou moins), les minutes attendues, P(jouer), P(60 minutes) et la contribution de chaque composante du score.

Sur une journée double, P(60 minutes) donne la probabilité de jouer au moins 60 minutes dans au moins un des deux matchs. Les deux tirages de temps de jeu sont indépendants dans le modèle. Deux apparitions de 45 minutes ne franchissent donc pas ce seuil.

**Reproductibilité.** En production, chaque match et chaque équipe ont leur propre générateur, tiré de (graine 7, saison, journée, domicile, extérieur, équipe) par `numpy.random.SeedSequence` (`MatchSeeds`). Deux calculs sur les mêmes données donnent les mêmes points, à toute heure et dans n'importe quel ordre des matchs. Un changement dans une équipe ne change que ses propres tirages. Le backtest garde un générateur par journée, de graine fixe, pour rester comparable d'une version à l'autre.

## 7. Couches affichées sans entrer dans les projections

### Matchups

Fichier : `models/vulnerability.py`.

- Chaque défense est décrite par la composition du xG qu'elle concède : zone de tir, côté, têtes, coups de pied arrêtés, contres. Le niveau global est déjà dans le modèle d'équipes et n'est pas compté deux fois.
- Le profil de tir d'un attaquant rencontre cette composition. Il en sort un multiplicateur de sa production offensive, borné à [0,80 ; 1,25].
- Le moteur ne l'applique aux projections que si le backtest montre une erreur plus basse sans classement moins bon (`stages._use_matchup`).
- Ce n'est pas le cas aujourd'hui : erreur moyenne 1,698 avec ou sans, Spearman 0,548 dans les deux cas, 5,59 points réels pour le top 10 prévu contre 5,60 sans. Les matchups sont donc montrés à titre indicatif.

### Indice de vulnérabilité (page Scout, lot 10)

Fichiers : `models/vulnerability.py` (`conceded_rates`, `pairing_index`), `stages.vulnerability_rows`, `web/src/lib/vulnerability.ts`. Publié dans `matchups.json`, champ `index`, pour les joueurs de champ qui ont joué cette saison : une ligne par joueur et par match de la prochaine journée.

- **Calcul.** Deux facteurs, 1 = moyenne :
  - `rate`, les buts que l'adversaire concède sur ce terrain à une attaque moyenne : sa note de défense dans le modèle d'équipes, et l'avantage du terrain ;
  - `mult`, le multiplicateur de matchup ci-dessus (style du joueur contre la composition du xG concédé).
- **Échelle.** Le produit est classé parmi toutes les affiches possibles des joueurs du même poste (chaque adversaire, à domicile et à l'extérieur). 90 = plus favorable que 90 % d'entre elles ; 50 = le milieu ; 0 = la plus dure.
- **Pourquoi pas le niveau brut de xG concédé.** `level_index` dépend des adversaires déjà rencontrés et vaut 0 pour un promu en août. Rejoué sur le passé, il explique bien moins bien la production des joueurs que la note de défense (tableau).

Mesure du 2026-12-21, en marche avant : l'indice est recalculé avant chaque journée, de la GW2 de 2023-24 à la GW14 de 2026-27, puis comparé à ce que les joueurs ont produit (npxG + xA). Elle porte sur 26 384 présences d'au moins 30 minutes, contre des équipes dont les tirs sont connus. La production attendue est la moyenne par 90 du joueur, pour les minutes jouées.

| Indice | 0–20 | 20–40 | 40–60 | 60–80 | 80–100 |
|---|---:|---:|---:|---:|---:|
| Production / moyenne du joueur | 0,77 | 0,90 | 1,01 | 1,07 | 1,25 |

Entre les deux extrêmes, le rapport est de 1,63 (intervalle à 90 % : 1,54 à 1,71) ; 1,51 pour les défenseurs, 1,70 pour les milieux, 1,56 pour les attaquants.

| Facteurs | Gain de log-vraisemblance (sans adversaire = 0) |
|---|---:|
| Niveau brut de xG concédé | 3,1 |
| `rate` (note de défense et terrain) | 81,2 |
| `rate` et `mult` | 81,4 |
| `rate` et part du xG concédée au poste | 82,3 |

- Presque tout vient de l'adversaire et du terrain, **que les projections comptent déjà**. L'effet du style n'est pas établi : pente 0,29, intervalle à 90 % de −0,22 à 0,93. L'indice sert donc à lire une affiche, pas à corriger une projection ; la page le dit.
- La part du xG concédée à chaque poste a été essayée et écartée : son effet est réel mais faible (pente 0,27, de 0,10 à 0,44) et le gain est négligeable.
- À un même adversaire et sur un même terrain, les joueurs d'un poste ont des indices proches : c'est attendu, le style ne pèse que quelques pour cent.

Sur le graphe, l'abscisse est la production par 90 du modèle (`npxg90`, plus `xa90` au choix). Les points mis en avant sont dans le premier quart des joueurs affichés pour la production, avec un indice d'au moins 60.

### Valeur cachée (page Scout)

Fichier : `models/hidden_value.py`.

- Les « points de chance » sont les points de buts et de passes au-dessus de ce que les occasions laissaient attendre : points d'un but × (buts hors penalty − npxG × facteur) + 3 × (passes − xA × facteur).
- Sur les 10 derniers matchs, l'écart entre buts et passes réels et attendus est aussi mesuré en écart réduit : (réel − attendu) / √(attendu + 0,3).
- Un joueur régulier (au moins 450 minutes sur ses 10 derniers matchs) est signalé :
  - sous-évalué s'il a perdu au moins 0,7 point de chance par 90 minutes, avec un écart réduit de −1,0 ou moins et un volume d'occasions au moins au 60e centile de son poste ;
  - surévalué s'il a gagné au moins 1,0 point de chance par 90 minutes, avec un écart réduit de +1,2 ou plus et un volume d'occasions au plus au 75e centile.
- La confiance dépend de l'accord des fenêtres de 3, 6 et 10 matchs et de la saison.

Contrôle au backtest, sur les 3 journées qui suivent le signal, contre les réguliers non signalés (tout le monde revient vers sa moyenne : un signal doit faire mieux que cela) :

| Groupe | Cas | Points par match joué, 6 derniers | 3 journées suivantes | Variation |
|---|---:|---:|---:|---:|
| Non signalés | 33 882 | 3,11 | 2,98 | −0,13 |
| Sous-évalués | 1 537 | 2,67 | 3,26 | +0,58 |
| Surévalués | 1 488 | 4,50 | 3,34 | −1,16 |

## 8. Optimiseur et chips

Fichier : `optimize/ilp.py` (copie synchronisée dans `web/api/_ilp.py`, testée contre le moteur).

- **Programme linéaire en nombres entiers** (PuLP et HiGHS) sur 1 à 6 journées. Il gère l'effectif de 15 par poste, 3 joueurs par club au plus, une formation valide, le budget avec les prix de revente, les transferts gratuits mis de côté, les hits, une chip par semaine, le Wildcard, la Free Hit, le Bench Boost et le Triple Captain.
- **Réglages de l'utilisateur** : joueurs gardés ou exclus, argent à garder en banque, plafonds de hits par semaine et sur le plan.
- **Option « Prefer steady scorers »** : le plan maximise les points attendus moins 0,5 × l'écart-type simulé de chaque joueur. Les points affichés restent des points attendus. Cet écart-type est calibré : sur 35 483 prévisions du backtest (2024-25 à 2026-27, lot 2.2), 2,49 prévu pour 2,57 observé, et prévu et observé concordent dans chaque décile.
- **Optimalité prouvée** : chaque plan donne `proven_gap`, l'écart maximal prouvé avec le meilleur plan possible. Le site l'affiche quand la limite de temps arrête la recherche.
- **Calendrier des chips** :
  - chaque calendrier candidat respecte les règles FPL : une chip par semaine, pas de Free Hit deux semaines de suite, chips de la première moitié perdues après la GW19 ;
  - une chip qui expire est jouée dans la fenêtre ; une chip qui peut attendre n'y est placée que sur une double ou une blank ;
  - les meilleurs candidats sont résolus en entier et le meilleur est recommandé. C'est le meilleur des calendriers résolus, pas une preuve sur tous les calendriers.

La vitesse, les formulations écartées et les tests de propriétés sont décrits dans l'en-tête de `ilp.py` et dans le plan (lots 2 et 3).

## 9. Évaluation : le backtest walk-forward

Fichiers : `backtest/walkforward.py`, `stages.backtest`.

### Protocole

Pour chaque journée de 2022-23 à 2026-27 (à partir de la GW8 pour la première saison, pour avoir un historique, et de la GW2 ensuite), jusqu'à la dernière journée terminée :
1. la coupure est la deadline de la journée ;
2. le modèle d'équipes, les cotes, les facteurs de ligue, les états des joueurs, les profils de matchup et la valeur cachée sont recalculés à partir des seules données antérieures ;
3. l'univers évalué est celui des joueurs qui ont joué au moins une minute sur leurs 5 derniers matchs avant la deadline ;
4. la journée est simulée (2 500 tirages, graine fixe), puis comparée aux points réels.

**Temps de jeu.** Jusqu’à 2024-25 inclus, chaque journée réajuste la régression logistique sur les journées antérieures terminées avant sa deadline. Chaque exemple correspond à un joueur actif avec un seul match et une titularisation renseignée. Ses variables sont calculées à la deadline de cet exemple. Les taux de 60 minutes ou plus chez les titulaires et d’entrée en jeu chez les remplaçants sont estimés sur le même historique, avec un lissage de Jeffreys et un poids d’un match. Avant les premières données de titularisation, le modèle utilise le taux lent de la section 4 avec le seuil de 60 minutes comme approximation et deux taux initiaux de 50 %. À partir de 2025-26, le backtest utilise les paramètres publiés du modèle de production. Les résultats publiés avant ce changement incluent des saisons ayant servi à ajuster ces paramètres.

Une journée dont un match est encore à jouer est exclue des exemples d’entraînement et de la référence xP archivée. Les saisons sont rejouées en ordre chronologique pour le choix du poids des cotes. Un résultat intermédiaire est recalculé si ce poids change.

Les statuts FPL de chaque journée passée ne sont pas archivés. Le backtest ne connaît donc ni les blessures annoncées, ni la disponibilité, ni la correction des retours : il mesure le modèle sans les nouvelles d'avant-match.

### Méthodes comparées

| Méthode | Définition |
|---|---|
| FPL Edge | Le moteur complet |
| FPL Edge + matchups | Le même avec les multiplicateurs de matchup |
| xP officiel FPL | Le dernier xP publié avant la journée (section 10) |
| Forme récente | Moyenne des points sur les 4 derniers matchs de l'équipe |
| xG seul | xG et xA récents par 90 × minutes récentes + points d'apparition, sans adversaire ni modèle des minutes |

### Mesures

- Par journée : erreur absolue moyenne (MAE), RMSE, biais (prévu − réel), corrélation de rang de Spearman, points réels des 10 joueurs les mieux classés, recouvrement des 20 premiers prévus et réels.
- Sur l'ensemble : MAE, RMSE et biais portent sur toutes les prévisions (chaque journée pèse son nombre de joueurs) ; Spearman, top 10 et top 20 sont des moyennes par journée.
- **Sous-ensemble comparable** : les joueurs que FPL jugeait disponibles avant la deadline (xP > 0), sur les 110 journées où le xP FPL d'avant-match existe. C'est là que se fait la comparaison avec FPL, à conditions égales.
- **Comparaison appariée** : part des journées où FPL Edge fait mieux qu'une autre méthode.
- **Fiabilité de P(8 points ou plus)** : prévisions groupées en 8 classes, fréquence observée dans chacune, et score de Brier.
- **Capitaine** : points doublés du joueur le mieux classé, face au capitaine le plus choisi (saison en cours) ou au milieu ou attaquant le plus sélectionné (saisons passées).
- **Équipes** : log-loss et Brier du résultat 1X2, face aux cotes d'avant-match et de clôture, et fiabilité des clean sheets.

### Garde-fou

Le backtest est recalculé automatiquement tous les 28 jours (`python -m fpl_edge backtest-due`). Le nouveau résultat est comparé au publié, journée par journée, sur les journées communes (`snapshots.backtest_guard`) : au-delà de +0,02 point d'erreur moyenne, il est refusé. Le publié reste la référence, et le passage du robot échoue après avoir publié les projections du jour. Un changement voulu s'accepte après examen (`accept_backtest` dans le workflow, `export --force-backtest` en local).

## 10. Le xP officiel de FPL et sa fuite d'information

Le xP de FPL est la référence naturelle. Mais **le xP archivé contient le résultat de la journée qu'il est censé prévoir.**

L'archive (vaastav) relève le xP d'une journée n après cette journée, et la fenêtre de forme sur laquelle FPL le calcule contient déjà les points de la journée n. La preuve se mesure (`walkforward.xp_leak_check`) : on corrèle le xP archivé de la journée n avec la moyenne des points sur 4 journées, en faisant glisser la fenêtre.

| Saison | Fenêtre finissant en n − 1 | Finissant en n | Finissant en n + 1 |
|---|---:|---:|---:|
| 2022-23 | 0,762 | **0,886** | 0,825 |
| 2023-24 | 0,786 | **0,905** | 0,837 |
| 2024-25 | 0,813 | **0,923** | 0,856 |
| 2025-26 | 0,777 | **0,923** | 0,873 |

Une prévision honnête ne peut connaître que les journées jusqu'à n − 1. Le pic en n montre que l'archive connaît la journée n.

Conséquences dans le moteur :
- **Saisons archivées** : la référence FPL est le dernier xP publié avant la journée (en général celui de la journée précédente), ramené à un match puis multiplié par le nombre de matchs de la journée. C'est une approximation de ce que FPL affichait à la deadline.
- **Saison en cours** : le moteur relève lui-même `ep_next` avant chaque deadline et le versionne dans `engine/reference/fpl_ep/` (`reference.py`). Une capture faite à la deadline ou après est refusée. Pour une même journée, la dernière capture d'avant la deadline l'emporte. Aucune entrée n'est jamais supprimée.
- **Le xP archivé** reste affiché sur la page Backtest pour la transparence, à part et jamais classé. Avec la fuite, il « bat » tout le monde : erreur 1,48 et Spearman 0,69 sur le sous-ensemble comparable.

## 11. Résultats publiés

Backtest du 2026-12-19 : 5 saisons, 156 journées, 62 855 prévisions, cotes pondérées à 0,7 dès 2023-24.

**Sous-ensemble comparable au xP FPL** (110 journées, 36 566 prévisions) :

| Méthode | MAE | RMSE | Spearman | Biais | Points réels du top 10 |
|---|---:|---:|---:|---:|---:|
| **FPL Edge** | **1,826** | **2,742** | **0,487** | −0,104 | **5,80** |
| xG seul | 1,871 | 2,853 | 0,392 | −0,248 | 5,21 |
| Forme récente | 2,053 | 3,028 | 0,390 | +0,084 | 4,88 |
| xP officiel FPL | 2,107 | 3,089 | 0,365 | +0,133 | 4,86 |

Sur ces 110 journées, FPL Edge a une erreur plus basse que le xP FPL et que la forme récente à chaque journée, et un meilleur classement 98 % et 99 % des journées. Face au xG seul, son classement est meilleur chaque journée, son erreur 75 % des journées (83 sur 110).

**Toutes les prévisions** (156 journées) :

| Méthode | MAE | RMSE | Spearman | Biais | Points réels du top 10 |
|---|---:|---:|---:|---:|---:|
| **FPL Edge** | **1,698** | **2,593** | **0,548** | −0,059 | **5,60** |
| xG seul | 1,791 | 2,718 | 0,431 | −0,133 | 5,04 |
| Forme récente | 1,895 | 2,879 | 0,448 | +0,058 | 4,68 |

Le README reprend le premier tableau, arrondi à deux décimales pour l'erreur.

**Fiabilité de P(8 points ou plus)** (Brier 0,057) :

| Prévu | 0,9 % | 3,4 % | 7,2 % | 12,1 % | 17,1 % | 23,7 % | 34,2 % | 46,7 % |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Observé | 0,9 % | 3,7 % | 7,9 % | 12,9 % | 18,1 % | 25,9 % | 38,2 % | 46,8 % |
| Prévisions | 17 875 | 16 813 | 16 105 | 7 049 | 2 801 | 1 544 | 429 | 220 |

Six classes sur huit sont à 2 points ou moins de l'observé. Les classes de 23,7 % et 34,2 % sous-estiment de 2,2 et 4,0 points.

**Équipes** (1 570 matchs, log-loss du résultat 1X2, plus bas = mieux) : FPL Edge 0,976 ; Dixon-Coles seul 0,982 ; cotes d'avant-match 0,974 ; cotes de clôture 0,970 ; fréquences de base 1,070.

**Capitaine** (156 journées, points doublés) : 2 444 points, contre 2 040 pour le capitaine le plus choisi ou le joueur le plus sélectionné, et 5 540 pour le meilleur choix possible après coup.

## 12. Limites

- **Joueurs chers.** Les joueurs de 7 M£ et plus restent sous-estimés d'environ 0,4 à 0,6 point par match : finition au-dessus du xG, passes au-dessus du xA, bonus. Des multiplicateurs individuels ont été essayés au lot 1.1, sans gain hors échantillon.
- **Grands favoris.** Le modèle d'équipes reste un peu trop confiant pour eux : au-delà de 2,1 buts attendus, 2,45 prévus pour 2,30 marqués (backtest du lot 1.2) ; la classe des clean sheets prévues à 53 % en moyenne se réalise à 38,5 % (52 cas). Le mélange avec les cotes ne corrige pas ce point.
- **Cotes.** Elles ne sont publiées que pour la prochaine journée ; au-delà, le modèle d'équipes travaille seul. Elles sont relevées le vendredi après-midi pour le week-end et le mardi après-midi pour la semaine. Le robot passe trois fois par jour, à 01:17, 06:17 et 17:17 UTC, souvent avec plusieurs heures de retard. Le passage du soir reprend les cotes du vendredi après-midi avant une deadline du samedi matin. Pour une deadline du mardi soir, en revanche, le passage du matin précède les cotes de l'après-midi, et celui du soir peut arriver après la deadline s'il part en retard : une journée de semaine peut encore être calculée sans ses cotes. Le journal du passage indique combien de matchs à venir en ont (`bookmaker odds blended into N of M`).
- **Effet des cotes sur les joueurs.** Le mélange rend les probabilités de match plus justes, mais ne change pas l'erreur moyenne des joueurs (écart +0,0002 point sur les 124 journées qui ont des cotes, mesure du lot 1.2).
- **Nouvelles d'avant-match.** Le backtest ne les voit pas : la disponibilité et la correction des retours de blessure ne sont pas mesurées sur le passé. Les facteurs de reprise sont mesurés sur des joueurs qui ont joué leur premier match de retour, donc un peu généreux pour un joueur laissé sur le banc. Les absences de plus de 20 matchs sont trop rares pour un réglage à part.
- **Événements non simulés.** Cartons rouges, buts contre son camp, penalties manqués et penalties arrêtés ne sont pas tirés. Ils comptent peu en moyenne mais existent dans les points réels.
- **Mesure d'erreur.** Les points FPL sont très asymétriques (beaucoup de 0 à 2, quelques gros scores). L'erreur absolue moyenne est minimale pour la médiane, pas pour la moyenne : elle favorise une prévision plus basse que la moyenne. Le moteur vise la moyenne, dont l'optimiseur et le choix du capitaine ont besoin. Retirer le biais au lot 1.1 a fait monter le MAE de 0,017 point, alors que l'erreur à décalage optimal a baissé (1,585 contre 1,622).
- **Référence FPL des saisons archivées.** C'est une approximation de l'affichage d'avant-match (section 10), pas un relevé.
- **Calendrier des chips.** La recommandation est le meilleur des calendriers résolus en entier, pas une preuve sur tous les calendriers. Une chip qui peut attendre une double gameweek au-delà de six journées est jugée sur une valeur que les projections ne voient pas.

## 13. Reproduire les mesures

Depuis `engine/`, venv activé :

```bash
python -m pytest -q             # tests du moteur, dont la reproductibilité des tirages
python -m fpl_edge backtest     # walk-forward complet (15 à 25 min), à partir du store local
```

- Le backtest lit le store (`engine/data/`), qu'un premier `fetch` doit avoir rempli.
- Pour ne toucher à aucune donnée réelle, faites pointer `FPL_EDGE_DATA`, `FPL_EDGE_OUT` et `FPL_EDGE_REFERENCE` vers une copie (voir [`data-operations.md`](data-operations.md)).
- Même code et mêmes données donnent les mêmes chiffres : les graines sont fixes, et une copie locale a reproduit le backtest du robot à 0,0000 près au lot 1.5.

## 14. Points en direct (lot 8)

Fichiers : `web/src/lib/live.ts` (règles, sans dépendance), `web/src/lib/live-view.ts` (assemblage), route `/api/live/[id]`. Tests : `web/tests/live-logic.spec.ts`.

Sources, toutes publiques et lues au moment de la demande : `event/{gw}/live/` (points et minutes de chaque joueur, avec le détail de FPL), `fixtures/?event={gw}` (état des matchs, scores, BPS et bonus attribués), `entry/{id}/event/{gw}/picks/` (composition, chip, hits, rangs) et `bootstrap-static/` (journée en cours, postes, clubs).

- **Points d'un joueur** : les points de FPL, plus le **bonus provisoire** des matchs où FPL ne l'a pas encore ajouté. Le calcul attend 20 minutes de jeu, conformément aux [règles FPL](https://fantasy.premierleague.com/help/new), pour éviter d’attribuer trois points aux nombreux joueurs à égalité au coup d’envoi. FPL l'ajoute de lui-même en cours de match (vu le 2026-12-21, entre la 18e et la 26e minute). C'est le détail des points qui dit si c'est fait, et non la liste « bonus » des matchs : les deux réponses sont lues séparément et peuvent avoir quelques dizaines de secondes d'écart, ce qui compterait le bonus deux fois, ou pas du tout (corrigé au lot 9). Ce bonus est tiré des BPS avec les règles d'égalité de FPL : à égalité, les joueurs reçoivent la récompense la plus haute et la suivante saute (deux premiers ex aequo : 3, 3, puis 1 ; deux deuxièmes ex aequo : 3, 2, 2, puis personne). Vérifié sur les 9 matchs terminés de la GW16 : le calcul donne exactement le bonus attribué par FPL.
- **État d'un joueur** : tous les matchs de son club sont finis (au sens provisoire de FPL), l'un est en cours, l'un reste à jouer, ou son club ne joue pas.
- **Remplacements automatiques**, appliqués dès que leur issue est certaine :
  - un titulaire est **certain de ne pas jouer** quand tous les matchs de son club sont finis (ou qu'il n'en a pas) et qu'il n'a pas joué une minute ;
  - il est remplacé, dans l'ordre de la feuille de match, par le premier remplaçant, dans l'ordre du banc, qui a joué et garde une formation valide (1 gardien, au moins 3 défenseurs, 2 milieux, 1 attaquant). Le gardien ne peut être remplacé que par le gardien remplaçant ;
  - un remplaçant qui n'a pas encore joué mais le peut encore bloque la file : le remplacement attend (« pending »), comme FPL attendrait la fin de la journée ;
  - Bench Boost : les quinze comptent, sans remplacement.
- **Capitaine** : ses points comptent double, triple avec Triple Captain. S'il est certain de ne pas jouer, le vice-capitaine prend le brassard, sauf s'il est lui aussi certain de ne pas jouer.
- **Total de la journée** : la somme des joueurs qui comptent, multiplicateurs compris ; le net retire les hits. **Total de la saison** : le total de FPL, dont on remplace la journée de FPL par la nôtre (la journée de FPL est brute, son total est net des hits). Vérifié sur l'historique de trois équipes avec hits.
- **Rangs officiels**. Live et My Team lisent `summary_overall_rank` et `summary_event_rank` dans le résumé FPL de l'équipe (`entry/{id}/`). Les rangs de la composition peuvent dater de plusieurs jours. L'heure affichée indique quand le serveur a lu le résumé. FPL décide du moment du recalcul. Les points provisoires ne servent pas à estimer un rang.
- Lors d'un changement de journée, Live attend que la journée du résumé corresponde à celle des matchs avant d'afficher le rang de la journée. Un rang absent reste en attente. Dans un même onglet, les deux pages conservent le dernier relevé reçu pour cette équipe. Les anciennes journées gardent leurs rangs historiques.
- Contrôle sur la GW16 (équipe en tête du classement général, 2026-12-21) : 80 points. C'est le chiffre actuel du résumé de l'équipe sur FPL ; la composition renvoyée par FPL affichait encore 81, avec un point de retard.

### Scores de la journée (page Fixtures, lot 11)

Fichiers : `web/src/lib/gameweek.ts` (règles), route `/api/gameweek`. Tests : `web/tests/gameweek-logic.spec.ts`.

- Buteurs, passeurs et cartons rouges viennent des statistiques de `fixtures/?event={gw}`. Un but contre son camp est rangé du côté qui en profite, avec la mention « own goal ».
- Le bonus est celui de FPL dès qu'il est dans les points des joueurs ; avant, c'est le bonus provisoire ci-dessus, affiché « Bonus so far ».
- La page s'ouvre sur la journée en cours, ou sur la suivante une fois que le robot a enregistré la fin de la journée : le soir du dernier match, on y lit donc encore les scores. FPL a le dernier mot : si une nouvelle journée a commencé depuis le dernier passage du robot, c'est elle qui s'ouvre.
- Contrôle du 2026-12-21, pendant un match : les 10 matchs de la GW16 comparés aux réponses brutes de FPL (scores, buteurs, passeurs, cartons, bonus), aucun écart.

## 15. Mini-ligues en direct (lot 9)

Fichiers : `web/src/lib/league.ts` (règles, sans dépendance), `web/src/lib/league-view.ts` (assemblage), routes `/api/leagues/[entry]` et `/api/league/[id]`. Tests : `web/tests/league-logic.spec.ts`. Les points de chaque équipe suivent exactement les règles de la section 14.

- **Équipes** : la première page du classement de FPL, soit 50 équipes au plus. Si le lecteur joue dans la ligue mais plus bas, sa ligne est ajoutée avec son rang officiel.
- **Total en direct** : total de la saison avant la journée, hits de la journée déduits, plus les points de la journée. Une ligue qui commence après la GW1 ne compte que depuis sa première journée : on retire le total de l'équipe à la fin de la journée précédente.
- **Position en direct** : par total en direct, parmi les équipes affichées ; à égalité, même position. FPL départage les égalités par le nombre de transferts, que nous ne lisons pas. Dans une ligue de plus de 50 équipes, une équipe classée plus loin peut dépasser celles affichées : la page le dit.
- **Possession effective** d'un joueur dans la ligue : la moyenne de son multiplicateur sur les équipes (0 sur le banc, 1 sur le terrain, 2 capitaine, 3 Triple Captain), remplacements et brassard compris. 100 % veut dire un exemplaire par équipe en moyenne.
- **Impact d'un match pour le lecteur** : (son multiplicateur − la possession effective) × les points du joueur dans ce match. Un but de votre joueur ne rapporte rien si toute la ligue l'a. La somme sur tous les joueurs et tous les matchs est exactement l'écart entre les points du lecteur, avant hits, et la moyenne de la ligue.
- L'API de FPL ne donne pas l'heure des événements : ils sont rangés par match.
- Une équipe dont la composition n'a pas pu être lue garde les chiffres officiels de FPL, et ne compte pas dans la moyenne.

Contrôle du 2026-12-21, pendant Chelsea–Aston Villa : trois vraies ligues (3, 39 et 50 équipes, la dernière commencée en GW6), recomptées à part à partir des réponses brutes de FPL. Points, hits et totaux identiques pour les 92 équipes, dont 19 avec au moins un remplacement automatique ; la somme des impacts retombe sur l'écart à la moyenne.
