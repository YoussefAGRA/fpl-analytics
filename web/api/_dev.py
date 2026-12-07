"""Local stand-in for the Vercel Python function: `npm run api` serves POST /api/optimize on 127.0.0.1:8787.
`next dev` rewrites /api/optimize there (see next.config.ts). Run it with the engine's Python, which has PuLP."""
from http.server import ThreadingHTTPServer

from optimize import handler

if __name__ == "__main__":
    srv = ThreadingHTTPServer(("127.0.0.1", 8787), handler)
    print("optimizer API on http://127.0.0.1:8787/api/optimize")
    srv.serve_forever()
