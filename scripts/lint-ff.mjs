import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve(".");
const dist = resolve(root, "dist");
const webExt = resolve(root, "node_modules/web-ext/bin/web-ext.js");
const distManifest = join(dist, "manifest.json");

if (!existsSync(webExt)) {
  console.error("web-ext is not installed");
  process.exit(1);
}
if (!existsSync(distManifest)) {
  console.error("dist/ is missing; run npm run build first");
  process.exit(1);
}

/**
 * Lint the Firefox-shaped manifest, not the dual-key dist/.
 *
 * The submitted .xpi drops `background.service_worker` (Firefox ignores it), so
 * linting dist/ would report a warning that can never reach the store. Keeping
 * this gate on the packaged shape means a real Firefox problem still fails.
 */
const staged = mkdtempSync(join(tmpdir(), "tabdrawer-ff-lint-"));
try {
  cpSync(dist, staged, { recursive: true });
  const stagedManifest = join(staged, "manifest.json");
  const manifest = JSON.parse(readFileSync(stagedManifest, "utf8"));
  delete manifest.background.service_worker;
  writeFileSync(stagedManifest, JSON.stringify(manifest, null, 2));

  const run = spawnSync(
    process.execPath,
    [webExt, "lint", "--source-dir", staged, "--output=json"],
    { cwd: root, encoding: "utf8" },
  );

  const raw = (run.stdout ?? "").trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) {
    console.error(run.stderr || raw || "web-ext lint produced no JSON output");
    process.exit(1);
  }

  const result = JSON.parse(raw.slice(start, end + 1));
  const { errors, warnings } = result.summary;
  console.log(`web-ext lint: ${errors} errors, ${warnings} warnings`);
  for (const issue of [...result.errors, ...result.warnings]) {
    console.log(`- ${issue.code}: ${issue.message}`);
  }
  process.exitCode = errors > 0 || warnings > 0 ? 1 : 0;
} finally {
  rmSync(staged, { recursive: true, force: true });
}
