"use client";

import { useSort } from "@/components/sort";

import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { CutOut } from "@/components/cut-out";
import { transferDifference, unlimitedTransfers, type SeasonWeek, type TransferPair, type TransferPlayer } from "@/lib/live";
import { CHIP_SHORT, CHIPS, fmt } from "./parts";
import styles from "./score.module.css";

function movement(current: SeasonWeek, previous?: SeasonWeek) {
  if (!current.rank || !previous?.rank || previous.gw !== current.gw - 1) return null;
  return previous.rank - current.rank;
}

function Direction({ delta }: { delta: number | null }) {
  if (!delta) return null;
  const Icon = delta > 0 ? ArrowUp : ArrowDown;
  return <Icon aria-label={delta > 0 ? "Up" : "Down"} className={delta > 0 ? "text-signal" : "text-[#ff818a]"} size={14} strokeWidth={3} />;
}

export function GameweekStats({ id, weeks, incomplete, updated }: {
  id: number; weeks: SeasonWeek[]; incomplete?: boolean; updated?: string;
}) {
  const [panel, setPanel] = useState<"history" | "transfers" | null>(null);
  const current = weeks.at(-1)!;
  const delta = movement(current, weeks.at(-2));
  return (
    <div className={styles.summary}>
      <div className={styles.stats}>
        <div>
          <span>GW net</span>
          <strong className="text-signal">{current.points - current.cost}</strong>
        </div>
        <button type="button" aria-haspopup="dialog" onClick={() => setPanel("transfers")}>
          <span>Transfers<ChevronRight aria-hidden /></span>
          <strong>{unlimitedTransfers(current.chip) ? CHIP_SHORT[current.chip!] : current.transfers}{current.cost > 0 && <small> (−{current.cost})</small>}</strong>
        </button>
        <button type="button" aria-haspopup="dialog" onClick={() => setPanel("history")}>
          <span>Overall rank<ChevronRight aria-hidden /></span>
          {current.rank ? <strong>{fmt(current.rank)}<Direction delta={delta} /></strong> : <small>Awaiting FPL</small>}
        </button>
        <div>
          <span>GW rank</span>
          {current.gw_rank ? <strong>{fmt(current.gw_rank)}</strong> : <small>Awaiting FPL</small>}
        </div>
      </div>
      {panel && <WeekDialog id={id} weeks={weeks} history={panel === "history"} incomplete={incomplete} updated={updated} close={() => setPanel(null)} />}
    </div>
  );
}

function WeekDialog({ id, weeks, history, incomplete, updated, close }: {
  id: number; weeks: SeasonWeek[]; history: boolean; incomplete?: boolean; updated?: string; close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const [gw, setGw] = useState<number | null>(history ? null : weeks.at(-1)!.gw);
  // Compute movement against the preceding gameweek before reordering rows.
  const sort = useSort<"gw" | "rank" | "delta" | "points" | "transfers" | "gw_rank">("gw");
  const rows = weeks.map((w,i) => ({ w, prev: weeks[i-1], delta: movement(w, weeks[i-1]) })).reverse();
  const ordered = sort.order(rows, ({ w, delta }, key) =>
    key === "delta" ? delta : key === "transfers" && unlimitedTransfers(w.chip) ? null : w[key]);
  const week = weeks.find((w) => w.gw === gw);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={title} className={styles.dialog} onCancel={close}
      onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div>
        <header>
          {history && week && <button type="button" aria-label="Back to history" onClick={() => setGw(null)}><ChevronLeft /></button>}
          <h2 id={title} className="heading text-xl">{week ? `GW${week.gw} transfers` : "Season history"}</h2>
          <button type="button" aria-label="Close" onClick={close}><X size={21} /></button>
        </header>
        <div key={gw ?? "season"} className={styles.content}>
          {week ? <Transfers id={id} week={week} updated={week === weeks.at(-1) ? updated : undefined} /> : (
            <>
              {incomplete && <p className="text-sm text-chalk-2">Earlier gameweeks are unavailable. Refresh Live to try again.</p>}
              <RankChart weeks={weeks} />
              <table className={styles.history}>
                <caption className="sr-only">Rank movement, gross points and transfers by gameweek</caption>
                <thead><tr>
                  {sort.header("gw", "GW")}
                  {sort.header("rank", "Overall", { ascending: true })}
                  {sort.header("delta", "Change")}
                  {sort.header("points", "Pts")}
                  {sort.header("transfers", "Moves")}
                  {sort.header("gw_rank", "GW rank", { ascending: true })}
                </tr></thead>
                <tbody>
                  {ordered.map(({ w, prev, delta }) => {
                    return (
                      <tr key={w.gw}>
                        <th scope="row">{w.gw}{w.chip && <small title={CHIPS[w.chip]}>{CHIP_SHORT[w.chip] ?? w.chip}</small>}</th>
                        <td>{fmt(w.rank)}</td>
                        <td>
                          {delta == null ? "–" : <>
                            <span className="flex items-center justify-end"><Direction delta={delta} />{fmt(Math.abs(delta))}</span>
                            <small>{Math.round(Math.abs(delta) / prev.rank! * 100)}%</small>
                          </>}
                        </td>
                        <td>{w.points}</td>
                        <td>
                          <button type="button" onClick={() => setGw(w.gw)}>
                            <span className="sr-only">GW{w.gw} transfers, </span>
                            {unlimitedTransfers(w.chip) ? "View" : w.transfers} <ChevronRight aria-hidden size={13} className="inline" />
                            {w.cost > 0 && <small>−{w.cost}<span className="sr-only"> points</span></small>}
                          </button>
                        </td>
                        <td>{fmt(w.gw_rank)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="mt-3 text-xs text-chalk-2">Points are before hits. Tap a move count to compare transfers.</p>
            </>
          )}
        </div>
      </div>
    </dialog>
  );
}

function RankChart({ weeks }: { weeks: SeasonWeek[] }) {
  const ranked = weeks.filter((w) => w.rank != null && w.rank > 0);
  if (ranked.length < 2) return null;
  const first = ranked[0].gw;
  const last = ranked.at(-1)!.gw;
  const worst = Math.max(...ranked.map((w) => w.rank!));
  const step = 10 ** Math.floor(Math.log10(worst));
  const max = Math.ceil(worst / step) * step;
  const x = (w: SeasonWeek) => 54 + (w.gw - first) * 280 / (last - first);
  const y = (w: SeasonWeek) => 23 + (w.rank! / max) * 102;
  const compact = Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });
  return (
    <svg viewBox="0 0 354 150" className="mb-3 w-full text-[11px] text-chalk-3" role="img" aria-label="Overall rank by gameweek, best ranks at the top">
      {[0, 0.5, 1].map((t) => <g key={t} transform={`translate(0 ${23 + t * 102})`}>
        <text x="38" y="4" textAnchor="end" fill="currentColor">{compact.format(max * t || 1)}</text>
        <path d="M48 0H334" stroke="white" opacity=".13" />
      </g>)}
      <polyline points={ranked.map((w) => `${x(w)},${y(w)}`).join(" ")} fill="none" stroke="var(--color-signal)" strokeWidth="2.5" strokeLinejoin="round" />
      {ranked.map((w) => <g key={w.gw} transform={`translate(${x(w)} 0)`}>
        <circle cy={y(w)} r={w.chip || w.gw === last ? 4 : 2} fill={w.chip ? "white" : "var(--color-signal)"} />
        {w.chip && <text y={y(w) - 9} textAnchor="middle" fill="white" fontWeight="750">{CHIP_SHORT[w.chip]}</text>}
        {(w.gw === first || w.gw === last || (w.gw % 5 === 0 && x(w) > 80 && x(w) < 304)) &&
          <text y="143" textAnchor="middle" fill="currentColor">GW{w.gw}</text>}
      </g>)}
    </svg>
  );
}

function Player({ player }: { player: TransferPlayer }) {
  return <div className="flex min-w-0 items-center gap-1.5">
    <CutOut key={player.photo} src={player.photo} sizes="40px" className="relative w-8 shrink-0 rounded-full bg-stand-2 sm:w-10" />
    <span className="min-w-0 flex-1 wrap-anywhere">{player.name}</span>
    <strong className="text-base">{fmt(player.points)}</strong>
  </div>;
}

function Transfers({ id, week, updated }: { id: number; week: SeasonWeek; updated?: string }) {
  const expected = unlimitedTransfers(week.chip) ? null : week.transfers;
  const [pairs, setPairs] = useState<TransferPair[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (expected === 0) return;
    const controller = new AbortController();
    const { signal } = controller;
    fetch(`/api/live/${id}/transfers?gw=${week.gw}`, { signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]), cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const data: TransferPair[] = await r.json();
        if (!Array.isArray(data) || data.some(t => !t?.in || !t.out)) throw new Error();
        if (!signal.aborted) { setPairs(data); setFailed(false); }
      })
      .catch(() => { if (!signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [id, week.gw, expected, retry, updated]);
  if (expected === 0) return <p className="text-chalk-2">No transfers in GW{week.gw}.</p>;
  if (failed || (pairs && expected != null && pairs.length !== expected)) return (
    <div role="status">FPL hasn’t returned all the moves yet.
      <button type="button" className="btn-2 ml-2" onClick={() => { setFailed(false); setPairs(null); setRetry(retry + 1); }}>Retry</button>
    </div>
  );
  if (!pairs) return <p role="status">Loading transfers…</p>;
  if (!pairs.length) return <p className="text-chalk-2">No squad changes in GW{week.gw}.</p>;
  const diff = transferDifference(pairs, week.cost);
  return (
    <>
      {week.chip && <p className="text-sm text-chalk-2">{CHIPS[week.chip]} · {pairs.length} {pairs.length === 1 ? "move" : "moves"}</p>}
      {expected == null && <p className="text-xs text-chalk-3">
        {week.chip === "freehit" ? `GW${week.gw - 1} to GW${week.gw}` : "Final squad changes"} · GW{week.gw} points
      </p>}
      <div className={styles.pair}><span>Out · points</span><span /><span>In · points</span></div>
      {pairs.map((pair, i) => <div key={i} className={styles.pair}>
        <Player player={pair.out} />
        {expected == null ? <span /> : <ChevronRight className="text-chalk-3" aria-hidden size={16} />}
        <Player player={pair.in} />
      </div>)}
      <div className="mt-3 flex justify-between text-sm text-chalk-2"><span>Transfer cost</span><strong>{week.cost ? `−${week.cost}` : "0"}</strong></div>
      <div className="mt-2 flex justify-between text-lg font-bold"><span>Net difference</span>
        <span className={diff && diff > 0 ? "text-signal" : diff && diff < 0 ? "text-[#ff818a]" : ""}>
          {diff == null ? "Pending" : `${diff > 0 ? "+" : ""}${diff} pts`}
        </span>
      </div>
      <p className="mt-3 text-xs text-chalk-3">Incoming points minus outgoing points and hits. Player points include the bench and exclude captain multipliers.</p>
    </>
  );
}
