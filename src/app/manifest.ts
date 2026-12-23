import type { MetadataRoute } from "next";
import { APP_NAME, APP_SHORT_NAME, TAGLINE } from "@/lib/brand";

/** Native Next.js Web App Manifest so Gapr installs cleanly to iOS/Android Home Screens. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: APP_NAME,
    short_name: APP_SHORT_NAME,
    description: TAGLINE,
    start_url: "/",
    display: "standalone",
    background_color: "#090b10",
    theme_color: "#090b10",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
