"use client";

// A conversation with the site's own assistant (lot 20). The model that understands the question runs in the browser;
// the answers are computed from the published projections, the saved team and, for plans, /api/optimize.
import { ArrowUp } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AnswerView } from "@/components/ask/answer-view";
import { EntryForm, saveEntry, useEntry } from "@/components/entry";
import { language, reply, starters, type Answer, type Memory, type Solved, type World } from "@/lib/assistant/answer";
import { buildIndex, guess, wake, type Index, type Lang, type Model, type Net } from "@/lib/assistant/understand";
import type { EntryData } from "@/lib/types";

type Turn = { id: number; question: string; as?: string; lang: Lang; answer: Answer | null };
const WORDS = {
  en: { ask: "Ask a question", send: "Send", think: "Working it out", plan: "Running the optimiser on your team", failed: "I could not work that out", start: "For example" },
  fr: { ask: "Pose ta question", send: "Envoyer", think: "Je calcule", plan: "L’optimiseur travaille sur ton équipe", failed: "Je n’ai pas pu calculer la réponse", start: "Par exemple" },
};

const never = () => () => {};
const browserLang = (): Lang => (navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en");
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

async function json<T>(url: string, init: RequestInit | undefined, silent: string): Promise<T> {
  const r = await fetch(url, init);
  const data = await r.json().catch(() => ({ error: silent }));
  if (!r.ok || data.error) throw new Error(data.error ?? silent);
  return data;
}

export function Chat({ world, kits }: { world: World; kits: Record<number, string> }) {
  const saved = useEntry();
  const first = useSyncExternalStore(never, browserLang, () => "en" as const);
  const [entry, setEntry] = useState<EntryData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [typed, setTyped] = useState("");
  const [slow, setSlow] = useState(false);
  const [adding, setAdding] = useState(false);
  const lang = turns.at(-1)?.lang ?? first;
  const busy = turns.at(-1)?.answer === null;
  const words = WORDS[lang];
  const mine = saved ? entry : null;

  // the model travels apart from the page: 200 kB that only this page needs
  const mind = useRef<Promise<{ net: Net; index: Index }> | null>(null);
  const understand = useCallback(() => {
    mind.current ??= import("@/lib/assistant/model.json").then((m) => {
      const model = m.default as unknown as Model;
      return { net: wake(model), index: buildIndex(world.players, Object.entries(world.clubs).map(([code, c]) => ({ code: Number(code), ...c })), model) };
    });
    mind.current.catch(() => (mind.current = null)); // offline for a moment: the next question tries again
    return mind.current;
  }, [world]);
  useEffect(() => void understand().catch(() => {}), [understand]);

  const team = useRef<{ id: string; data: Promise<EntryData> } | null>(null);
  const load = useCallback(async (id: string): Promise<EntryData | null> => {
    setLoading(true);
    setError(null);
    const data = json<EntryData>(`/api/entry/${id}`, undefined, "The FPL website did not answer. Try again shortly.");
    team.current = { id, data };
    try {
      const e = await data;
      if (team.current?.id !== id) return null;
      setEntry(e);
      saveEntry(id);
      return e;
    } catch (err) {
      if (team.current?.id === id) {
        team.current = null;
        setError((err as Error).message);
      }
      return null;
    } finally {
      setLoading(false);
    }
  }, []);
  const tried = useRef<string | null>(null);
  useEffect(() => {
    if (!saved || team.current?.id === saved || tried.current === saved) return;
    tried.current = saved;
    const t = window.setTimeout(() => void load(saved), 0);
    return () => window.clearTimeout(t);
  }, [saved, load]);

  const plans = useRef(new Map<string, Promise<Solved>>());
  const memory = useRef<Memory | null>(null);
  const list = useRef<HTMLOListElement>(null);

  async function ask(question: string, as?: string, withTeam?: EntryData) {
    const text = question.trim();
    if (!text || busy) return;
    const now = language(plain(text), lang);
    const id = (turns.at(-1)?.id ?? 0) + 1;
    setTyped("");
    setSlow(false);
    // asked again once the team is known: the same question, not a second one
    setTurns((all) => [...(withTeam ? all.slice(0, -1) : all), { id, question: text, as, lang: now, answer: null }]);
    let answer: Answer;
    try {
      const { net, index } = await understand();
      const e = withTeam ?? mine ?? (saved ? await team.current?.data.catch(() => null) : null) ?? null;
      const solve = (settings: Record<string, unknown>) => {
        const body = JSON.stringify({ squad: e!.squad, bank: e!.bank, ft: e!.ft, sell: e!.sell, horizon: world.gws.length, risk: "balanced", ...settings });
        const known = plans.current.get(body);
        if (known) return known;
        setSlow(true);
        const plan = json<Solved>("/api/optimize", { method: "POST", headers: { "Content-Type": "application/json" }, body }, "The optimiser is not reachable.");
        plans.current.set(body, plan);
        plan.catch(() => plans.current.delete(body));
        return plan;
      };
      const r = await reply(text, now, (masked) => guess(masked, net), { world, index, entry: e, solve }, memory.current, as);
      memory.current = r.memory;
      answer = r.answer;
    } catch (err) {
      answer = { title: WORDS[now].failed, text: [(err as Error).message] };
    }
    setTurns((all) => all.map((t) => (t.id === id ? { ...t, answer } : t)));
  }

  // the new question goes to the top of the screen, its answer below it
  const count = turns.length;
  useEffect(() => {
    if (!count) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.current?.lastElementChild?.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
  }, [count]);

  const byId = useMemo(() => new Map(world.players.map((p) => [p.id, p])), [world]);
  const last = turns.at(-1);

  return (
    <div className="mx-auto w-full max-w-3xl">
      <div className="flex min-h-14 items-center gap-3 rounded-full bg-stand pr-2 pl-5 text-base text-chalk-2">
        <p className="min-w-0 flex-1 truncate" aria-live="polite">
          {mine ? (
            <>
              Team <span className="font-semibold text-chalk">{mine.team}</span>
            </>
          ) : loading ? (
            "Reading your team from FPL"
          ) : (
            "No team yet"
          )}
        </p>
        <button type="button" onClick={() => setAdding(!adding)} aria-expanded={adding} className="min-h-11 shrink-0 rounded-full px-4 font-semibold text-chalk hover:bg-stand-2">
          {mine ? "Change" : "Add my team"}
          {mine && <span className="sr-only"> team</span>}
        </button>
      </div>
      {adding && (
        <div className="mt-3">
          <EntryForm
            busy={loading}
            label="Use this team"
            onCancel={() => setAdding(false)}
            onSubmit={async (id) => {
              const e = await load(id);
              if (e) setAdding(false);
              return e != null;
            }}
          />
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 rounded-lg bg-flare/16 px-4 py-3 text-base text-chalk">
          {error}
        </p>
      )}

      {!count && (
        <div className="mt-8" lang={first}>
          <h2 className="heading text-2xl text-chalk">{words.start}</h2>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {starters(first, mine != null).map((q) => (
              <li key={q}>
                <button type="button" onClick={() => void ask(q)} className="flex min-h-16 w-full items-center rounded-md bg-stand px-5 py-3 text-left text-lg font-semibold text-chalk hover:bg-stand-2">
                  {q}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div role="log" aria-label="Conversation" aria-busy={busy}>
        {/* the last turn fills the screen, so that its question can reach the top */}
        <ol ref={list} className="grid gap-10 pt-8 [&>li:last-child]:min-h-[calc(100svh-15rem)]">
          {turns.map((t) => (
            <li key={t.id} lang={t.lang} className="scroll-mt-4 lg:scroll-mt-24">
              <p className="ml-auto w-fit max-w-[85%] rounded-[1.375rem] bg-chalk px-5 py-2.5 text-lg wrap-anywhere text-night">{t.question}</p>
              {t.answer ? (
                <div className="mt-6">
                  <AnswerView answer={t.answer} byId={byId} world={world} kits={kits} lang={t.lang} />
                  {t === last && t.answer.needTeam && (
                    <div className="mt-5" lang="en">
                      <EntryForm
                        busy={loading}
                        label="Answer with my team"
                        onSubmit={async (id) => {
                          const e = await load(id);
                          if (e) void ask(t.question, t.as, e);
                          return e != null;
                        }}
                      />
                    </div>
                  )}
                  {t === last && t.answer.next && (
                    <ul className="mt-6 flex flex-wrap gap-2">
                      {t.answer.next.map((n) => (
                        <li key={n.text}>
                          <button type="button" onClick={() => void ask(n.text, n.as)} className="btn-2 text-left">
                            {n.text}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <div className="mt-6">
                  <p className="text-base text-chalk-2">{slow ? words.plan : words.think}</p>
                  <div className="mt-3 h-1 max-w-60 overflow-hidden rounded-full bg-stand-2" aria-hidden>
                    <div className="h-full w-1/3 animate-[slide_1.4s_ease-in-out_infinite] rounded-full bg-chalk" />
                  </div>
                </div>
              )}
            </li>
          ))}
        </ol>
      </div>

      <form
        lang={lang}
        onSubmit={(ev) => {
          ev.preventDefault();
          void ask(typed);
        }}
        className="sticky bottom-[calc(var(--tab-h)+env(safe-area-inset-bottom)+0.75rem)] z-30 mt-6 lg:bottom-6"
      >
        <div className="flex items-center gap-2 rounded-full bg-stand-2 p-1.5 shadow-[0_0_0_0.75rem_var(--color-night)] focus-within:outline-2 focus-within:outline-chalk">
          <label className="min-w-0 flex-1">
            <span className="sr-only">{words.ask}</span>
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={words.ask}
              maxLength={200}
              autoComplete="off"
              enterKeyHint="send"
              className="min-h-11 w-full bg-transparent px-4 text-lg text-chalk outline-none placeholder:text-chalk-3"
            />
          </label>
          <button type="submit" disabled={busy || !typed.trim()} className="grid size-11 shrink-0 place-items-center rounded-full bg-chalk text-night disabled:bg-stand disabled:text-chalk-3">
            <ArrowUp className="size-5" aria-hidden />
            <span className="sr-only">{words.send}</span>
          </button>
        </div>
      </form>
      <p className="mt-6 text-sm text-pretty text-chalk-3">
        A small model trained for this site reads your question on your own device: what you type is not sent anywhere. It can misread a question, and projections are averages, not promises.
      </p>
    </div>
  );
}
