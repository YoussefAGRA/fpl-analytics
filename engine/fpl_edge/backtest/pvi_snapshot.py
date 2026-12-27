"""Freeze published single-fixture projections with pre-deadline tactical estimates."""
import argparse
import json
from pathlib import Path

import pandas as pd

from ..models.players import availability


def snapshot(web, scores, now):
    meta = json.loads((web / "meta.json").read_text())
    state = meta["state"]
    season, gw = meta["season"], state["next"]
    generated = pd.Timestamp(meta["generated_at"])
    deadline = pd.Timestamp(state["next_deadline"])
    if not generated <= now < deadline:
        raise ValueError("Capture requires a published projection before the deadline")
    upcoming = scores.loc[scores.upcoming]
    if (upcoming.empty or not upcoming.season.eq(season).all() or not upcoming.gw.eq(gw).all()
            or not pd.to_datetime(upcoming.deadline, utc=True).eq(deadline).all()):
        raise ValueError("PVI and published gameweek must match")
    goals, dates = {}, {}
    for fx in json.loads((web / "fixtures.json").read_text()):
        if fx["gw"] == gw:
            for side, other in (("home", "away"), ("away", "home")):
                key = fx[side], fx[other], side == "home"
                goals[key] = fx["xg_" + side]
                dates[key] = pd.Timestamp(fx["kickoff"]) if fx.get("kickoff") else deadline

    rows = []
    for player in json.loads((web / "players.json").read_text()):
        profile = json.loads((web / "players" / f"{player['id']}.json").read_text())
        proj = profile["projection"][0]
        if proj["gw"] != gw or profile["code"] != player["code"]:
            raise ValueError("Mixed player snapshots")
        if len(proj["fixtures"]) != 1:
            continue
        fx = proj["fixtures"][0]
        team = profile["team"]
        revised = availability(profile["status"], profile["chance"], profile["news"],
                               [dates[team, fx["opp"], fx["home"]]], generated.to_pydatetime())[0]
        rows.append(dict(season=season, gw=gw, generated_at=generated, captured_at=now, deadline=deadline,
                         code=profile["code"], name=profile["name"], pos=profile["pos"], team_code=team,
                         opp_code=fx["opp"], home=fx["home"], team_xg=goals[team, fx["opp"], fx["home"]],
                         status=profile["status"], chance=profile["chance"], revised_avail=revised,
                         p_start=proj.get("p_start", profile["rates"]["p_start"] * proj["avail"]),
                         **{k: proj[k] for k in ("avail", "mins", "p_play", "p60", "xp", "p8")}))
    keys = ["code", "team_code", "opp_code", "home"]
    return pd.DataFrame(rows).merge(upcoming[keys + ["eligible", "role", "role_factor"]],
                                    on=keys, how="left", validate="1:1")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scores", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--web", type=Path, default=Path("../web/data"))
    args = parser.parse_args()
    rows = snapshot(args.web, pd.read_csv(args.scores), pd.Timestamp.now(tz="UTC"))
    rows.to_csv(args.output, mode="x", index=False, float_format="%.9g")


if __name__ == "__main__":
    main()
