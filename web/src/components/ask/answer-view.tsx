import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { FDR_BG, FDR_TEXT, KitRow } from "@/components/bits";
import { PlayerPhoto } from "@/components/player-photo";
import type { Answer, Man, World } from "@/lib/assistant/answer";
import type { Lang } from "@/lib/assistant/understand";

/** One answer: the verdict in large type, the reasons, then the players, weeks or fixtures it rests on. */
export function AnswerView({ answer, byId, world, kits, lang }: { answer: Answer; byId: Map<number, Man>; world: World; kits: Record<number, string>; lang: Lang }) {
  const fr = lang === "fr";
  return (
    <div>
      <h2 className="heading text-3xl text-balance wrap-break-word text-chalk lg:text-4xl">{answer.title}</h2>
      {answer.text?.map((line) => (
        <p key={line} className="mt-3 max-w-[62ch] text-lg text-pretty text-chalk-2">
          {line}
        </p>
      ))}

      {!!answer.rows?.length && (
        <ul className="mt-5 grid gap-2">
          {answer.rows.map((r) => {
            const p = byId.get(r.id)!;
            return (
              <li key={r.id}>
                <KitRow color={kits[p.team]} href={`/players/${p.id}`} className="overflow-hidden">
                  <PlayerPhoto src={p.photo} name={p.name} size={46} className="-mb-2 self-end" />
                  <div className="min-w-0 flex-1 py-2">
                    <div className="truncate text-lg font-semibold text-chalk">{p.name}</div>
                    <div className="tab flex flex-wrap gap-x-2 text-xs text-chalk-2">
                      <span>
                        {world.clubs[p.team]?.short} {p.pos}
                      </span>
                      <span>{fr ? `${p.price.toFixed(1).replace(".", ",")} M£` : `£${p.price.toFixed(1)}m`}</span>
                      {r.mine && <span className="font-semibold text-chalk">{fr ? "Dans ton équipe" : "In your team"}</span>}
                    </div>
                    {r.note && <div className="mt-0.5 text-sm text-chalk-2">{r.note}</div>}
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="num text-3xl text-chalk">{r.value}</div>
                    <div className="mt-1 text-xs text-chalk-2">{r.unit}</div>
                  </div>
                </KitRow>
              </li>
            );
          })}
        </ul>
      )}

      {!!answer.lists?.length && (
        <dl className="mt-5 grid gap-px overflow-hidden rounded-lg bg-line">
          {answer.lists.map((l) => (
            <div key={l.label} className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 bg-stand px-4 py-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
              <dt className="text-base font-semibold text-chalk">{l.label}</dt>
              <dd className="tab text-base text-chalk-2">
                {l.items.map((x) => (
                  <div key={x}>{x}</div>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      )}

      {!!answer.runs?.length && (
        <div className="mt-5 grid gap-4">
          {answer.runs.map((r) => (
            <section key={r.name} aria-label={r.name}>
              {answer.runs!.length > 1 && <h3 className="mb-2 text-base font-semibold text-chalk">{r.name}</h3>}
              <ul className="grid grid-cols-6 gap-1">
                {r.weeks.map((w) => (
                  <li key={w.gw} className="text-center">
                    <div className="tab mb-1 text-xs text-chalk-2">GW{w.gw}</div>
                    {w.games.map((g, i) => (
                      <div key={i} className="grid min-h-11 place-content-center rounded-sm text-xs font-semibold not-first:mt-1" style={{ background: FDR_BG[g.rating], color: FDR_TEXT[g.rating] }}>
                        {world.clubs[g.opp]?.short}
                        <span className="font-normal">{g.home ? (fr ? "dom." : "home") : fr ? "ext." : "away"}</span>
                        <span className="sr-only">{fr ? `, difficulté ${g.rating} sur 5` : `, difficulty ${g.rating} of 5`}</span>
                      </div>
                    ))}
                    {!w.games.length && <div className="grid min-h-11 place-content-center rounded-sm bg-stand text-xs text-chalk-3">–</div>}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {answer.link && (
        <Link href={answer.link.href} className="mt-4 inline-flex min-h-11 items-center gap-2 text-base font-semibold text-chalk underline decoration-chalk/35 underline-offset-4 hover:decoration-chalk">
          {answer.link.label}
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      )}
    </div>
  );
}
