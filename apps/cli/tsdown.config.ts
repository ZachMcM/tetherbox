import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["src/main.ts"],
  platform: "node",
  target: "node22",
  format: "esm",
  deps: {
    alwaysBundle: [/.*/],
    onlyBundle: false,
  },
});
