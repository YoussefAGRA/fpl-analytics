const MIN = 60_000;
const HOUR = 60 * MIN;

/**
 * How old the projections are, and whether the reader should be told that later team news is missing from them: when
 * they are more than a day old (the robot publishes up to three times a day), or when the deadline is less than six
 * hours away and they were made more than six hours ago.
 */
export function freshness(madeAt: string, now: number, deadline?: string | null) {
  const age = Math.max(0, now - Date.parse(madeAt));
  const left = deadline ? Date.parse(deadline) - now : NaN;
  const count = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  return {
    age:
      age < MIN ? "just now"
      : age < HOUR ? count(Math.floor(age / MIN), "minute")
      : age < 48 * HOUR ? count(Math.floor(age / HOUR), "hour")
      : count(Math.floor(age / (24 * HOUR)), "day"),
    late: age >= 24 * HOUR || (left > 0 && left <= 6 * HOUR && age >= 6 * HOUR),
  };
}
