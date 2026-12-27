import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FPL Edge",
    short_name: "FPL Edge",
    description: "Fantasy Premier League projections, captaincy, transfers and fixtures, tested against five seasons.",
    start_url: "/",
    display: "standalone",
    background_color: "#050708",
    theme_color: "#050708",
    orientation: "portrait",
    icons: [
      { src: "/icon/192?edge=2", sizes: "192x192", type: "image/png" },
      { src: "/icon/512?edge=2", sizes: "512x512", type: "image/png" },
      { src: "/icon/512?edge=2", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
