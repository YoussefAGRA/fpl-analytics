"use client";

import { useSort } from "@/components/sort";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, Maximize2, Minimize2, SlidersHorizontal, Undo2, X } from "lucide-react";
import { PitchBoard, PitchCard } from "@/components/pitch-card";
import { bestXI, formation, chipBlock, chipNames, cost, money, schedule, resume, swap, unlimited, type Calendar, type Draft, type Edit, type Week } from "@/lib/draft";
import type { EntryData } from "@/lib/types";
import type { TeamLook } from "./plan-view";
import { useGestures } from "./use-gestures";
import styles from "./workshop.module.css";

type Props = { entry: EntryData; calendar: Calendar; teams: TeamLook };
const positions = ["GKP", "DEF", "MID", "FWD"];

function Sheet({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return <dialog ref={ref} aria-label={title} className={styles.sheet} onCancel={close}
    onClick={e => { if (e.target === ref.current) close(); }}>
    <div>
      <header className="flex items-center justify-between gap-3 pb-2">
        <h3 className="heading text-xl wrap-anywhere">{title}</h3>
        <button type="button" aria-label="Close" className={styles.icon} onClick={close}><X size={20}/></button>
      </header>
      {children}
    </div>
  </dialog>;
}

export function Workshop({ entry, calendar, teams }: Props) {
  const [now, setNow] = useState(() => Date.now());
  const first = calendar.weeks.find(g => g > (entry.summary?.rankGw ?? entry.picks_event) &&
    (!calendar.deadlines[g] || Date.parse(calendar.deadlines[g]) > now));
  useEffect(() => {
    if (!first) return;
    const delay = Date.parse(calendar.deadlines[first]) - Date.now();
    if (!Number.isFinite(delay)) return;
    if (delay > 2147483000) return;
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(1, delay + 50));
    return () => window.clearTimeout(timer);
  }, [first, calendar]);
  if (!first) return <p className="p-4">Waiting for the next gameweek projections.</p>;
  if (entry.squad.length !== 15 || entry.squad.some(id => !calendar.players[id])) return <p>Waiting for all 15 players to be matched before editing.</p>;
  const base = entry.picks?.order ?? entry.squad;
  if (new Set(base).size !== 15 || base.some(id => !entry.squad.includes(id)) ||
      !formation(base.map((_, i) => i), base, calendar)) return <p>FPL is updating your starting XI. Reload your team shortly.</p>;
  const players = { ...calendar.players };
  for (const [id, [price, status]] of Object.entries(entry.market ?? {})) {
    const p = players[Number(id)];
    if (p && price) players[p.id] = { ...p, price: price / 10, status };
  }
  const key = `edge:draft:1:${calendar.season}:${entry.id}:${first}`;
  return <Editor key={key} storage={key} first={first} entry={entry} calendar={{ ...calendar, players }} teams={teams} />;
}

function Editor({ entry, calendar: cal, teams, storage, first }: Props & { storage: string; first: number }) {
  const { players, rules } = cal;
  const source = (entry.picks?.order ?? entry.squad).join(",");
  const [restored] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storage) ?? "null");
      if (!saved) {
        const previous = JSON.parse(localStorage.getItem(storage.slice(0,storage.lastIndexOf(":")+1) + (first-1)) ?? "null");
        if (previous?.carry) {
          const draft = resume(previous.carry, entry.picks?.order ?? entry.squad, first);
          if (draft) {
            schedule(entry, cal, draft, first);
            return { draft, message: "Remaining plan carried forward. Check your new budget." };
          }
          return { draft: { edits: {} }, message: "Your squad changed. Starting with your latest FPL picks." };
        }
      }
      if (saved?.source === source) {
        schedule(entry, cal, saved.draft, first);
        return { draft: saved.draft as Draft, message: "" };
      }
    } catch { return { draft: { edits: {} }, message: "The saved draft no longer fits your squad or prices. Check before replanning." }; }
    return { draft: { edits: {} }, message: "" };
  });
  const [draft, setDraft] = useState<Draft>(restored.draft);
  const [undo, setUndo] = useState<Draft[]>([]);
  const [index, setIndex] = useState(0);
  const [message, setMessage] = useState(restored.message);
  const [dialog, setDialog] = useState<"player" | "market" | "chips" | "settings" | "reset" | null>(null);
  const [full, setFull] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!full) return;
    const outside: HTMLElement[] = [];
    for (let node: HTMLElement | null = frame.current; node && node !== document.body; node = node.parentElement) {
      for (const sibling of node.parentElement?.children ?? []) {
        if (sibling instanceof HTMLElement && sibling !== node && !sibling.inert) {
          sibling.inert = true;
          outside.push(sibling);
        }
      }
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !frame.current?.querySelector("dialog[open]")) setFull(false);
    };
    window.addEventListener("keydown", escape);
    return () => { outside.forEach(el => { el.inert = false; }); window.removeEventListener("keydown", escape); };
  }, [full]);
  const [slot, setSlot] = useState(0);
  const [sub, setSub] = useState<number | null>(null);
  const weeks = schedule(entry, cal, draft, first);
  const w = weeks[index];
  const { gw, ids, order, captain, vice, chip } = w;
  const edit = draft.edits[gw] ?? {};
  const who = (s: number) => players[ids[s]];
  const current = who(slot);
  const active = order.slice(0,11).includes(slot);
  const fixtures = (team: number) => cal.fixtures[gw]?.[team] ?? "Blank";
  const xp = (s: number) => who(s).xp[w.index] ?? 0;
  const close = () => { setDialog(null); setMessage(""); };
  function save(next: Draft, back = false) {
    let planned: Week[];
    try { planned = schedule(entry, cal, next, first); }
    catch (e) { setMessage((e as Error).message); return; }
    setUndo(back ? undo.slice(0,-1) : [...undo.slice(-39), draft]);
    setDraft(next);
    setSub(null);
    close();
    const carry = planned[1] && Object.keys(next.edits).length ? {
      ids: planned[1].start, edits: next.edits,
      lineup: { order: planned[1].order, captain: planned[1].captain, vice: planned[1].vice },
    } : null;
    try { localStorage.setItem(storage, JSON.stringify({ source, draft: next, carry })); }
    catch { setMessage("Storage unavailable. This plan lasts until you leave."); }
  }
  function change(patch: Edit) {
    save({ ...draft, edits: { ...draft.edits, [gw]: { ...edit, ...patch } } });
  }
  function buy(s: number, id?: number) {
    const buys = { ...edit.buys };
    if (!id || id === w.start[s]) delete buys[s];
    else buys[s] = id;
    change({ buys });
  }
  function step(n: number) {
    setIndex(Math.min(weeks.length-1, Math.max(0,n)));
    setMessage("");
    setSub(null);
  }
  function drop(a: number,b: number) {
    const lineup = swap(w,a,b,cal);
    if (lineup) change({ lineup });
    else setMessage("Choose a legal formation. Keep one goalkeeper on the pitch.");
  }
  const valid = (a: number,b: number) => !!swap(w,a,b,cal);
  const pitch = useGestures(n => step(index+n), drop, valid);
  function card(s: number) {
    const p = who(s);
    const mult = s === captain ? chip === "3xc" ? 3 : 2 : 1;
    const badge = s === captain ? mult === 3 ? "TC" : "C" : s === vice ? "V" : undefined;
    const opp = fixtures(p.team);
    return <PitchCard key={s} slot={s} target={sub == null ? undefined : valid(sub,s)} name={p.name} kit={teams[p.team]?.kit} photo={p.photo}
      armband={badge} change={w.moves.includes(s) ? "In" : undefined}
      description={`${p.name}, ${p.pos}, ${opp}, ${xp(s).toFixed(1)} projected points${s === captain ? ", captain" : s === vice ? ", vice captain" : ""}, ${money(cost(p.price))}`}
      value={(xp(s)*mult).toFixed(1)} status={{ text: opp.includes("·") ? "Double" : opp, live: false }}
      badges={p.status !== "a" && <span className={styles.flag}>!</span>}
      onInspect={() => {
        setMessage("");
        if (sub === s) setSub(null);
        else if (sub != null) drop(sub,s);
        else { setSlot(s); setDialog("player"); }
      }}/>;
  }
  const error = message && <p role="alert" className="rounded-lg bg-flare/15 p-3 text-sm">{message}</p>;
  const date = cal.deadlines[gw];
  const expiry = rules.chips.find(c => c.start <= gw && c.stop >= gw)?.stop;
  const totals = <div className={styles.stats}>
    <span>Net xPts<b className="text-signal">{w.score.toFixed(1)}</b></span>
    <span>Bank<b>{money(w.bank)}</b></span>
    <span>Free left<b>{unlimited(chip) ? "∞" : Math.max(0,w.ft-w.moves.length)}</b></span>
    <span>Hits<b className={w.hits ? "text-[#ff818a]" : ""}>{w.hits ? "−"+w.hits : "0"}</b></span>
  </div>;
  return <div ref={frame} className={styles.workshop} data-expanded={full || undefined} data-testid="workshop">
    <div className={styles.top}>
      <h2 className="heading mr-auto min-w-0 truncate text-xl lg:text-2xl">{entry.team}</h2>
      <button className={styles.icon} aria-label={full ? "Exit full screen" : "Full screen"} onClick={() => setFull(!full)}>
        {full ? <Minimize2 size={18}/> : <Maximize2 size={18}/>}
      </button>
      <button className={styles.icon} disabled={!undo.length} aria-label="Undo last change" onClick={() => save(undo.at(-1)!, true)}><Undo2 size={18}/></button>
      <button className={styles.icon} aria-label="Draft settings" onClick={() => setDialog("settings")}><SlidersHorizontal size={18}/></button>
      <button className="btn-2" aria-label={chip ? chipNames[chip] : "Chips"} onClick={() => setDialog("chips")}>{chip ? chipNames[chip] : "Chips"}</button>
    </div>
    <div className={styles.round}>
      <button aria-label="Previous gameweek" className={styles.icon} disabled={!index} onClick={() => step(index-1)}><ChevronLeft/></button>
      <div className="text-center"><strong>Gameweek {gw}</strong>
        {date && <div className="text-xs text-chalk-2">{new Date(date).toLocaleString("en-GB",{weekday:"short",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}</div>}
      </div>
      <button aria-label="Next gameweek" className={styles.icon} disabled={index===weeks.length-1} onClick={() => step(index+1)}><ChevronRight/></button>
    </div>
    {totals}
    <div className={styles.play}>
      {sub != null && <button className="btn-2 mb-2 w-full" onClick={() => setSub(null)}>Swap {who(sub).name} · Cancel</button>}
      {!dialog && error}
      <div ref={pitch} className={styles.pitch} data-testid="draft-pitch">
        <div key={gw} className={styles.transition}>
          <PitchBoard live rows={positions.map(pos => order.slice(0,11).filter(s => who(s).pos === pos).map(card))}
            bench={order.slice(11).map(card)} boosted={chip==="bboost"}/>
        </div>
      </div>
      <p className="mt-2 text-center text-xs text-chalk-3">Tap to edit · Hold and drag to swap · Swipe to change week</p>
    </div>
    <div className={styles.side}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="heading text-lg">My draft</h3>
        <button className="btn-2" onClick={() => change({ lineup: bestXI(w,cal) })}>Best XI & captain</button>
      </div>
      <div className={styles.timeline}>
        {weeks.map((week,i) => <button key={week.gw} aria-pressed={gw === week.gw} onClick={() => step(i)}>
          <span>GW{week.gw}</span><b>{week.score.toFixed(1)}</b>
          <small>{week.chip ? ({wildcard:"WC",freehit:"FH",bboost:"BB","3xc":"TC"} as Record<string,string>)[week.chip] : week.moves.length ? week.moves.length+" in" : "–"}</small>
        </button>)}
      </div>
      <div className="flex justify-between text-sm text-chalk-2"><span>{weeks.length} weeks · net xPts</span><b>{weeks.reduce((a,b) => a+b.score,0).toFixed(1)}</b></div>
      <div className="flex justify-between text-sm text-chalk-2"><span>Squad selling value</span><b>{money(w.value)}</b></div>
      <div className="border-t border-line pt-3">
        <h3 className="font-semibold">GW{gw} transfers · {w.moves.length}</h3>
        {!w.moves.length && <p className="mt-1 text-sm text-chalk-2">Tap a player and choose Transfer.</p>}
        {w.moves.map(s => <div className="flex items-center gap-2 py-1 text-sm" key={s}>
          <span className="min-w-0 flex-1 truncate">{players[w.start[s]].name}<small className="block">{money(w.soldFor[s])}</small></span>
          <ArrowRight size={16}/>
          <span className="min-w-0 flex-1 truncate text-signal">{who(s).name}<small className="block">{money(cost(who(s).price))}</small></span>
          <button className={styles.icon} aria-label={"Cancel transfer of "+who(s).name} onClick={() => buy(s)}><X size={16}/></button>
        </div>)}
        {chip && <p className="mt-2 text-sm text-signal">{chipNames[chip]}{chip === "freehit" && " · Squad and bank revert next week"}</p>}
        {expiry && expiry < 38 && <p className="mt-2 text-sm text-chalk-2">Unused chips expire after GW{expiry}. New set in GW{expiry+1}.</p>}
      </div>
      <p className="text-xs text-chalk-3">Draft only · Saved on this device. Prices held at {entry.market ? "import" : "snapshot"} values. Captain points include the multiplier.</p>
      <button className="min-h-11 text-sm text-chalk-2" onClick={() => setDialog("reset")}>Reset draft</button>
    </div>
    {dialog && <Sheet key={dialog} title={dialog === "chips" ? "Chips · GW"+gw : dialog === "settings" ? "Starting budget" : dialog === "reset" ? "Reset draft?" : current.name} close={close}>
      {error}
      {dialog === "player" && <div className="grid gap-3">
        <p className="text-sm text-chalk-2">{teams[current.team]?.short} · {current.pos} · {fixtures(current.team)} · {xp(slot).toFixed(1)} xPts</p>
        <p>Price {money(cost(current.price))} · Sell {money(w.moves.includes(slot) ? cost(current.price) : w.soldFor[slot])}</p>
        {current.status !== "a" && <p className="text-sm text-[#ffbd83]">Availability flagged. Check the player profile.</p>}
        <button className="btn" onClick={() => setDialog("market")}>Transfer</button>
        <button className="btn-2" onClick={() => { setSub(slot); close(); }}>Substitute or reorder</button>
        {active && <div className="grid grid-cols-2 gap-2">
          <button className="btn-2" disabled={slot===captain} onClick={() => change({lineup:{ order, captain:slot, vice:slot === vice ? captain : vice }})}>Captain</button>
          <button className="btn-2" disabled={slot===vice} onClick={() => change({lineup:{ order, vice:slot, captain:slot === captain ? vice : captain }})}>Vice-captain</button>
        </div>}
        <Link className="btn-2" href={`/players/${current.id}`}>Player profile</Link>
      </div>}
      {dialog === "market" && <MarketList cal={cal} teams={teams} w={w} slot={slot} buy={id => buy(slot,id)}/>}
      {dialog === "chips" && <>
        <p className="pb-3 text-sm text-chalk-2">One chip per gameweek. Tap again to remove it.{expiry && expiry < 38 && ` Unused chips expire after GW${expiry}. New set in GW${expiry+1}.`}</p>
        {Object.entries(chipNames).map(([name,label]) => {
          const reason = chipBlock(name,gw,entry,cal,draft);
          return <button key={name} className={styles.option} disabled={!!reason} aria-pressed={chip===name} onClick={() => change({chip:chip === name ? undefined : name})}>
            <span>{label}</span><small>{reason || (chip===name ? "Active" : "Play")}</small>
          </button>;
        })}
        <p className="pt-3 text-sm text-chalk-2">Wildcard and Free Hit keep your {w.ft} free transfers. Free Hit lasts one week.</p>
      </>}
      {dialog === "settings" && <form className="grid gap-3" onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        // Only keep manual corrections, so untouched sales follow future imports.
        const sales = Object.fromEntries(entry.squad.map(id => [id, cost(Number(data.get("sale"+id)))])
          .filter(([id, price]) => price !== cost(entry.sell[id] ?? players[id].price)));
        save({...draft, cash:cost(Number(data.get("cash"))),ft:Number(data.get("free")),sales});
      }}>
        <p className="text-sm text-chalk-2">Check these estimates against FPL. Moves since the last deadline are private. Recreate them in this draft.</p>
        <label>Initial bank (£m)<input required name="cash" type="number" step=".1" min="0" max="200" defaultValue={(draft.cash ?? cost(entry.bank))/10}/></label>
        <label>Initial free transfers<input required name="free" type="number" min="0" max={rules.max_extra_ft+1} defaultValue={draft.ft ?? entry.ft}/></label>
        <details><summary className="min-h-11 cursor-pointer py-3">Selling prices (£m)</summary>
          {entry.squad.map(id => <label key={id}>{players[id].name}<input required name={"sale"+id} type="number" step=".1" min="0" max={players[id].price}
            defaultValue={weeks[0].soldFor[weeks[0].start.indexOf(id)]/10}/></label>)}
        </details>
        <button className="btn">Apply budget</button>
      </form>}
      {dialog === "reset" && <div className="grid gap-3">
        <button className="btn-2" onClick={() => save({...draft,edits:Object.fromEntries(Object.entries(draft.edits).filter(([key]) => Number(key)<gw))})}>Clear GW{gw} onwards</button>
        <button className="btn" onClick={() => save({edits:{}})}>Restore imported squad and budget</button>
      </div>}
    </Sheet>}
  </div>;
}

function MarketList({cal, teams, w, slot, buy}: {cal:Calendar; teams:TeamLook; w:Week; slot:number; buy:(id:number)=>void}) {
  const [query,setQuery] = useState("");
  const sort = useSort<"name" | "price" | "xp" | "total">("xp");
  const [affordable,setAffordable] = useState(true);
  const max = w.bank + (w.moves.includes(slot) ? cost(cal.players[w.ids[slot]].price) : w.soldFor[slot]);
  const normalize = (s:string) => s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
  const clubs = w.ids.filter((_,s) => s !== slot).map(id => cal.players[id].team);
  const matches = Object.values(cal.players).filter(p => p.pos === cal.players[w.ids[slot]].pos && !w.ids.includes(p.id)
    && !w.start.includes(p.id) && p.status !== "u" && p.xp.length && normalize(p.name+" "+teams[p.team]?.short).includes(normalize(query.trim())))
    .map(p => ({p, price:cost(p.price), xp:p.xp[w.index] ?? 0, total:p.xp.slice(w.index).reduce((x,y) => x+y,0),
      blocked:clubs.filter(c => c===p.team).length >= cal.rules.club_limit}))
    .filter(t => !affordable || (!t.blocked && t.price <= max));
  const targets = sort.order(matches, (row,key) => key === "name" ? row.p.name : row[key]);
  return <div className="grid min-h-0 gap-3">
    <p className="text-sm text-chalk-2">Replace for up to {money(max)} · GW{w.gw}</p>
    <div className="flex items-center gap-2">
      <input className="flex-1" aria-label="Search replacements" placeholder="Player or club" type="search" value={query} onChange={e => setQuery(e.target.value)}/>
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={affordable} onChange={e => setAffordable(e.target.checked)}/>Eligible only</label>
    </div>
    <div className={styles.market} role="group" aria-label="Sort replacements">
      {sort.button("name", "Player", { ascending:true })}
      {sort.button("price", "Price", { ascending:true })}
      {sort.button("xp", "GW"+w.gw, { title:"Gameweek xPts" })}
      {sort.button("total", "Total", { title:"Remaining xPts from GW"+w.gw })}
    </div>
    <div key={sort.key + String(sort.asc)} className={styles.results}>
      {!targets.length && <p className="py-4">No matching players. Try another name or budget.</p>}
      {targets.map(({p, price, xp, total, blocked}) => <button key={p.id} className={styles.replacement} disabled={price>max || blocked} onClick={() => buy(p.id)}>
        <span className="min-w-0 flex-1 truncate">{p.name}{p.status !== "a" && " !"}<small className="block">{teams[p.team]?.short} · {cal.fixtures[w.gw]?.[p.team] ?? "Blank"}</small></span>
        <span>{money(price)}<small className="block">{blocked ? "Club limit" : price > max ? "Over budget" : money(max-price)+" left"}</small></span>
        <span className="text-signal">{xp.toFixed(1)}<small>xPts</small></span>
        <span>{total.toFixed(1)}<small>xPts</small></span>
      </button>)}
    </div>
  </div>;
}
