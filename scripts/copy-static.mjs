import { cpSync, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const dist = resolve("dist");
mkdirSync(dist, { recursive: true });

cpSync(resolve("src/manifest.json"), resolve(dist, "manifest.json"));
cpSync(resolve("src/_locales"), resolve(dist, "_locales"), { recursive: true });

const icons = resolve("src/icons");
if (existsSync(icons)) {
  cpSync(icons, resolve(dist, "icons"), { recursive: true });
}

console.log("static assets copied to dist/");
