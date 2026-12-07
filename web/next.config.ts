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
