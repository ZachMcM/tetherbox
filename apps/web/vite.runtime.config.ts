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
    rolldownOptions: {
      // lucide-react marks its modules "use client" for React Server Components, which means
      // nothing in this browser-only bundle.
      onwarn(warning, warn) {
        if (warning.code !== "MODULE_LEVEL_DIRECTIVE") {
          warn(warning);
        }
      },
    },
  },
});
