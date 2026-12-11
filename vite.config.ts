import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "web",
  plugins: [react()],
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    target: "es2022",
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      // A barra final evita que módulos do frontend como `/api.ts` sejam
      // capturados pelo proxy do Worker.
      "/api/": {
        target: "http://127.0.0.1:8787",
        changeOrigin: true,
      },
    },
  },
});
