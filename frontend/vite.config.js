import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Mọi request /api được chuyển sang backend FastAPI ở cổng 8000
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://localhost:8000", changeOrigin: true, timeout: 180000, proxyTimeout: 180000 },
    },
  },
});
