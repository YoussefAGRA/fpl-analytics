import { expect, test } from "@playwright/test";
import { fplGet } from "../src/lib/fpl-request";

test("critical FPL reads recover once and never retry a denial, missing team or rate limit", async ({ isMobile }) => {
  test.skip(isMobile, "server only");
  const original = globalThis.fetch;
  const path = "/entry/123/event/18/picks/";
  try {
    for (const status of [403, 404, 429, 503]) {
      let count = 0;
      globalThis.fetch = async () => ++count === 1 ? new Response(null, { status }) : Response.json({ ok: true });
      if (status === 503) {
        await expect(fplGet(path, true)).resolves.toEqual({ok:true});
        expect(count).toBe(2);
      } else {
        await expect(fplGet(path, true)).rejects.toMatchObject({status,source:"picks"});
        expect(count).toBe(1);
      }
    }
    let calls = 0;
    globalThis.fetch = async () => { calls++; return new Response("not JSON"); };
    await expect(fplGet("/bootstrap-static/", true)).rejects.toMatchObject({source:"bootstrap-static",reason:"invalid-json"});
    expect(calls).toBe(2);
    await expect(fplGet(path)).rejects.toMatchObject({source:"picks"});
    expect(calls).toBe(3);
  } finally {
    globalThis.fetch = original;
  }
});
