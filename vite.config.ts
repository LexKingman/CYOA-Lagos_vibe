import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      includeAssets: ["icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png"],
      manifest: {
        name: "Lagos",
        short_name: "Lagos",
        description: "A choose-your-own-adventure novel set in Lagos.",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "portrait",
        background_color: "#f6f1e7",
        theme_color: "#221e19",
        categories: ["books", "games"],
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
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
