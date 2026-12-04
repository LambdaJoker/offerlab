import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      // jsPDF 硬依赖旧版 html2canvas；我们只用 html2canvas-pro，复用同一份实现省 ~200KB
      { find: /^html2canvas$/, replacement: "html2canvas-pro" },
    ],
  },
  build: {
    emptyOutDir: true,
  },
  server: {
    proxy: {
      "/api": "http://localhost:8000",
    },
  },
});