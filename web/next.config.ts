import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // the entry route reads the squad's player profiles (lot 4): ship them with its server function
  outputFileTracingIncludes: {
    "/api/entry/\\[id\\]": ["./data/players/*.json", "./data/players.json", "./data/meta.json"],
    // lots 8 and 9: the live routes read the squad rules from the snapshot metadata
    "/api/live/\\[id\\]": ["./data/meta.json"],
    "/api/league/\\[id\\]": ["./data/meta.json"],
    "/api/importance/\\[id\\]": ["./data/meta.json"],
    "/api/gameweek": ["./data/meta.json"],
  },
  images: {
    remotePatterns: [
      new URL("https://resources.premierleague.com/premierleague25/photos/players/**"),
      new URL("https://resources.premierleague.com/premierleague/photos/players/**"),
      new URL("https://resources.premierleague.com/premierleague25/badges/**"),
    ],
    qualities: [75],
  },
  // The optimiser is a Python function (web/api/optimize.py) on Vercel. Locally, `npm run api` serves the
  // same handler on :8787 and this rewrite forwards to it.
  async rewrites() {
    return isDev ? [{ source: "/api/optimize", destination: "http://127.0.0.1:8787/api/optimize" }] : [];
  },
};

export default nextConfig;
