import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  publicDir: false,
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  build: {
    outDir: "public",
    emptyOutDir: false,
    lib: {
      entry: resolve(import.meta.dirname, "src/artifact-runtime/main.tsx"),
      formats: ["iife"],
      name: "TetherboxArtifactRuntime",
      fileName: () => "artifact-runtime.js",
    },
  },
});
