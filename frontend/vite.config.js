
import path from "path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],

  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },

  server: {
    host: "127.0.0.1",
    port: 5173,

    allowedHosts: [
      "abdomen-delicate-coexist.ngrok-free.dev",
    ],

    proxy: {
      "/api": {
        target: "http://127.0.0.1:3002",
        changeOrigin: true,
      },

      "/auth": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },

      "/lectors": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },

      "/availability": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },

      "/monthly-forms": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },

      "/frozen-dates": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },

      "/mass-slots": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },

      "/assignments": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },

      "/google-forms": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },

      "/sunday-slots": {
        target: "http://127.0.0.1:8000",
        changeOrigin: true,
      },
    },
  },
});
