import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      includeAssets: ["icons/icon.svg", "icons/maskable.svg", "icons/apple-touch-icon.png"],
      manifest: {
        name: "Of Kin and Gold: The Lagos Interactive Thriller",
        short_name: "Kin & Gold",
        description: "An interactive Lagos thriller. Your choices shape the mission.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "portrait",
        background_color: "#f6f1e7",
        theme_color: "#221e19",
        categories: ["books", "games"],
        icons: [
          { src: "/icons/icon.svg", sizes: "any", type: "image/svg+xml" },
          { src: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
          { src: "/icons/maskable.svg", sizes: "any", type: "image/svg+xml", purpose: "maskable" }
        ]
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,jpg,jpeg,webp,avif,mp3,m4a,ogg,wav,woff2,json}"],
        // Video is never precached: it is large and is played on demand.
        globIgnores: ["**/*.mp4", "**/*.webm", "**/*.mov"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//],
        // Whole story, hints included, is precached: full offline play.
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024
      }
    })
  ],
  server: {
    host: "0.0.0.0"
  }
});
