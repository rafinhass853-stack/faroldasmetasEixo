import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  build: {
    rollupOptions: {
      input: { main: "index.html", mobileBases: "mobile-bases.html", mapaPublico: "mapa-publico.html" },
      output: {
        manualChunks: {
          firebase: ["firebase/app", "firebase/auth", "firebase/firestore", "firebase/storage"],
          mapas: ["leaflet"],
          graficos: ["recharts"],
          planilhas: ["xlsx"],
        },
      },
    },
  },
  plugins: [react()],
  server: { host: true },
});
