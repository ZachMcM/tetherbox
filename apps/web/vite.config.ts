import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const apiTarget = process.env.VITE_API_TARGET ?? "http://127.0.0.1:8788";

export default defineConfig({
  plugins: [
    tanstackRouter({
      target: "react",
      autoCodeSplitting: true,
      routesDirectory: "./src/routes",
      generatedRouteTree: "./src/routeTree.gen.ts",
    }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      "@": resolve(import.meta.dirname, "./src"),
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: apiTarget,
        changeOrigin: true,
        xfwd: true,
        ws: true,
        // The proxy forwards the original host for HTTP requests but not for WebSocket upgrades,
        // and the daemon compares it with the page's origin.
        configure: (proxy) => {
          proxy.on("proxyReqWs", (proxyRequest, request) => {
            if (request.headers.host !== undefined) {
              proxyRequest.setHeader("x-forwarded-host", request.headers.host);
            }
          });
        },
      },
    },
  },
});
