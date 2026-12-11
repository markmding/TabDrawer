import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  build: {
    outDir: resolve("dist"),
    emptyOutDir: false,
    target: "es2022",
    minify: false,
    lib: {
      entry: resolve("src/background/index.ts"),
      formats: ["iife"],
      name: "TabDrawerBackground",
      fileName: () => "background.js",
    },
    rollupOptions: {
      output: { extend: true },
    },
  },
});
