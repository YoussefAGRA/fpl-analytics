"""Example questions the assistant learns from, in English and French.

Each line is a pattern: [a|b|] picks one of the choices (an empty one drops the words), @name picks from WORDS.
Players, clubs, money and numbers are already hidden behind xplayer, xclub, xmoney and xnum, as the site does before
it asks the model (web/src/lib/assistant/understand.ts): the model learns kinds of questions, never names, so a
transfer window does not make it out of date.
"""
from __future__ import annotations

import random
import re

WORDS = {
    "wk": "[|||this week|this gameweek|this weekend|for gw xnum|in gw xnum|now|right now|next gameweek|for the next gameweek|before the deadline]",
    "sem": "[|||cette semaine|ce week end|pour cette journee|pour la gw xnum|pour la journee xnum|maintenant|la semaine prochaine|avant la deadline|cette gw]",
    "hey": "[|||||hey|hi|please|ok so|so|quick question|mate|honestly|be honest|help]",
    "sal": "[|||||salut|stp|svp|bon|alors|dis moi|question|franchement|en vrai|frere|aide moi]",
    "pos": "[defender|defenders|midfielder|midfielders|mid|mids|forward|forwards|striker|strikers|goalkeeper|goalkeepers|keeper|keepers|gk|def|attacker|attackers|fwd]",
    "poste": "[defenseur|defenseurs|def|milieu|milieux|milieu de terrain|attaquant|attaquants|avant centre|buteur|buteurs|gardien|gardiens|goal]",
    "chip": "[wildcard|wc|free hit|fh|bench boost|bb|triple captain|tc|3xc]",
    "puce": "[wildcard|wc|joker|free hit|fh|bench boost|bb|triple capitaine|triple captain|tc]",
    "good": "[good|great|decent|solid|nice|smart]",
    "bon": "[bon|bonne|super|excellent|interessant|top]",
    "under": "[under xmoney|for xmoney|below xmoney|less than xmoney|for less than xmoney|with xmoney|up to xmoney|max xmoney|around xmoney|for around xmoney|cheaper than xmoney]",
    "moins": "[a moins de xmoney|pour xmoney|en dessous de xmoney|moins de xmoney|avec xmoney|max xmoney|a xmoney|autour de xmoney|pas plus de xmoney|avec un budget de xmoney]",
    "iwant": "[should i|do i|can i|shall i|would you|do you think i should|is it smart to|is it wise to|i want to|i am thinking of|is it a good idea to|i might|worth it to|time to|when should i]",
    "dois": "[je dois|est ce que je dois|dois je|faut il|il faut|je peux|tu penses que je dois|je veux|j ai envie de|c est une bonne idee de|c est le moment de|je devrais|est ce une bonne idee de|j hesite a|tu ferais bien de]",
}

EN = {
    "captain": """
who [gets|wears|has|takes] the [c|armband|captaincy|captain s armband] @wk
[triple up|tc|double points|the c] on xplayer or [someone else|elsewhere|xplayer] @wk
@hey who [should i|do i|would you|to|shall i|can i] captain @wk
@hey who should [i give the armband to|wear the armband|be my captain|get the armband|be captain] @wk
[best|top|good|safest|safe|strongest|ideal|recommended|your] captain [pick|picks|choice|choices|option|options|candidates|] @wk
@hey [is|would] xplayer [a|be a|the] [good|best|safe|right|risky|] captain [pick|choice|option|] @wk
[should i|can i|do i|would you] captain xplayer @wk
[should i|do i] [give|hand|put] the armband [to|on] xplayer [or xplayer|] @wk
captain xplayer or xplayer @wk
xplayer or xplayer [for captain|for the armband|as captain|captain|armband] @wk
xplayer captain @wk
who is the best captain [between xplayer and xplayer|] @wk
[captain|captaincy|armband] [advice|tips|help|suggestions|poll|thoughts|decision|dilemma] @wk
who [is|are] [the|] [captain|captaincy] favourites @wk
who do you [like|fancy|recommend|suggest|see] [as|for] captain @wk
[and|] who [should be|for] [the|my|] vice captain @wk
which [player|of my players] [has|gives me] the best captaincy [upside|potential|score] @wk
who will score the most in my team as captain
who are you captaining @wk
armband on xplayer @wk
[i am|] captaining xplayer @wk [good idea|thoughts|yes or no|]
[everyone is|people are] captaining xplayer should i [too|go against|]
differential captain @wk
xplayer c xplayer vc
do i need to change my captain @wk""",
    "transfers": """
[do i|should i] [need to|] [change|fix|move|touch] [anything|something|anyone] [in my team|] @wk
[anything|something] [to|i should] [change|fix|improve] [in my team|] @wk
@hey [what|which] transfers [should i|would you|do i|can i|to] make @wk
@hey who should i [transfer|bring] in and [transfer out|sell|take out] @wk
[best|good|recommended|suggested|any|your|top] [transfer|transfers|moves|changes] [for my team|for me|] @wk
[what|which] [changes|moves] should i make [to my team|to my squad|] @wk
[how|what] should i use my [free transfer|free transfers|transfer|ft|xnum free transfers|xnum fts] [on|] @wk
[give|show|make|build] me a [transfer plan|plan|transfer strategy] [for the next xnum gameweeks|for the next weeks|for the coming weeks|]
[plan|optimise|optimize|fix|sort|upgrade|improve|strengthen] my [team|squad|transfers] @wk
[transfer|transfers] [help|advice|tips|ideas|suggestions|plan|recommendations] @wk
[should i|do i|can i|better to] [save|roll|keep|bank|hold|use] my [free transfer|transfer|transfers|ft|fts] @wk
[should i|do i need to] make [a transfer|any transfers|a change|any changes] @wk
i have xnum free [transfer|transfers] what [should i do|now|next|would you do]
i have xmoney in the bank what [should i do|can i do|now]
[who|what] is the best [move|transfer] i can make @wk
what would you change in my team @wk
who should i swap @wk
is my team ok or should i make transfers
one transfer that would help me the most
[run|use] the optimiser [on my team|for me|]
what is the plan @wk""",
    "keep": """
@hey @iwant [sell|drop|bin|ditch|get rid of|ship|remove|dump|offload|move on from|transfer out|take out|lose|kick] xplayer @wk
@hey @iwant [keep|hold|hang on to|stick with|persist with|hold on to] xplayer @wk
[sell|keep|hold|drop|bench or sell] xplayer @wk
[keep or sell|sell or keep|hold or sell|sell or hold|stick or twist on|keep or drop|sell or stay with] xplayer @wk
xplayer [keep or sell|sell or keep|hold or sell|sell|out|stay or go|in or out|still a hold|a keep|a sell]
is xplayer [still|] [a hold|a keep|worth keeping|worth holding|worth his place|good enough|a sell|finished|done|worth the money|worth his price] @wk
is it time to [sell|drop|let go of|part with|say goodbye to|move on from] xplayer @wk
[has|did] xplayer [become|turned into] a [sell|problem]
i am [losing faith in|worried about|fed up with|tired of|annoyed by|done with|frustrated with] xplayer [what should i do|should i sell|sell him|]
xplayer [is|has been] [awful|terrible|bad|useless|poor|disappointing|blanking] [should i sell|sell|do i keep him|what do i do|]
i own xplayer [what do i do with him|should i keep him|is he a sell]
[what|] should i do with xplayer
does xplayer deserve [his|a] [place|spot] in my [team|squad]
can i leave xplayer in my [team|squad]
should xplayer [stay|go|leave|remain] [in my team|in my squad|]""",
    "buy": """
@hey @iwant [buy|get|bring in|sign|add|transfer in|pick|own|take|pick up|jump on|invest in|go for|include|recruit] xplayer @wk
@hey [is|would] xplayer [be|] [worth it|worth buying|worth the price|worth the money|a good buy|a good pick|a good option|a must have|essential|a trap|a good transfer|worth bringing in|worth a punt|good value|overpriced|a good signing] @wk
[buy|get|bring in|add|sign] xplayer @wk
xplayer [in|a buy|yes or no|good pick|good buy|worth it|must have|thoughts|opinion]
do i [need|want|have to have|have to get] xplayer [in my team|in my squad|]
i [do not have|don t have|don t own|am without|am missing] xplayer [should i worry|should i get him|is that bad|]
[how|what] [good|do you think] [is|of|about] xplayer [as a pick|as an fpl asset|for fpl|for my team|]
is it [too late|the right time|a good time|too early] to [buy|get|bring in|jump on] xplayer
should xplayer be in my [team|squad]
xplayer for xmoney [good deal|worth it|yes or no]
[tell me about|your opinion on|thoughts on|what do you think about|your view on|info on] xplayer
i [like|fancy|am tempted by|am looking at|am considering|have my eye on] xplayer [good idea|is he worth it|thoughts|]
can i afford xplayer
who do i sell to [get|buy|afford|bring in] xplayer""",
    "replace": """
i [want to|need to|have to|will] [sell|drop|lose|replace] xplayer [suggestions|ideas|any ideas|recommendations|who then|for who|who for]
xplayer [is going|has to go|must go|out] [suggestions|ideas|who comes in|who instead]
@hey who [should i|can i|do i|would you|to] [replace xplayer with|get for xplayer|bring in for xplayer|buy instead of xplayer|swap xplayer for|get in place of xplayer] [@under|] @wk
[best|good|any|cheap|a good|your|top] [replacement|replacements|alternative|alternatives|substitute|swap|swaps|upgrade] [for|to|on] xplayer [@under|] @wk
xplayer [replacement|replacements|alternative|alternatives|substitutes|upgrade] [@under|]
who is [a better option than|better than|an upgrade on|similar to|like|a cheaper version of] xplayer [@under|]
[i am|i want to be|thinking of|i will be] selling xplayer who [should i get|do i buy|comes in|to get|next] [@under|]
[i am selling|i sold|selling|after selling] xplayer [who should i buy|who do i bring in|any ideas|suggestions|who next|who do you suggest]
xplayer is [injured|out|suspended|hurt|rotated] who [should i get|can replace him|do i buy|to bring in] [@under|]
[find|give|show|suggest] me [a|someone|players|] [replacement for|to replace|instead of|alternative to|cheaper than] xplayer [@under|]
who [comes in|steps in|fits|works] for xplayer
if i [drop|sell|lose|remove] xplayer who [should|do|can|would] i [get|bring in|buy|have|pick]
who [can|could|would] [replace|take the place of|fill in for] xplayer [@under|]
[replace|swap out|change] xplayer [@under|]
who instead of xplayer""",
    "swap": """
@hey @iwant [swap|switch|exchange|change|transfer|replace|trade] xplayer [for|to|with|into] xplayer @wk
@hey @iwant sell xplayer [for|and buy|to buy|to get|and get|and bring in|to fund|to bring in] xplayer @wk
xplayer [to|for|out for|into] xplayer [good move|yes or no|worth it|worth a hit|smart|thoughts|] @wk
xplayer out xplayer in @wk
xplayer in [for|and|] xplayer [out|] @wk
[is|would] xplayer [to|for] xplayer [be|] [a good move|worth it|a good transfer|sideways|an upgrade|a downgrade|smart] @wk
[is it|] worth [swapping|switching|changing|moving|going from] xplayer [for|to] xplayer @wk
[move|go|moving|going|switching|upgrade|upgrading|downgrade|downgrading] from xplayer to xplayer
[upgrade|downgrade|move|switch|change] xplayer to xplayer
[sell|drop|ditch|bin] xplayer [buy|get|bring in|for] xplayer
replacing xplayer with xplayer [good idea|yes or no|]
bring in xplayer for xplayer
[thinking of|considering|planning on|about to do] xplayer to xplayer
get rid of xplayer to get xplayer""",
    "compare": """
@hey xplayer or xplayer @wk
xplayer [vs|v|versus|or|against] xplayer [who is better|who wins|] @wk
[who|which one] is [better|the better pick|the better option|the better buy|best|stronger|safer] xplayer or xplayer @wk
[who|which one|which] [should i|would you|do you|to] [pick|choose|prefer|buy|get|take|go for|own] xplayer or xplayer @wk
[compare|comparison|difference between|pick between|choose between|decide between] xplayer [and|or|with|to|vs] xplayer
[better|best] between xplayer and xplayer
xplayer xplayer or xplayer [which one|who is best|]
is xplayer better than xplayer
[stuck|torn|cannot decide] between xplayer and xplayer
between xplayer and xplayer [who|which one] [do you prefer|should i get|is better|]
i can get xplayer or xplayer [who|which|help]
who scores more [points|] xplayer or xplayer
rank xplayer xplayer and xplayer
one of xplayer or xplayer""",
    "best": """
@hey [best|top|good|great|strong|cheap|cheapest|budget|premium|must have] @pos [@under|] [to buy|to own|to pick|to have|available|in the game|] @wk
@hey [who|which @pos] [is|are] the best [@pos|players|picks|options] [@under|] @wk
[which|what] @pos should i [get|buy|pick|own|look at|target|go for|sign] [@under|] @wk
[top xnum|best xnum|top] [@pos|players|picks] [@under|] @wk
[best|top|good|cheap] [player|players|options|picks|enablers|value picks] [@under|] @wk
[best|top|good|which|any good] xclub [player|players|@pos|assets|picks|options] [to buy|to own|to get|should i get|worth buying|]
who should i [buy|get|own|pick] from xclub [@under|]
who [will|is going to|could|should] [score the most points|be the top scorer|do well|get the most points|have a big week] @wk
[give|show|find|recommend|suggest] me [a|some|the best|a good|a cheap|] [@pos|player|players] [@under|from xclub|] @wk
i [need|want|am looking for|am after] a [good|cheap|new|solid|] @pos [@under|] @wk
i have xmoney [for|to spend on] a @pos
[best|top] [value|bargains|bargain|cheap players|budget options] @wk
who [should|can] i get [with|for] xmoney
who are the [best|must have|essential|highest scoring|top projected|most expected] players [@under|] @wk
[good|best] [fourth|third|fifth|second|first] @pos [@under|]
any [good|cheap|decent] @pos [out there|@under|]
[players|@pos] to watch @wk
[double|triple] up on xclub [who|which players]
which player should i buy @wk""",
    "diff": """
@hey [any|good|best|some|top|great|cheap|give me|suggest|show me|find me] [differential|differentials|low ownership picks|low owned players|under the radar picks|hidden gems|punts|gambles|sleepers|unknown players|maverick picks] [@under|] @wk
[who|which] [is|are] [a|the best|a good|the|] [differential|differentials|punt|under the radar pick|hidden gem|sleeper] [@under|] @wk
[differential|punt|low owned] @pos [@under|] @wk
[players|someone|a player|@pos] [nobody|no one|few people|not many] [owns|has|own|have|is talking about]
[players|someone|a @pos] [under|below|with less than|with under] xnum [percent|] ownership
[who|which player] could [give me an edge|help me climb|make me gain rank|surprise]
i need to [take a risk|gamble|catch up|climb|be different] [who|ideas|] @wk
[who|which players] [is|are] [underrated|overlooked|undervalued|flying under the radar] @wk
[underrated|overlooked|undervalued|unpopular] [players|picks|@pos] @wk
[a|] differential [from|for|in] [xclub|midfield|attack|defence]""",
    "chips": """
@hey [when|which week|what gameweek] [should i|to|is best to|do i|would you] [use|play|activate] [my|the|a] @chip
@hey [should i|do i|can i|is it time to|would you|is it worth] [use|play|activate|playing|using|save|keep|burn] [my|the|a] @chip @wk
@chip @wk
@chip [now or later|good idea|yes or no|when|strategy|advice|timing|this week or wait]
[best|good|right|perfect] [time|week|gameweek|moment] [for|to play|to use] [my|the|a|] @chip
is [this|this week|gw xnum|it] [a|the|] [good|right|best] [week|time|moment|] [for|to play] [my|the|a|] @chip
[chip|chips] [strategy|advice|plan|help|timing|tips] @wk
[which|what] [chip|chips] [should i use|should i play|do i have left|are best|to use|do i play] [first|next|] @wk
how [should i|do i|to] use my [chips|chip|remaining chips|last chips|two chips]
i [still|] have my @chip [left|] [when should i use it|what do i do|]
@chip or @chip @wk
wildcarding @wk [good idea|yes or no|]
bench boosting @wk
triple captain xplayer @wk""",
    "fixtures": """
@hey [who|which team|which teams|which club|which clubs] [has|have|got] [the|] [best|easiest|good|easy|nice|kindest|worst|hardest|toughest] [fixtures|schedule|run|matches|games|upcoming fixtures|fixture run]
[xclub|xplayer] [fixtures|next fixtures|schedule|next games|upcoming games|next match|next opponent|matches|next xnum games|run|calendar]
[who|what teams|which teams] [do|does|are|is] [xclub|xplayer] [play|playing|face|facing|up against] [next|@wk|]
[when|where] [do|does] [xclub|xplayer] play [next|]
[show|give] me [the|] [xclub|xplayer|] [fixtures|schedule|upcoming matches|fixture list]
[are|is] [xclub|xplayer] [fixtures|schedule] [good|easy|hard|bad]
how [are|good are|hard are|easy are] [the|] [xclub|xplayer] [fixtures|games]
[any|are there any|when is the next|is there a] [double|blank] [gameweek|gameweeks|week] [soon|coming|]
[fixture|fixtures] [difficulty|ticker|swing|swings|run|list] [@wk|]
[best|easiest|good] [fixtures|games|matches] [@wk|over the next xnum weeks]
which [clubs|teams] should i target [for fixtures|based on their games|]
who plays twice [@wk|]
does [xclub|xplayer] have [a double|a blank|good fixtures|easy games]""",
    "playing": """
@hey [is|will] xplayer [playing|play|start|starting|be fit|available|be available|in the lineup|get minutes|be rested|be rotated|be benched] @wk
is xplayer [injured|fit|hurt|suspended|out|available|a doubt|ok|back|nailed|nailed on|a rotation risk|banned|still injured] @wk
xplayer [injury|injured|news|injury news|fitness|status|update|injury update|minutes|back|start|nailed|suspended]
[any|latest|what is the] [news|injury news|update|team news] [on|about|for] xplayer
[when|how long until] [is|will] xplayer [back|return|be back|out|be fit]
what [happened|is wrong] [to|with] xplayer
[how likely is|what are the chances of|what is the probability of|chance of] xplayer [to start|starting|playing|to play|getting minutes|playing 90]
does xplayer [start|play] [every week|every game|@wk|]
[how many|expected] minutes [will|for|does] xplayer [play|get|]
[who|which players|which of my players] [is|are] [injured|suspended|a doubt|out|flagged|doubtful|unavailable] [in my team|in my squad|@wk|]
[injury|injuries|team] [news|list|update|updates|] @wk
[any|do i have] [injuries|injured players|flagged players|suspensions] [in my team|in my squad|]
can i [trust|rely on|count on] xplayer to [play|start]
did xplayer get [injured|a red card|sent off]""",
    "points": """
@hey how many points [will|can|could|should|does|is] xplayer [get|score|have|make|bring|expected to get] @wk
[expected|projected|predicted|estimated] [points|score|return|returns] [for|of] xplayer @wk
xplayer [points|expected points|projection|prediction|forecast|xp|predicted points|projected points|score] @wk
[what|how much] [will|do you expect|do you predict|do you project|is the projection|is the forecast] [for|from|of|] xplayer [score|] @wk
[will|can|could] xplayer [haul|blank|return|score|score a goal|get an assist|get a clean sheet|get double digits|get 10 points] @wk
[chances|chance|odds|probability|likelihood] [of|that] xplayer [hauling|blanking|scoring|returning|scores|getting 10 points|haul|return] @wk
how [well|much] will xplayer [do|score] @wk
[predict|project|forecast|estimate] [the points|the score|] [for|of|] xplayer @wk
how many [goals|assists] will xplayer [get|score|have] @wk
what is xplayer going to [do|score|get] @wk
how many points will my team [score|get|make] @wk""",
    "lineup": """
xplayer or xplayer [on the pitch|on the field|in my team this week|from the start] @wk
[set up|organise|arrange|line up] my [team|players|eleven] @wk
@hey who [should i|do i|would you|to] [start|bench|play|leave out|put on the bench] @wk
[pick|choose|set|show|give me|build|select|sort] my [lineup|line up|team|starting xi|starting 11|xi|best xi|starting lineup|bench] @wk
[best|optimal|strongest|ideal|recommended] [lineup|line up|starting xi|xi|formation|starting 11|bench order] [for me|from my squad|] @wk
[should i|do i|can i|would you] [start|bench|play] xplayer @wk
[should i|do i|would you] [start|bench|play] xplayer or xplayer @wk
[start|bench|play] xplayer or xplayer @wk
who starts xplayer or xplayer @wk
xplayer or xplayer [on the bench|to start|on my bench|in my starting xi|in the lineup|to bench] @wk
[what|which] formation should i [play|use] @wk
which [xnum|] players [should i start|should be on my bench|go on the bench] @wk
[who|which defender|which of my players] goes [on the bench|to the bench|first on the bench] @wk
bench order @wk
is xplayer [startable|benchable|a start|a bench] @wk
can i [bench|leave out] xplayer @wk
which goalkeeper should i [start|play] @wk
what is my [best|strongest] [team|xi|eleven|lineup] @wk
[is my lineup|is my team] [ok|right|set] @wk""",
    "hit": """
@hey [should i|do i|can i|is it worth|worth|would you|is it smart to] [take|taking|paying for|pay for|do] a [hit|minus xnum|minus four|xhit|point hit|xnum point hit] [@wk|for xplayer|to get xplayer|]
[is|would] a [hit|xhit|minus four|xnum point hit|points hit] [be|] [worth it|worth|a good idea|too much|crazy|justified|ok] @wk
xhit [worth it|yes or no|good idea|or not|@wk|for xplayer|]
[take|taking] [a|the|] [hit|xhit|minus xnum] [or not|or wait|yes or no|or roll|@wk|]
[how many|any] hits should i take @wk
[should i|do i] [pay|spend|lose] xnum points [for|on] [a transfer|another transfer|an extra transfer|more transfers|xplayer]
[two|three|extra|xnum] transfers for a [hit|xhit]
when is a hit worth it
is xplayer worth [a hit|a xhit|xnum points|the hit]""",
    "rate": """
@hey [rate|review|analyse|analyze|check|judge|assess|grade|evaluate|score|look at|roast] my [team|squad|side] @wk
[how|is] [good is|strong is|bad is|does] my [team|squad] [look|doing|good|strong|any good|ok|] [for the next weeks|]
what [do you think of|do you make of|is wrong with|are the problems with|can be better in] my [team|squad]
[where|what] [is|are] my [weak spots|weaknesses|weak points|weakest position|weak links|weakest link|problems|biggest issue|strengths]
who [is|are] [my|the] [worst|weakest|best|strongest|least useful] [player|players|link] [in my team|in my squad|]
who is [dragging me down|holding me back|letting me down|dead weight|useless] [in my team|]
[my team|my squad] [rating|thoughts|review|opinion|analysis|yes or no]
[is my team|is my squad] [balanced|good enough|competitive|well built|bad|in trouble]
[give|] [me|] [an honest|a|your] opinion on my [team|squad]
how [far|close] is my team [from|to] the best [team|squad]
[thoughts|feedback|comments] on my [team|squad]
rmt""",
    "deadline": """
@hey [when|what time] is the [deadline|next deadline|fpl deadline|transfer deadline|gw deadline|gameweek deadline] [@wk|]
[deadline|next deadline|deadline time|deadline day] [@wk|]
how [long|much time|many hours|many days] [until|before|to|till|is left until|do i have before] the [deadline|gameweek|next gameweek]
when does [the|] [gameweek|gw xnum|next gameweek|round] [start|begin|lock|close]
[by when|until when|when] [do i have to|must i|should i|can i] [confirm|make|set|do] my [transfers|team|changes|captain]
[time|date] of the [next|] deadline
is it too late to [make transfers|change my team|change my captain]
have i missed the deadline""",
    "trust": """
are you [any good|good|good at this|right|sure of your numbers|often right|serious|smart]
[is this|are these|are your] [thing|site|numbers|tips|predictions] [any good|right|serious|real|solid]
@hey how [does|do] [this|it|the model|your model|the algorithm|the ai|the projections|your predictions] work
how [good|accurate|reliable|precise|trustworthy] [are|is] [you|your predictions|the model|this|your projections|this ai|this site]
[can|should] i [trust|believe|rely on|listen to|follow] [you|this|your predictions|the model|your advice|this ai]
[what|which] data do you use
where [do|does] [your|the] [data|numbers|stats|figures|predictions|projections] come from
how do you [calculate|compute|predict|get|estimate|know] [points|the points|expected points|this|these numbers|that|projections]
[are you|is this] [reliable|accurate|legit|better than the others|better than fpl review|an ai|a real ai|chatgpt|a robot|a bot|human]
[how often|have you ever|when] [are you|were you|been] [wrong|right|correct]
[what|who] are you [based on|trained on|made of|]
who [made|built|created|trained] you
[your|the] [track record|accuracy|success rate|backtest|results|error rate]
do you ever get it wrong
what is [expected points|xp|xg|the model|your method|your method called]""",
    "help": """
[hi|hello|hey|yo|good morning|good evening|hiya|sup|hey there|hi there|good afternoon|hello bot|heya]
[hi|hello|hey] [how are you|what s up|assistant|edge|you there|]
[what can you do|what do you do|what can i ask|what can i ask you|what are you for|what do you know|what else can you do]
[help|help me|i need help|can you help me|can you help|how can you help me|how can you help]
[how|what] [do i use this|does this work|do i ask|should i ask|questions can you answer|do i do here|is this]
[give me|show me|any] [examples|example questions|ideas of questions|options|a menu|the menu]
[i am new|i am a beginner|new to fpl|first time here] [help|where do i start|]
start
menu
what are your features""",
    "why": """
[why|but why|and why|why that|why this|why is that|why so|why him|why not|really why|how so|how come|says who]
[explain|explain that|explain why|explain this|please explain|can you explain|explain more|elaborate|more details|details please|tell me more|go on|more info]
[what|] [is the|are the|your] [reason|reasons|reasoning|logic|explanation|argument] [for that|behind this|behind that|]
[why|how] [do you say that|did you pick him|did you choose him|do you think so|do you recommend that|do you know that]
[give|show] me [the|your] [reasons|reasoning|numbers|details|arguments|stats|evidence|why]
[are you sure|you sure|sure about that|how sure are you|are you certain|really]
what is that based on
why [xplayer|not xplayer|xplayer and not xplayer|xplayer over xplayer|do you like xplayer]
[prove it|convince me|based on what|i do not understand|i don t get it|what do you mean]""",
    "same": """
[what|how] about xplayer [then|instead|] [@wk|]
[and|or|ok and|same for|same with|now|then] xplayer [then|instead|too|]
[and|] [for|with] xplayer [then|instead|]
[what if it|and if it] [was|were|is] xplayer
what about [@under|xclub|@pos|gw xnum|next week|the next gameweek|the other one|a cheaper one]
[and|] [@under|for xclub|for @pos|in gw xnum|for gw xnum]
[same thing|same question|same] [for|with|but for|but with] [xplayer|xclub|@pos|gw xnum]
xplayer instead
[try|now do|do] xplayer
[any others|anyone else|another one|someone else|other options|next one|give me another|who else]""",
    "live": """
@hey [how many|what] points [do i have|have i got|did i get|did i score|does my team have] [right now|now|so far|this gameweek|this week|last week|today|]
[what|where] is my [rank|overall rank|score|live score|total|gameweek rank|ranking|current score|position|live rank]
my [rank|points|score|live points|live score|total points|overall rank|live rank|ranking] [now|right now|today|so far|]
how [am i|is my team|are my players|did i|did my team] [doing|do|getting on|performing] [live|today|right now|this gameweek|last gameweek|so far]
[live|current] [points|score|scores|rank|table]
[am i|did i] [going up|climb|going down|rising|drop|dropping|up or down|get a red arrow|winning my league|gaining rank]
[who|which of my players] [scored|has scored|has points|has played|got bonus] [today|so far|already|last night|for me|]
[how did|how is] xplayer [do|doing] [today|last week|live|in his last game|so far]
[who is|] [winning|leading|top of] my [mini|] league
[my|] [mini|] league [standings|table|position|rank]
bonus points [today|live|now|]
how many points did [xplayer|i] [get|score] [last week|today|yesterday|last game]""",
    "price": """
@hey [is|will] xplayer [going to|about to|] [rise|fall|drop|go up|go down|increase|change price] [tonight|in price|soon|this week|tomorrow|]
xplayer price [change|rise|fall|drop|prediction|]
[price|prices] [changes|rises|falls|drops|predictions|movers] [tonight|this week|tomorrow|today|]
how [much is|much does|expensive is|much would] xplayer [cost|cost me|]
what is [the price of|the cost of|the value of] xplayer
[who|which players] [is|are|will be] [rising|falling|going up|dropping|most bought|most sold|most transferred in|most transferred out|trending|being bought|being sold|popular] [tonight|this week|now|]
[most|top] [transferred in|transferred out|bought|sold|popular|owned|selected] [players|] [this week|]
[how many|what percentage of] [managers|people|teams] [own|have|bought|sold|are buying|are selling] xplayer
[ownership|owned|popularity] [of|for] xplayer
xplayer [ownership|value|cost|transfers in]
who is everyone [buying|selling|bringing in]
[should i|do i have to] [move|buy|transfer] early [before a price change|to beat the price rise]""",
    "match": """
@hey who [will|is going to|is gonna|should] win xclub [vs|v|against|or|and|] xclub
xclub [vs|v|versus|against] xclub [prediction|score|who wins|result|tip|odds|]
[predict|prediction for|predicted score of|score prediction for|forecast] [the|] xclub [match|game|vs xclub|against xclub|]
[will|can|could] xclub [win|beat xclub|lose|draw|score|win their match|win at home|concede|keep a clean sheet|get a clean sheet] [@wk|]
[clean sheet|win|goal] [odds|chances|probability|chance|probabilities] [for|of|] [xclub|@wk]
[who|which team|which defence] [has the best chance of|will keep|is most likely to keep|is likeliest to get] a clean sheet [@wk|]
how many goals [will|in|for|between] [xclub|the xclub game|xclub score|xclub concede|xclub and xclub]
what [will be|is] the score [of|between|in] [xclub and xclub|xclub vs xclub|the xclub game]
[who|which team] will score the most goals [@wk|]
[best|safest] [clean sheet|win|bet] [@wk|]
match predictions [@wk|]
[scores|results] [prediction|predictions] [@wk|]
what are the chances of xclub [winning|losing|scoring|a win]""",
    "thanks": """
[thanks|thank you|thx|ty|cheers|ta|many thanks|thanks a lot|thank you so much|thanks bro] [mate|man|edge|for the help|a lot|]
[great|perfect|awesome|nice|cool|brilliant|good|amazing|excellent|love it|nice one|good stuff|well done|good job] [thanks|answer|advice|bot|]
[ok|okay|alright|got it|understood|noted|fair enough|makes sense|sounds good|will do|good to know] [thanks|cool|]
[bye|goodbye|see you|good night|see you later]
that [is|was] [helpful|useful|great|what i needed]
you are [great|the best|helpful|good]""",
    "other": """
how [do i|to|can i] [cook|boil|fry|make|draw|paint] [xplayer|rice|eggs|soup|coffee|a pizza]
[can you|could you|please] [sing|dance|cook|draw|drive|swim|order food|book a table|find me a job]
what is the [weather|temperature|time|date] [in london|in paris|today|tomorrow|outside|]
[write|make|compose|create] [me|] [a|an|some] [poem|song|story|email|essay|letter|joke|code|picture|image|cv]
[tell|give] me [a joke|a story|a fun fact|a recipe|a riddle|some advice on love]
[who|what] is the [president|king|prime minister|capital|population|currency] of [france|spain|england|america|morocco|the world]
[how|where] [do i|can i|to] [cook|bake|fix|repair|clean|buy|learn|lose|invest|book] [pasta|a cake|my car|my computer|a house|python|weight|money|a flight|a hotel|my phone|an egg]
[write|fix|debug|explain|run] [my|this|some|a] [code|python code|javascript|sql query|program|bug|script|function]
who won the [world cup|champions league|euros|ballon d or|league|election|super bowl|oscar] [in xnum|last year|]
[what|who] do you think [about|of] [politics|religion|war|love|music|the news|the government|life]
[do you|are you] [have feelings|love me|alive|married|happy|sad|like music|like pizza|sleep|dream|eat]
[best|good|cheap] [restaurant|movie|film|phone|laptop|hotel|car|book|song|series|game|shoes] [in town|to watch|to buy|this year|near me|]
what is [xnum plus xnum|xnum times xnum|the square root of xnum|the meaning of life|bitcoin|a black hole|love|gravity]
[translate|spell|define|pronounce] [this|this word|this sentence|hello] [in french|in spanish|to english|]
[help me with|do] my [homework|maths|exam|job interview|taxes|relationship]
[play|open|call|send|turn on|set|stop] [some music|a video|my mum|a message|the light|an alarm|a timer]
[nba|tennis|cricket|basketball|formula 1|rugby|golf|boxing] [scores|results|news|tips|who will win]
[la liga|serie a|bundesliga|ligue 1|champions league|real madrid|barcelona|psg] [results|news|who wins|table]
i am [bored|hungry|tired|sad|sick|in love|happy]
[what|which] [colour|animal|food|country|number] [is best|do you like|should i pick|is it]
[lorem ipsum|asdf|blah blah|test test|qwerty|aaa|xyz]
who is [xplayer wife|the richest man|your father|einstein|taylor swift|the best singer]
[how old|how tall] is [xplayer|the queen|the eiffel tower]
how [far|big|old|heavy] is [the moon|the sun|paris|the earth|an elephant]
[news|latest news] [today|about politics|about the economy|]""",
}

FR = {
    "captain": """
qui [a|prend|porte|recoit|garde] le [brassard|c|capitanat] @sem
[c est qui|qui est] [le|mon|ton] [capitaine|capi] @sem
@sal [qui|je mets qui|je prends qui|tu mets qui|on met qui] [en|comme|pour] capitaine @sem
@sal qui [mettre|choisir|prendre|nommer|dois je mettre|je dois mettre|tu mettrais|est ce que je mets] [en|comme|pour|en tant que] capitaine @sem
[meilleur|bon|quel|quel est le meilleur|ton|un bon|le meilleur] [capitaine|choix de capitaine|capi|cap] @sem
[a qui|sur qui] [donner|mettre|je donne|je mets|je dois donner] le brassard @sem
xplayer [capitaine|en capitaine|capi|cap|en capi] @sem [bonne idee|oui ou non|]
xplayer ou xplayer [en capitaine|capitaine|pour le brassard|en capi|pour le capitanat|comme capitaine] @sem
[je mets|mettre|je peux mettre|est ce que je mets|dois je mettre] xplayer [en capitaine|capitaine|capi] @sem
[je donne|donner|mettre|je mets] le brassard a xplayer [ou xplayer|] @sem
[conseil|conseils|aide|avis|choix|idee|probleme] [de|pour le|pour mon|sur le] [capitaine|capitanat|brassard] @sem
quel [joueur|capitaine] [me conseilles tu|tu me proposes|tu recommandes|tu choisis|est le plus sur] [comme capitaine|] @sem
[qui|quel] [pour|comme|en|est le meilleur] vice capitaine @sem
qui merite le brassard @sem
[tout le monde|les gens] [met|mettent] xplayer capitaine [je fais pareil|je suis|et moi|]
un capitaine differentiel @sem
qui a le plus gros potentiel [pour le brassard|en capitaine] @sem
je change de capitaine @sem
quel est le capitaine [le plus|qui va] [rentable|marquer le plus de points|safe|sur] @sem
capitaine""",
    "transfers": """
[je dois|dois je|faut il|il faut] [changer|modifier|toucher a|bouger] [quelque chose|un truc|quelqu un|mon equipe] @sem
[quelque chose|un truc|quelqu un] a changer [dans mon equipe|] @sem
@sal [quels|quel] [transferts|transfert|changements|changement] [faire|je dois faire|je fais|dois je faire|tu ferais|me conseilles tu|tu me proposes] @sem
@sal [qui|je dois] [acheter et vendre|faire entrer et sortir|prendre et vendre] @sem
[meilleurs|bons|tes|propose des|donne moi des|conseille moi des|des idees de|idees de|conseils de|une idee de] [transferts|transfert|changements|mouvements] [pour mon equipe|pour moi|] @sem
[comment|je fais quoi avec|que faire de|utiliser] [mon transfert gratuit|mes transferts gratuits|mes transferts|mes xnum transferts|mon transfert|mes ft] @sem
[fais|donne|propose|montre|prepare] moi un [plan de transferts|plan|programme|plan de transfert] [pour les xnum prochaines journees|pour les prochaines semaines|sur xnum semaines|]
[ameliore|optimise|corrige|renforce|arrange|change] mon [equipe|effectif] @sem
[comment|que faire pour] [ameliorer|optimiser|renforcer|booster] mon [equipe|effectif] @sem
[je garde|garder|economiser|je reporte|je conserve|reporter|utiliser] mon transfert [gratuit|] [ou je l utilise|ou pas|@sem|]
[je dois|faut il|dois je|est ce que je dois|j ai besoin de] [faire un transfert|faire des transferts|changer quelque chose|changer quelqu un|bouger] @sem
j ai xnum [transferts|transfert|ft] [gratuits|gratuit|] [je fais quoi|que faire|qu est ce que je fais|tu ferais quoi]
j ai xmoney en banque [je fais quoi|que faire|tu ferais quoi]
[quel est|c est quoi] le meilleur [transfert|mouvement|changement] [que je peux faire|possible|pour moi|] @sem
que changerais tu [dans mon equipe|] @sem
qui je change @sem
[lance|utilise] l optimiseur [sur mon equipe|]
mon equipe a besoin de quoi
[transferts|transfert] @sem""",
    "keep": """
@sal @dois [vendre|garder|virer|jeter|lacher|me separer de|me debarrasser de|sortir|conserver|enlever|degager|abandonner] xplayer @sem
[je vends|vendre|je garde|garder|je vire|je sors|je lache|je conserve] xplayer @sem [ou pas|oui ou non|ou je garde|]
xplayer [je le garde|je le vends|je le vire|je le sors|a vendre|a garder|je garde ou je vends|on garde ou on vend|dehors|je fais quoi|j en fais quoi] [ou pas|oui ou non|@sem|]
[garder ou vendre|vendre ou garder|je garde ou je vends|je vends ou je garde] xplayer @sem
[est il temps de|c est l heure de|le moment de|temps de] [vendre|lacher|virer|sortir|dire au revoir a] xplayer
xplayer [merite t il|merite] [sa place|une place|encore sa place|de rester] [dans mon equipe|]
xplayer [vaut il encore le coup|vaut encore le coup|est encore bon|est fini|est nul|me decoit|ne marque plus|m enerve|est mauvais] [je le vends|je fais quoi|on le garde|je le garde|]
[que faire de|je fais quoi de|je fais quoi avec|qu est ce que je fais de] xplayer [@sem|]
j ai xplayer [je le garde|je le vends|j en fais quoi|je dois le vendre] [ou pas|]
je [perds patience avec|n en peux plus de|suis decu par|doute de|suis inquiet pour] xplayer [je le vends|]
xplayer [doit rester|doit partir|peut rester] [dans mon equipe|]
est ce que xplayer [reste|sort|part|doit partir]""",
    "buy": """
@sal @dois [acheter|prendre|recruter|faire venir|faire entrer|ajouter|signer|investir sur|craquer pour|miser sur|integrer] xplayer @sem
[j achete|acheter|je prends|prendre|je recrute|je fais venir|je fais entrer|j ajoute|on prend] xplayer @sem [ou pas|oui ou non|]
xplayer [vaut le coup|vaut il le coup|ca vaut le coup|bonne idee|bon choix|bon achat|bonne affaire|vaut son prix|indispensable|trop cher|un bon joueur|bonne recrue|t en penses quoi|tu en penses quoi|oui ou non] @sem
[est ce que|] xplayer [est un bon choix|est un bon achat|est indispensable|est un piege|vaut son prix|est interessant|est rentable|est une bonne option|serait un bon renfort] @sem
[tu penses quoi|que penses tu|t en penses quoi|ton avis|quel est ton avis|avis|un avis] [de|sur] xplayer [pour fpl|pour mon equipe|@sem|]
[il me faut|j ai besoin de|je dois avoir|faut il avoir|on doit avoir] xplayer [dans mon equipe|absolument|]
je [n ai pas|suis sans] xplayer [c est grave|je dois le prendre|je le prends|]
[c est|il est|est il] [trop tard|le bon moment|trop tot] pour [acheter|prendre] xplayer
[parle moi de|presente moi|dis moi tout sur|infos sur] xplayer
je [pense a|suis tente par|regarde|veux] xplayer [bonne idee|ca vaut le coup|t en penses quoi|]
xplayer a xmoney [bonne affaire|ca vaut le coup|]
[qui je vends|qui vendre|qui sortir] pour [avoir|prendre|acheter|faire venir] xplayer
j ai les moyens pour xplayer
[acheter|recruter] xplayer""",
    "replace": """
je [veux|vais|dois|compte] [vendre|sortir|lacher|remplacer] xplayer [des idees|une idee|des suggestions|tu proposes quoi|pour qui|et prendre qui]
@sal [par qui|avec qui|qui pour|qui prendre pour|qui peut] [remplacer|je remplace|changer|je change] xplayer [@moins|] @sem
[remplacant|remplacants|un remplacant|meilleur remplacant|alternative|alternatives|une alternative|bonne alternative|solution] [pour|a|de] xplayer [@moins|] @sem
[qui|je prends qui|tu prends qui|qui acheter|qui prendre|qui mettre|qui recruter] [a la place de|au lieu de|pour remplacer|en remplacement de] xplayer [@moins|] @sem
[je vends|j ai vendu|apres avoir vendu|je vais vendre|je me separe de] xplayer [je prends qui|qui acheter|qui prendre|tu me conseilles qui|des idees|qui a la place|et je prends qui] [@moins|]
xplayer est [blesse|suspendu|absent|out|sur le banc] [je prends qui|qui a la place|qui le remplace|qui prendre] [@moins|]
[trouve|donne|propose|cherche|conseille] moi [un remplacant|quelqu un|un joueur|une alternative|des remplacants] [pour|a|pour remplacer|a la place de] xplayer [@moins|]
[qui est|un joueur] [mieux que|meilleur que|comme|moins cher que|similaire a] xplayer [@moins|]
[remplacer|remplace|changer] xplayer [@moins|]
si je [vends|sors|lache|vire] xplayer [qui prendre|qui je prends|qui acheter|je mets qui]
quel [joueur|remplacant] [pour|a la place de] xplayer [@moins|]
qui a la place de xplayer
je cherche [un remplacant|quelqu un] pour xplayer [@moins|]""",
    "swap": """
@sal @dois [echanger|remplacer|changer|troquer|transferer|passer de] xplayer [par|contre|pour|a|avec] xplayer @sem
@sal @dois vendre xplayer [pour|pour acheter|et acheter|et prendre|pour prendre|pour avoir|afin de prendre] xplayer @sem
[je remplace|je change|j echange|je vends|je passe de|remplacer|echanger|vendre] xplayer [par|contre|pour|a|et je prends|pour prendre] xplayer @sem [oui ou non|bonne idee|ou pas|]
xplayer [vers|contre|pour|par|a] xplayer [bonne idee|oui ou non|ca vaut le coup|bon transfert|] @sem
xplayer [sort|out|part|dehors] xplayer [entre|in|arrive|rentre] @sem
xplayer [entre|in|arrive] xplayer [sort|out|part] @sem
[ca vaut le coup de|est ce rentable de|interessant de] [vendre|remplacer|changer|passer de] xplayer [pour|par|a|et prendre] xplayer @sem
[prendre|acheter|faire entrer] xplayer [a la place de|pour remplacer|au lieu de] xplayer [bonne idee|ca vaut le coup|]
[sortir|virer|lacher] xplayer [pour|et mettre|et prendre|pour faire entrer] xplayer
[le transfert|le changement|l echange] xplayer [xplayer|contre xplayer|pour xplayer|vers xplayer] [c est bien|bonne idee|vaut le coup|]
je veux [mettre|prendre] xplayer a la place de xplayer""",
    "compare": """
@sal xplayer ou xplayer @sem
xplayer [vs|ou|ou bien|contre|versus] xplayer [qui est le meilleur|tu prends qui|lequel|lequel choisir|] @sem
[qui|lequel|quel joueur] est [le meilleur|mieux|meilleur|le plus rentable|le plus sur|le meilleur choix] [entre|] xplayer [et|ou] xplayer @sem
entre xplayer et xplayer [qui|lequel|tu prends qui|je prends qui|qui choisir|tu preferes qui|] @sem
[qui|lequel] [choisir|prendre|acheter|preferer|tu choisis|tu preferes|dois je prendre] [entre|] xplayer [et|ou] xplayer @sem
[compare|comparer|comparaison|comparaison entre|difference entre|fais une comparaison entre|compare moi] xplayer [et|avec|a|ou] xplayer
[j hesite|hesitation|je suis partage|dilemme] entre xplayer et xplayer
xplayer xplayer ou xplayer [lequel|tu prends qui|]
[tu prefere|tu preferes|tu prends|je prends|on prend] [plutot|] xplayer ou xplayer
xplayer est [meilleur|mieux|plus fort] que xplayer
qui [marque|va marquer|fera] le plus de points xplayer ou xplayer
classe xplayer xplayer et xplayer
[mieux vaut|plutot|vaut mieux] xplayer ou xplayer""",
    "best": """
@sal [meilleur|meilleurs|les meilleurs|un bon|le meilleur|bons|top] @poste [@moins|] [a acheter|a prendre|a avoir|du moment|du jeu|] @sem
@sal [quel|quels|quel est le meilleur|quels sont les meilleurs|qui est le meilleur] @poste [acheter|prendre|choisir|recruter|avoir|] [@moins|] @sem
[top xnum|top|les xnum meilleurs|liste des] [@poste|joueurs|meilleurs joueurs] [@moins|] @sem
[meilleur|meilleurs|bon|bons|les meilleurs|un] [joueur|joueurs|choix|rapport qualite prix|bons plans] [@moins|] @sem
[meilleur|meilleurs|quel|quels|un bon|bons] [joueur|joueurs|@poste] [de|d|a|chez] xclub [prendre|acheter|a prendre|choisir|]
qui [prendre|acheter|choisir|recruter] [a|chez|dans l equipe de|de] xclub [@moins|]
qui [va|pourrait|devrait] [marquer le plus|faire le plus de points|cartonner|exploser|etre le meilleur joueur|faire un gros score] @sem
[donne|montre|trouve|conseille|propose|cherche] moi [un|un bon|des|les meilleurs|un petit] [@poste|joueur|joueurs] [@moins|de xclub|pas cher|] @sem
[il me faut|j ai besoin d|je cherche|je veux] un [bon|nouveau|petit|] @poste [@moins|pas cher|] @sem
j ai xmoney [pour un|a mettre sur un] @poste
[@poste|joueur|joueurs] [pas cher|a petit prix|a petit budget|pas chers|bon marche|economique] [@moins|] @sem
qui [prendre|acheter|avoir] avec xmoney
[les|quels sont les|] joueurs [indispensables|les plus prometteurs|en forme|a suivre|a avoir|les plus rentables|a acheter|incontournables] @sem
quel joueur [acheter|prendre|recruter|tu me conseilles] @sem
[les|] joueurs avec le plus de points [prevus|attendus] @sem
[quatrieme|troisieme|cinquieme|deuxieme] @poste [@moins|]
qui acheter @sem
[un @poste|quelqu un|un joueur] [de|a|chez] xclub""",
    "diff": """
@sal [un|des|un bon|quel|quels|de bons|donne moi un|donne moi des|propose un|les meilleurs|cherche] [differentiel|differentiels|joueur peu possede|joueurs peu possedes|joueur meconnu|joueurs meconnus|joueur surprise|pepite|pepites|outsider|outsiders|pari|coup de poker] [@moins|] @sem
[differentiel|differentiels] [@moins|] @sem
[un|des] @poste [differentiel|differentiels|peu possede|peu possedes|meconnu|sous cote|sous cotes] [@moins|] @sem
[un joueur|des joueurs|quelqu un|un @poste] que [personne n a|personne ne prend|peu de gens ont|les autres n ont pas|personne ne possede]
[un joueur|des joueurs|un @poste] [a moins de|avec moins de|sous les] xnum [pourcent|pour cent|] [de possession|]
qui [peut me faire gagner des places|peut me faire remonter|peut surprendre|pourrait surprendre|est sous cote|est sous estime] @sem
je veux [prendre un risque|tenter un pari|remonter au classement|me demarquer|tenter un coup] @sem
[joueurs|joueur|choix|@poste] [sous cotes|sous estimes|oublies|sous estime|originaux|audacieux] @sem
[un|] differentiel [de|chez|a] xclub
[qui tenter|un pari|un coup a jouer|une surprise] @sem""",
    "chips": """
@sal [quand|quelle semaine|a quelle journee|c est quand le mieux pour] [utiliser|jouer|activer|dois je jouer|je joue|mettre|je dois utiliser] [mon|ma|le|la] @puce
@sal [je joue|jouer|j utilise|utiliser|j active|je garde|garder|je mets|je claque|je lance] [mon|ma|le|la] @puce @sem [ou pas|ou j attends|oui ou non|]
@puce @sem
@puce [maintenant ou plus tard|bonne idee|oui ou non|quand|conseil|strategie|ou j attends]
[le|quel est le|c est le|est ce le] [meilleur|bon] [moment|semaine] [pour|pour jouer|pour utiliser|pour activer] [mon|ma|le|la|un|une|] @puce
[strategie|conseil|conseils|aide|plan] [pour|pour les|de|sur les|sur mes] [chips|mes chips|jokers|bonus] @sem
[quel|quels|quelle] [chip|chips|joker|puce|bonus] [jouer|utiliser|je dois jouer|il me reste|je joue] [en premier|] @sem
[comment|quand] [utiliser|jouer|gerer] [mes|les|ses] [chips|jokers|bonus|puces]
il me reste [mon|ma|le|la] @puce [je fais quoi|quand l utiliser|]
@puce ou @puce @sem
[wildcarder|je wildcard|je bench boost|je free hit|je triple capitaine] @sem [ou pas|bonne idee|]
[c est|est ce] [une|la] bonne semaine pour [le|la|un|une|mon|ma] @puce
triple capitaine sur xplayer @sem""",
    "fixtures": """
@sal [quelle equipe|quelles equipes|quel club|quels clubs|qui] [a|ont] [le|les|un|de] [meilleur calendrier|meilleurs matchs|calendrier facile|matchs faciles|bons matchs|beau calendrier|pire calendrier|calendrier le plus facile|calendrier difficile] [@sem|]
[calendrier|prochains matchs|prochain match|matchs|prochain adversaire|prochains adversaires|programme|les matchs] [de|d|pour] [xclub|xplayer]
[xclub|xplayer] [joue contre qui|affronte qui|joue quand|joue contre qui ensuite|a quel calendrier|a un bon calendrier|prochain match|calendrier|prochains matchs|joue ou] [@sem|]
[contre qui|quand|qui|ou] [joue|affronte|jouent] [xclub|xplayer] [@sem|]
[quel est|c est quoi|montre moi|donne moi|affiche] le [calendrier|programme|prochain match] [de xclub|de xplayer|d xclub|]
[le calendrier|les matchs] de [xclub|xplayer] [est bon|est facile|sont durs|sont faciles|est complique]
[y a t il|il y a|c est quand|a quand|prochaine|prochaines|quand sont] [une|des|les|la|] [double journee|doubles journees|double gameweek|journee blanche|blank|doubles|journees doubles] [bientot|prochaine|]
[difficulte|facilite] des [matchs|calendriers|prochains matchs] [@sem|]
[meilleurs|bons|beaux] calendriers [@sem|pour les prochaines semaines|]
[quelles equipes|quels clubs] [cibler|viser|suivre] [pour le calendrier|selon le calendrier|]
[qui|quelle equipe] joue deux fois [@sem|]
[xclub|xplayer] a [une double journee|un match facile|des matchs faciles|un bon calendrier]""",
    "playing": """
@sal [est ce que|] xplayer [joue|va jouer|va etre titulaire|est titulaire|sera titulaire|est la|sera la|est disponible|va debuter|sera sur le banc|va commencer|est dans le groupe] @sem
xplayer [est blesse|est il blesse|blesse|est suspendu|suspendu|est forfait|forfait|est de retour|est apte|est en forme|incertain|est incertain|est absent|est malade] [@sem|ou pas|]
xplayer [joue|titulaire|blessure|temps de jeu|minutes|infos|nouvelles|remplacant|va t il jouer|joue t il|est il titulaire] [@sem|]
[des|les|quelles sont les|dernieres|une] [nouvelles|infos|news|info] [de|sur|pour] xplayer
[quand|c est quand que|a quand] [revient|reviendra|rejoue|le retour de|est ce que revient] xplayer
[qu est ce qu a|il a quoi|qu est ce qui arrive a] xplayer
[quelles sont les chances|quelle est la probabilite|combien de chances] [que xplayer joue|que xplayer soit titulaire|de voir xplayer jouer|pour xplayer d etre titulaire] [@sem|]
xplayer [joue tous les matchs|est un titulaire indiscutable|tourne beaucoup|risque de tourner|risque la rotation|joue 90 minutes]
combien de minutes [va jouer|joue|pour] xplayer [@sem|]
[qui|quels joueurs|lesquels de mes joueurs] [est|sont] [blesse|blesses|suspendu|suspendus|incertains|absents|indisponibles|forfait] [dans mon equipe|chez moi|@sem|]
[blesses|blessures|les blesses|liste des blesses|les suspendus|infos blessures] [@sem|de mon equipe|]
[j ai|est ce que j ai] des [blesses|suspendus|joueurs absents|joueurs incertains] [dans mon equipe|]
[on peut|je peux] compter sur xplayer [@sem|]""",
    "points": """
@sal combien de points [va faire|va marquer|peut faire|fera|marquera|devrait faire|pour|attendre de|va prendre] xplayer @sem
xplayer [va faire combien de points|va marquer combien|fera combien|combien de points|points prevus|prevision|previsions|projection|points attendus|xp|estimation] @sem
[points prevus|points attendus|prevision|previsions|projection|estimation|pronostic] [de|pour|sur] xplayer @sem
[tu prevois|tu estimes|tu vois|tu attends] combien [de points|] [pour|de] xplayer @sem
xplayer [va marquer|va scorer|peut faire un gros score|va blanker|va faire une passe|va cartonner|va exploser|peut marquer|va faire un clean sheet|va t il marquer] @sem
[quelle est la chance|quelles sont les chances|quelle probabilite|la probabilite|les chances] [que|de|pour] xplayer [marque|fasse plus de 10 points|cartonne|marquer|fasse un gros score|score] @sem
[que va faire|qu est ce que va faire|il va faire quoi] xplayer @sem
combien de [buts|passes|passes decisives] pour xplayer @sem
combien de points [va faire|fera|peut faire] mon equipe @sem
[score|points] de xplayer [prevu|prevus|attendu] @sem""",
    "lineup": """
xplayer ou xplayer [sur le terrain|au coup d envoi|d entree|sur la pelouse|cette semaine dans mon onze] @sem
[organise|range|place|aligne] [mon equipe|mes joueurs|mon onze] @sem
@sal [qui|je mets qui|je dois mettre qui|on met qui] [sur le banc|titulaire|dans le onze|aligner|mettre titulaire|laisser sur le banc|remplacant] @sem
@sal qui [aligner|titulariser|mettre sur le banc|dois je aligner|je titularise|faire jouer|dois je faire jouer|faire debuter] @sem
[fais|donne|montre|choisis|compose|propose|prepare] [moi|] [mon|ma|le meilleur] [equipe type|onze|composition|compo|onze de depart|meilleur onze|11|banc] @sem
[meilleur|meilleure|quel est mon meilleur|quelle est ma meilleure|mon] [onze|compo|composition|equipe type|11|formation] [possible|] @sem
[je titularise|je mets|je fais jouer|j aligne|titulariser|je dois aligner|je mets titulaire] xplayer @sem [ou pas|ou banc|sur le banc|titulaire|]
[je titularise|je mets|je fais jouer|j aligne|qui aligner|qui titulariser] xplayer ou xplayer [titulaire|sur le banc|en titulaire|] @sem
xplayer ou xplayer [sur le banc|titulaire|dans le onze|a aligner|dans mon onze|en titulaire] @sem
xplayer [sur le banc|titulaire|au banc|banc ou titulaire|dans mon onze] @sem [ou pas|]
[quelle|en quelle] formation [jouer|utiliser|je joue|mettre] @sem
[l ordre du|ordre du|mon] banc @sem
quel gardien [aligner|mettre|je mets|titulaire|faire jouer] @sem
[quels|lesquels de mes] joueurs [aligner|mettre sur le banc|laisser sur le banc|faire jouer] @sem
[je peux|est ce que je peux] [benche|bencher|mettre] xplayer [sur le banc|] @sem
[compo|composition|onze] @sem""",
    "hit": """
@sal [je prends|prendre|je fais|faire|je tente|est ce que je prends|dois je prendre|faut il prendre] un [hit|xhit|moins xnum|moins quatre|malus] [@sem|pour xplayer|ou pas|]
un [hit|xhit|moins quatre|malus|moins xnum] [vaut le coup|ca vaut le coup|c est rentable|bonne idee|c est trop|vaut la peine|ou pas] [@sem|]
xhit [ca vaut le coup|bonne idee|oui ou non|ou pas|@sem|pour xplayer|]
[ca vaut le coup|c est rentable|bonne idee|est ce rentable] [de prendre|de faire|de payer|] un [hit|xhit|moins xnum|moins quatre] [@sem|pour xplayer|]
[perdre|depenser|sacrifier|payer] xnum points pour [un transfert|un autre transfert|un transfert supplementaire|deux transferts|xplayer] [ca vaut le coup|bonne idee|]
[combien de|] hits [je peux prendre|prendre|@sem]
[deux|trois|xnum] transferts [avec|pour] un [hit|xhit|malus]
xplayer [vaut|merite] [un hit|un xhit|xnum points]
quand prendre un hit""",
    "rate": """
@sal [note|evalue|analyse|juge|regarde|verifie|critique|donne une note a|fais une analyse de|fais le bilan de] mon [equipe|effectif] @sem
[tu penses quoi|que penses tu|t en penses quoi|qu est ce que tu penses|ton avis|un avis|donne ton avis] [de|sur] mon [equipe|effectif]
mon [equipe|effectif] [est elle bonne|est elle solide|est bonne|est nulle|est solide|vaut quoi|est equilibree|est forte|tu la notes combien|est comment|est ce qu elle est bonne]
[quels sont|c est quoi|ou sont|quelles sont|montre moi|trouve] [mes|les] [points faibles|faiblesses|points forts|problemes|maillons faibles|points a ameliorer] [de mon equipe|]
[qui est|qui sont|c est qui|c est quoi] [mon|mes|le] [pire joueur|pires joueurs|plus mauvais joueur|maillon faible|meilleur joueur|joueurs inutiles|joueur le plus faible] [dans mon equipe|]
qu est ce qui [ne va pas|cloche|manque] [dans mon equipe|a mon equipe|]
[ou est ce que je suis|je suis] [faible|fort|en danger]
quel est le [probleme|point faible|maillon faible] de mon [equipe|effectif]
[est ce que|] j ai une [bonne|belle|mauvaise] equipe
[bilan|analyse|note|avis] [de|sur|] mon equipe
mon equipe est loin de la meilleure equipe [possible|]""",
    "deadline": """
@sal [c est quand|quand est|a quelle heure est|quelle est|c est a quelle heure|a quand] la [deadline|date limite|prochaine deadline|limite|cloture] [@sem|]
[deadline|heure de la deadline|date limite|prochaine deadline|la deadline] [@sem|]
[combien de temps|combien d heures|combien de jours] [il reste|il me reste|reste t il|avant] [avant la deadline|la deadline|pour faire mes transferts|avant la prochaine journee]
quand [commence|debute|demarre|ferme] la [journee|gw xnum|prochaine journee|gameweek]
[jusqu a quand|jusqu a quelle heure|avant quand|quand] [je peux|puis je|dois je|je dois] [faire mes transferts|changer mon equipe|valider mon equipe|changer de capitaine|modifier mon equipe]
[c est trop tard|est il trop tard|il est trop tard] pour [changer|faire un transfert|modifier mon equipe]
j ai rate la deadline""",
    "trust": """
[t es|tu es|es tu] [bon|fort|doue|serieux|intelligent|souvent juste|sur de tes chiffres]
[ce site|ce truc|ton ia] [est fiable|est serieux|marche vraiment|c est du serieux]
@sal comment [tu marches|ca marche|marche le modele|fonctionne le modele|tu fonctionnes|fonctionne ton ia|fonctionnent les previsions|ca fonctionne|marche ton algorithme]
[tu es|es tu|c est|est ce|est ce que c est|tes predictions sont|les previsions sont|ton modele est|est ce que tu es] [fiable|fiables|precis|precises|serieux|bon|sur|juste]
[je peux|on peut|est ce que je peux|puis je|peut on] [te faire confiance|avoir confiance|te croire|croire tes previsions|suivre tes conseils|me fier a toi]
[quelles|quel type de] donnees [tu utilises|utilises tu|sont utilisees]
d ou [viennent|sortent|proviennent] [tes|les|ces] [donnees|chiffres|stats|previsions|statistiques|infos]
comment [tu calcules|calcules tu|tu predis|tu fais pour predire|sont calcules|tu obtiens|tu sais] [les points|ca|les previsions|les points prevus|tout ca|ces chiffres]
[tu es|es tu|c est] [une ia|chatgpt|un robot|une vraie ia|un humain|quoi exactement|un bot]
[tu te trompes|t as deja eu tort|tu as deja eu tort|tu as raison|tu as souvent raison|c est quoi ton taux de reussite|tes resultats]
qui [t a cree|t a fait|t a entraine|es tu|a fait ce site]
[c est quoi|que veut dire|ca veut dire quoi] [les points attendus|xp|xg|ton modele|les points prevus|ta methode]
[ta marge d erreur|ton erreur moyenne|tes performances|ta precision|ton bilan]
pourquoi [te faire confiance|je devrais te croire|je te croirais]""",
    "help": """
[salut|bonjour|bonsoir|coucou|hello|yo|hey|slt|bjr|cc|wesh|salam]
[salut|bonjour|coucou|slt] [ca va|comment ca va|toi|l assistant|la forme|comment vas tu|]
[tu peux faire quoi|que peux tu faire|qu est ce que tu sais faire|tu fais quoi|tu sers a quoi|qu est ce que tu peux faire|a quoi tu sers|tu connais quoi]
[aide|aidez moi|j ai besoin d aide|tu peux m aider|peux tu m aider|besoin d aide|au secours|comment tu peux m aider]
[quelles|quel genre de] questions [je peux poser|puis je poser|tu comprends|poser]
[qu est ce que je peux demander|je peux te demander quoi|je te demande quoi|comment on t utilise|comment t utiliser|ca marche comment ici]
[donne moi|montre moi|t as] [des exemples|des exemples de questions|un exemple|le menu|les options]
[je debute|je suis nouveau|je suis debutant|c est ma premiere fois] [tu peux m aider|par ou commencer|]
[commencer|menu|demarrer]""",
    "why": """
[pourquoi|mais pourquoi|et pourquoi|pourquoi ca|pourquoi lui|pourquoi pas|ah bon pourquoi|comment ca|pk|pq|pourquoi donc]
[explique|explique moi|explique toi|explique pourquoi|explique mieux|tu peux expliquer|peux tu m expliquer|developpe|plus de details|plus d infos|dis m en plus|en detail|precise|vas y explique]
[quelle est la|c est quoi la|quelles sont les|donne moi les|donne les|donne] [raison|raisons|explication|logique|arguments|justification]
pourquoi [tu dis ca|tu penses ca|ce choix|ce joueur|tu me conseilles ca|tu le choisis|tu recommandes ca]
[t es sur|tu es sur|tu es certain|sur de toi|vraiment|serieux|t es sur de toi|ah bon]
[sur quoi|qu est ce que] [tu te bases|ca se base|te fait dire ca|c est base]
pourquoi [xplayer|pas xplayer|xplayer et pas xplayer|xplayer plutot que xplayer|tu aimes xplayer]
[montre|donne] moi [les chiffres|tes chiffres|les stats|les details|les preuves]
[je ne comprends pas|j ai pas compris|je comprends pas|c est a dire|convaincs moi|prouve le]""",
    "same": """
[et|ou|ok et|et alors|et sinon|et pour|et avec] xplayer [alors|sinon|dans ce cas|]
[et si c etait|et si je prends|et si on prenait|et si je mets|qu en est il de|quid de] xplayer
[meme question|meme chose|pareil|la meme] [pour|avec|mais pour|mais avec] [xplayer|xclub|les @poste|la gw xnum]
xplayer [alors|plutot|dans ce cas|sinon]
[et|] [@moins|pour xclub|pour les @poste|pour la gw xnum|chez xclub|en gw xnum]
et [pour la semaine prochaine|la prochaine journee|la semaine d apres|un moins cher|un autre|en @poste|comme @poste]
[un autre|quelqu un d autre|d autres|autre chose|d autres idees|une autre option|qui d autre|encore un|et apres|le suivant]
[essaie avec|fais avec|regarde] xplayer""",
    "live": """
@sal [j ai combien de points|combien de points j ai|combien j ai de points|j ai fait combien|combien de points ai je|mes points|mon score] [la|maintenant|en direct|cette journee|cette semaine|la semaine derniere|pour l instant|aujourd hui|]
[quel est|c est quoi|montre|donne moi] mon [classement|rang|score|total|classement general|rang actuel|total de points|classement live]
mon [classement|rang|score|total] [actuel|en direct|general|live|maintenant|]
[je suis|je suis a] [combien|quelle place|combientieme|quel rang] [au classement|dans la ligue|au general|dans le monde|]
[ou j en suis|j en suis ou|ca donne quoi pour moi|comment va mon equipe|comment se passe ma journee] [en direct|aujourd hui|cette semaine|]
[points|score|classement|scores] en direct
[je gagne|je perds|je monte|je descends|j ai gagne|j ai perdu] [des places|ma ligue|au classement|combien de places]
[qui|lesquels de mes joueurs] [a marque|ont marque|a deja joue|ont joue|a rapporte des points] [pour moi|aujourd hui|cette semaine|hier|]
[qui est|qui] [premier|gagne|en tete|devant] [de|dans|dans] ma [ligue|mini ligue]
[classement|resultats] de ma [ligue|mini ligue]
xplayer a [marque|fait] combien [de points|] [hier|aujourd hui|cette semaine|la semaine derniere|]
[les points bonus|les bonus] [du jour|en direct|aujourd hui|]""",
    "price": """
@sal xplayer va [augmenter|baisser|monter|prendre de la valeur|perdre de la valeur|changer de prix|monter de prix] [ce soir|bientot|demain|cette nuit|]
[le|quel est le|c est quoi le] prix de xplayer [va monter|va baisser|va changer|]
[combien coute|combien vaut|ca coute combien|c est combien] xplayer
xplayer [coute combien|prix|vaut combien|est a combien|c est combien|valeur|cout]
[changements de prix|hausses de prix|baisses de prix|les prix qui montent|qui monte de prix|qui baisse de prix|variations de prix] [ce soir|demain|cette semaine|]
[quels joueurs|qui] [vont|va|est|sont] [augmenter|baisser|monter|le plus achete|les plus vendus|le plus vendu|les plus transferes|les plus populaires|en train de monter] [ce soir|cette semaine|]
[joueurs|les joueurs] les plus [achetes|vendus|transferes|populaires|possedes|selectionnes] [cette semaine|du moment|]
[combien de|quel pourcentage de] [gens|managers|personnes|joueurs] [ont|possedent|achetent|vendent] xplayer
xplayer est possede par combien [de gens|de managers|]
[possession|popularite|pourcentage de possession] de xplayer
tout le monde [achete|vend] qui [cette semaine|en ce moment|]
[transferer|acheter] [tot|vite|avant] [la hausse|le changement de prix]""",
    "match": """
@sal qui [va gagner|gagne|gagnera|va l emporter] [entre|le match|] xclub [contre|et|ou|vs|] xclub
xclub [contre|vs|face a|] xclub [pronostic|qui gagne|score|resultat|tu vois quoi|prevision|]
[pronostic|prono|prevision|score|pronostics|ton prono] [pour|de|du match|sur|] xclub [xclub|contre xclub|]
xclub [va gagner|va perdre|gagne|peut gagner|va battre xclub|va marquer|va encaisser|va faire un clean sheet|fait match nul|gagne son match] [@sem|]
[chances|chance|probabilite|cote] [de victoire|de clean sheet|de gagner|que gagne] [de|pour|d|] xclub [@sem|]
[qui|quelle equipe|quelle defense] [va faire un clean sheet|a le plus de chances de ne pas encaisser|ne va pas encaisser|va garder sa cage] [@sem|]
combien de buts [dans|pour|va marquer|entre|dans le match de|va encaisser] xclub [et xclub|contre xclub|]
[quel|c est quoi le|quel sera le] score [du match|entre|de|du match entre] xclub [et xclub|contre xclub|]
quelle equipe va marquer le plus [de buts|] [@sem|]
[pronostics|pronos|les pronostics|scores prevus] [@sem|des matchs|]
[meilleures chances|probabilites|chances] de clean sheet [@sem|]
le match [xclub xclub|de xclub] [qui gagne|pronostic|]""",
    "thanks": """
[merci|merci bcp|mrc|merci a toi|merci bien|grand merci|mille mercis|je te remercie] [beaucoup|frere|l ami|pour l aide|pour ton aide|edge|]
[super|parfait|genial|cool|top|nickel|excellent|trop bien|bravo|impeccable|bien joue|magnifique] [merci|reponse|conseil|]
[ok|d accord|ca marche|compris|bien recu|entendu|vu|c est note|c est clair|je vois|ok je vois] [merci|parfait|]
[au revoir|bye|a plus|bonne soiree|bonne nuit|a bientot|ciao|a demain]
[c est|ca m a ete|tu es] [utile|tres utile|gentil|top|le meilleur|ce qu il me fallait]""",
    "other": """
comment [cuisiner|cuire|preparer|dessiner|laver] [xplayer|du riz|des oeufs|une soupe|un cafe|une pizza]
[tu peux|peux tu|tu sais] [chanter|danser|cuisiner|dessiner|nager|commander a manger|reserver une table|me trouver un travail]
[quel temps fait il|quelle est la meteo|il fait quel temps|il fait combien de degres|la meteo] [aujourd hui|demain|dehors|a londres|a casablanca|]
[ecris|redige|compose|fais|cree] [moi|] [un|une] [poeme|chanson|histoire|mail|lettre|dissertation|blague|code|image|cv|resume]
[raconte|donne|dis] moi [une histoire|une anecdote|une recette|une devinette|un secret|une recette de gateau|un proverbe]
[qui|quel] est [le president|le roi|la capitale|le premier ministre|la population|la monnaie] [de la france|du maroc|de l espagne|des etats unis|du monde|de l italie]
[comment|ou] [cuisiner|faire|reparer|nettoyer|acheter|apprendre|perdre|gagner|reserver|trouver] [des pates|un gateau|ma voiture|mon ordinateur|une maison|l anglais|du poids|de l argent|un vol|un hotel|mon telephone|un travail]
[corrige|ecris|explique|debugge] [mon|ce|un] [code|programme|script|texte|bug|exercice]
qui a gagne [la coupe du monde|la ligue des champions|l euro|le ballon d or|les elections|le tour de france] [en xnum|l annee derniere|]
[tu penses quoi|que penses tu] de [la politique|la religion|la guerre|l amour|la musique|la vie|l actualite|la crise]
[tu as|es tu|tu aimes|t aimes|tu veux] [des sentiments|marie|vivant|la pizza|heureux|triste|dormir|le cinema|les chats|une copine]
[meilleur|bon|un bon|le meilleur] [restaurant|film|livre|ordinateur|hotel|jeu|voiture|serie|chanson|vin] [a voir|a acheter|du monde|pres de chez moi|cette annee|]
[combien font|ca fait combien|calcule] [xnum plus xnum|xnum fois xnum|la racine de xnum|xnum divise par xnum]
[traduis|traduction de|comment dit on|epelle|conjugue] [bonjour|ce mot|ce texte|un mot|merci] [en anglais|en espagnol|en arabe|]
[aide moi|fais] [avec|] [mes devoirs|mon exercice|mon examen|mes impots|mon entretien|ma dissertation]
[mets|lance|appelle|envoie|allume|ouvre] [de la musique|une video|ma mere|un message|la lumiere|une alarme|youtube]
[tennis|basket|nba|rugby|formule 1|boxe|handball] [resultats|score|qui va gagner|]
[liga|serie a|ligue 1|real madrid|barca|psg|om|ligue des champions] [resultat|classement|score|qui gagne|]
[je m ennuie|j ai faim|je suis fatigue|je suis triste|je suis malade|je suis amoureux|j ai sommeil]
[quelle couleur|quel animal|quel pays|quel prenom|quel cadeau] [choisir|tu preferes|visiter|offrir|est le meilleur]
[blabla|test|azerty|lol|mdr|haha|truc machin]
[qui est|c est qui] [la femme de xplayer|l homme le plus riche|ton pere|einstein|beyonce|le meilleur chanteur]
[quel age a|combien mesure] [xplayer|la tour eiffel|la reine|le soleil]
[a quelle distance|c est quoi|qu est ce que] [est la lune|la photosynthese|le bitcoin|un trou noir|l amour|la gravite]
[les infos|actualites|les nouvelles] [du jour|du monde|politiques|]""",
}

LABELS = sorted(EN)
assert LABELS == sorted(FR)

_PICK = re.compile(r"\[([^\[\]]*)\]")


def _expand(pattern: str, rng: random.Random) -> str:
    while "@" in pattern or "[" in pattern:
        pattern = re.sub(r"@([a-z]+)", lambda m: WORDS[m[1]], pattern)
        pattern = _PICK.sub(lambda m: rng.choice(m[1].split("|")), pattern)
    return " ".join(pattern.split())


# how people really type on a phone
_SHORT = {"en": {"you": "u", "are": "r", "please": "pls", "should": "shud", "transfer": "trf", "captain": "cap", "for": "4", "to": "2", "and": "n",
                 "thanks": "thx", "because": "cos", "this week": "this wk", "gameweek": "gw", "midfielder": "mid", "defender": "def"},
          "fr": {"qui": "ki", "quel": "kel", "est ce que": "esk", "c est": "c", "pourquoi": "pk", "je": "j", "capitaine": "cap", "avec": "avc", "pour": "pr",
                 "quand": "qd", "beaucoup": "bcp", "tu": "t", "equipe": "team", "quoi": "koi", "transfert": "trf", "faire": "fr", "dans": "ds", "semaine": "sem"}}


def _rough(text: str, lang: str, rng: random.Random) -> str:
    """The same question typed in a hurry: a word shortened, a slip of the finger, or a word forgotten."""
    how = rng.random()
    words = text.split()
    plain = [i for i, w in enumerate(words) if len(w) > 3 and not w.startswith("x")]
    if how < 0.35:
        for long, short in rng.sample(sorted(_SHORT[lang].items()), len(_SHORT[lang])):
            if re.search(rf"\b{long}\b", text):
                return re.sub(rf"\b{long}\b", short, text, count=1)
    elif how < 0.8 and plain:
        i = rng.choice(plain)
        w, k = words[i], rng.randrange(1, len(words[i]) - 1)
        words[i] = rng.choice([w[:k] + w[k + 1:], w[:k] + w[k + 1] + w[k] + w[k + 2:], w[:k] + w[k] + w[k:]])
    elif len(plain) > 2:
        del words[rng.choice(plain)]
    return " ".join(words)


def make(per_label: int = 700, seed: int = 20) -> list[tuple[str, str, str, int]]:
    """(text, label, language, pattern number): as many examples of every label in each language, no repeats."""
    rng = random.Random(seed)
    out, pattern_id = [], 0
    for lang, table in (("en", EN), ("fr", FR)):
        for label in LABELS:
            patterns = [p.strip() for p in table[label].strip().splitlines()]
            seen: set[str] = set()
            for turn in range(per_label * 12):
                k = turn % len(patterns)
                text = _expand(patterns[k], rng)
                if rng.random() < 0.25:
                    text = _rough(text, lang, rng)
                if not text or text in seen:
                    continue
                seen.add(text)
                out.append((text, label, lang, pattern_id + k))
                if len(seen) >= per_label:
                    break
            pattern_id += len(patterns)
    return out
