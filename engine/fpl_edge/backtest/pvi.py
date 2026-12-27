"""Offline positional coverage audit. Only reads the existing engine cache."""
import pandas as pd

from ..models import data
from ..store import Store
from ..teams import code_for


def lineups(store, fixtures):
    """Resolve each starter's recorded position using match and player IDs, never names."""
    lu = store.read("fm_lineups")
    pm = store.read("fm_player_match")
    mt = store.read("fm_matches")
    mt = mt.assign(home_code=mt.home_name.map(code_for), away_code=mt.away_name.map(code_for))
    keys = ["season", "home_code", "away_code"]
    mt = mt.merge(fixtures[keys + ["fixture"]], on=keys, validate="1:1")
    keys = ["season", "match_id", "player_fm"]
    starters = lu.loc[lu.started].merge(pm[keys + ["opta"]], on=keys, validate="1:1")
    starters = starters.merge(mt[["match_id", "season", "fixture"]], on=["match_id", "season"], validate="m:1")
    starters["code"] = pd.to_numeric(starters.opta, errors="coerce")
    return starters.dropna(subset=["code"])


def main():
    store = Store()
    d = data.load(store)
    lu = lineups(store, d.fixtures)
    print(lu.groupby("season")[["position_id", "lineup_x", "lineup_y"]].count())
    print(lu.groupby("position_id").agg(n=("code", "size"), x=("lineup_x", "median"),
                                        y=("lineup_y", "median")).to_string())
    print(pd.crosstab(lu.formation, lu.position_id).sort_index().to_string()[:2800])


if __name__ == "__main__":
    main()
