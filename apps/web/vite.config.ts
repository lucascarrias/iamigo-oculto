import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { matchesPlugin } from "./scripts/matches-plugin.ts";

// `base` vem de VITE_BASE para servir o build em qualquer subcaminho (hospedagem estática).
// `matchesPlugin` serve/copia as partidas (ver scripts/matches-plugin.ts).
export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  plugins: [react(), matchesPlugin(fileURLToPath(new URL("../..", import.meta.url)))],
});
