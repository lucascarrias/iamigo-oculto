import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `base` vem de VITE_BASE para servir o build em qualquer subcaminho (hospedagem estática).
export default defineConfig({
  base: process.env.VITE_BASE ?? "/",
  plugins: [react()],
});
