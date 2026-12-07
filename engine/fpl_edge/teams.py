"""Club identity: name aliases across sources -> FPL team ``code`` (stable across seasons),
plus colour tokens used by the web app (kit stripes and photo glows on a dark background)."""
from __future__ import annotations

import re
import unicodedata

# FPL team codes (stable between seasons)
CODES = {
    "Arsenal": 3, "Aston Villa": 7, "Bournemouth": 91, "Brentford": 94, "Brighton": 36, "Burnley": 90,
    "Chelsea": 8, "Coventry": 9, "Crystal Palace": 31, "Everton": 11, "Fulham": 54, "Hull": 88,
    "Ipswich": 40, "Leeds": 2, "Leicester": 13, "Liverpool": 14, "Luton": 102, "Man City": 43,
    "Man Utd": 1, "Newcastle": 4, "Nott'm Forest": 17, "Sheffield Utd": 49, "Southampton": 20,
    "Spurs": 6, "Sunderland": 56, "West Ham": 21, "Wolves": 39, "Norwich": 45, "Watford": 57,
    "West Brom": 35,
}

_ALIASES = {
    "Arsenal": ["arsenal"],
    "Aston Villa": ["aston villa", "villa"],
    "Bournemouth": ["bournemouth", "afc bournemouth"],
    "Brentford": ["brentford"],
    "Brighton": ["brighton", "brighton & hove albion", "brighton and hove albion", "brighton hove albion"],
    "Burnley": ["burnley"],
    "Chelsea": ["chelsea"],
    "Coventry": ["coventry", "coventry city"],
    "Crystal Palace": ["crystal palace", "palace"],
    "Everton": ["everton"],
    "Fulham": ["fulham"],
    "Hull": ["hull", "hull city"],
    "Ipswich": ["ipswich", "ipswich town"],
    "Leeds": ["leeds", "leeds united"],
    "Leicester": ["leicester", "leicester city"],
    "Liverpool": ["liverpool"],
    "Luton": ["luton", "luton town"],
    "Man City": ["man city", "manchester city"],
    "Man Utd": ["man utd", "man united", "manchester united", "manchester utd"],
    "Newcastle": ["newcastle", "newcastle united", "newcastle utd"],
    "Nott'm Forest": ["nott'm forest", "nottingham forest", "nottm forest", "forest"],
    "Sheffield Utd": ["sheffield utd", "sheffield united"],
    "Southampton": ["southampton"],
    "Spurs": ["spurs", "tottenham", "tottenham hotspur"],
    "Sunderland": ["sunderland"],
    "West Ham": ["west ham", "west ham united"],
    "Wolves": ["wolves", "wolverhampton wanderers", "wolverhampton"],
    "Norwich": ["norwich", "norwich city"],
    "Watford": ["watford"],
    "West Brom": ["west brom", "west bromwich albion"],
}


def norm(text: str) -> str:
    text = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9&' ]", " ", text.lower())).strip()


ALIAS_TO_NAME = {norm(a): name for name, aliases in _ALIASES.items() for a in aliases}


def code_for(name: str) -> int | None:
    """Team code for any source's club name; None if unknown."""
    canon = ALIAS_TO_NAME.get(norm(name))
    return CODES.get(canon) if canon else None


# Colour tokens: primary (kit), secondary, glow (always legible on #0B1626)
COLORS: dict[int, dict[str, str]] = {
    3: {"primary": "#EF0107", "secondary": "#FFFFFF", "glow": "#FF3B3B"},
    7: {"primary": "#670E36", "secondary": "#95BFE5", "glow": "#95BFE5"},
    91: {"primary": "#DA291C", "secondary": "#000000", "glow": "#FF4A3D"},
    94: {"primary": "#E30613", "secondary": "#FFFFFF", "glow": "#FF3B47"},
    36: {"primary": "#0057B8", "secondary": "#FFFFFF", "glow": "#3D8BFF"},
    90: {"primary": "#6C1D45", "secondary": "#99D6EA", "glow": "#99D6EA"},
    8: {"primary": "#034694", "secondary": "#DBA111", "glow": "#2E7BFF"},
    9: {"primary": "#5BB5E6", "secondary": "#1D2C4C", "glow": "#6CC4F2"},
    31: {"primary": "#1B458F", "secondary": "#C4122E", "glow": "#4A78D6"},
    11: {"primary": "#003399", "secondary": "#FFFFFF", "glow": "#3D6BFF"},
    54: {"primary": "#FFFFFF", "secondary": "#CC0000", "glow": "#E8E8E8"},
    88: {"primary": "#F5A12D", "secondary": "#000000", "glow": "#F5A12D"},
    40: {"primary": "#0044A9", "secondary": "#FFFFFF", "glow": "#3A7BE0"},
    2: {"primary": "#FFFFFF", "secondary": "#1D428A", "glow": "#FFCD00"},
    13: {"primary": "#003090", "secondary": "#FDBE11", "glow": "#3D6BE0"},
    14: {"primary": "#C8102E", "secondary": "#00B2A9", "glow": "#FF3355"},
    102: {"primary": "#F78F1E", "secondary": "#002D62", "glow": "#F78F1E"},
    43: {"primary": "#6CABDD", "secondary": "#1C2C5B", "glow": "#6CABDD"},
    1: {"primary": "#DA291C", "secondary": "#FBE122", "glow": "#FF4433"},
    4: {"primary": "#241F20", "secondary": "#FFFFFF", "glow": "#E6E6E6"},
    17: {"primary": "#DD0000", "secondary": "#FFFFFF", "glow": "#FF3333"},
    49: {"primary": "#EE2737", "secondary": "#000000", "glow": "#FF4455"},
    20: {"primary": "#D71920", "secondary": "#FFFFFF", "glow": "#FF3B40"},
    6: {"primary": "#FFFFFF", "secondary": "#132257", "glow": "#E6EAF5"},
    56: {"primary": "#EB172B", "secondary": "#FFFFFF", "glow": "#FF3B4D"},
    21: {"primary": "#7A263A", "secondary": "#1BB1E7", "glow": "#1BB1E7"},
    39: {"primary": "#FDB913", "secondary": "#231F20", "glow": "#FDB913"},
}

DEFAULT_COLOR = {"primary": "#8FA3BF", "secondary": "#13233A", "glow": "#8FA3BF"}


def colors_for(code: int) -> dict[str, str]:
    return COLORS.get(int(code), DEFAULT_COLOR)
