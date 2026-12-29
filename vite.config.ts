// The browser app. server/index.ts runs Vite in middleware mode, so `npm start` is one process, one port.
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  optimizeDeps: { exclude: ["@remotion/media-parser"] },
  worker: { format: "es" },
  // .cache holds the render bundle and proxies; writing its index.html reloaded every open tab mid-export.
  server: { watch: { ignored: ["**/.cache/**"] } },
});
