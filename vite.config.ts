import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  root: resolve("src"),
  publicDir: false,
  build: {
    outDir: resolve("dist"),
    emptyOutDir: true,
    target: "es2022",
    rollupOptions: {
      input: {
        library: resolve("src/ui/library/index.html"),
        options: resolve("src/ui/options/index.html"),
      },
    },
  },
});
