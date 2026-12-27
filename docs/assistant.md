# L'assistant « Ask Edge » (lot 20)

Page `/ask` : on pose une question sur son équipe FPL, en français ou en anglais, et le site répond. Rien n'est payant et aucun service d'IA extérieur n'est appelé.

**En maintenance depuis le 2026-12-27, à la demande de l'utilisateur.** La page affiche un avis et « My team » n'y mène plus. Pour rouvrir : mettre `ASK_OPEN` à `true` dans `web/src/lib/assistant/open.ts`. Le modèle, les réponses et leurs tests restent en place.

## Trois parties

1. **Lire la question** (`web/src/lib/assistant/understand.ts`). Dans le navigateur, le code repère les joueurs, les clubs, les prix, les journées et les chips, même avec une faute de frappe, puis les remplace par `xplayer`, `xclub`, `xmoney`, `xnum`. Un nouveau joueur est donc compris sans réentraîner le modèle.
2. **Comprendre de quel type de question il s'agit**. Un petit réseau de neurones, entraîné pour ce site, choisit parmi 26 types (capitaine, transferts, garder ou vendre, comparer, chips, calendrier…). Entrée : mots, paires de mots et groupes de 3 et 4 lettres (4 096 cases). Une couche cachée de 48 neurones. Poids sur 8 bits, 267 ko, chargés seulement par cette page.
3. **Calculer la réponse** (`web/src/lib/assistant/answer.ts`). Les chiffres viennent des prévisions publiées, de l'équipe du lecteur et de l'optimiseur (`/api/optimize`). Le modèle n'écrit aucune phrase et ne produit aucun chiffre : il ne peut pas en inventer.

La question tapée reste sur l'appareil. Seules l'équipe et les réglages partent vers l'optimiseur, comme dans le planner.

## Entraînement

```bash
cd engine
.venv/Scripts/python -m fpl_edge.assistant.train            # entraîne, note et écrit web/src/lib/assistant/model.json
.venv/Scripts/python -m fpl_edge.assistant.train --compare  # ajoute la validation croisée
```

- `questions.py` : les tournures qui fabriquent environ 36 000 exemples, moitié français, moitié anglais, avec des fautes de frappe.
- `practice.tsv` : 104 questions écrites à la main, regardées pendant la mise au point.
- `exam.tsv` : 209 questions écrites à la main, jamais utilisées pour régler le modèle. Un exemple identique à l'une d'elles est retiré de l'entraînement.

Pour lui apprendre une tournure mal comprise : l'ajouter à `questions.py` (pas à `exam.tsv`), relancer l'entraînement, puis les tests. Il faut Node 24.

## Mesures (2026-12-27)

| Mesure | Résultat |
|---|---|
| Examen, 209 questions | 97,1 % comprises |
| Examen, quand il répond sans hésiter (201 questions) | 99,0 % |
| Familles de tournures entièrement retirées de l'entraînement, premier choix | 66,9 % |
| Les mêmes, bonne réponse parmi les trois premières | 85,6 % |

L'examen est optimiste : la même personne a écrit les exemples et l'examen. La validation croisée est pessimiste : elle retire toutes les phrases d'une même construction. Le résultat réel se situe entre les deux.

Sous 80 % de certitude, l'assistant ne répond pas : il propose trois questions proches. Ce seuil vient de la validation croisée. Sur des tournures jamais vues, il fait passer les réponses à côté de 23 % à 9 %. En contrepartie, il redemande dans 40 % de ces cas.

## Limites

- Il ne parle que de FPL et n'a pas de conversation libre.
- Il ne prédit pas les changements de prix.
- Il garde le fil de la dernière question seulement (« et Saka ? », « pourquoi ? », « quelqu'un d'autre ? »).

## Tests

- `web/tests/assistant-logic.spec.ts` : modèle identique dans le navigateur et à l'entraînement, note d'examen, réponses aux 209 questions avec et sans équipe.
- `web/tests/ask-page.spec.ts` : la page, sur téléphone et ordinateur.
- `engine/tests/test_assistant.py` : exemples, examen et modèle publié.
