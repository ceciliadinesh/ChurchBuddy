import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,
    proxy: {
      "/auth": {
        target: "http://127.0.0.1:8002",
        changeOrigin: true
      },
      "/monthly-forms": {
        target: "http://127.0.0.1:8002",
        changeOrigin: true
      },
      "/lectors": {
        target: "http://127.0.0.1:8002",
        changeOrigin: true
      },
      "/api": {
        target: "http://127.0.0.1:3003",
        changeOrigin: true
      }
    }
  }
});
