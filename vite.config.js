import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  build: { rollupOptions: { input: { main: "index.html", mobileBases: "mobile-bases.html", mapaPublico: "mapa-publico.html" } } }, plugins: [react()], server: { host: true } });