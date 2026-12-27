import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "MessMate - mess meal manager",
    short_name: "MessMate",
    description: "Meals, market duty, expenses and month-end accounts for a shared mess.",
    start_url: "/home",
    display: "standalone",
    background_color: "#fafaf9",
    theme_color: "#047857",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
