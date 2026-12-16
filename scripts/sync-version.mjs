import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(".");
const checkOnly = process.argv.includes("--check");
const versionFile = resolve(root, "VERSION");

if (!existsSync(versionFile)) {
  console.error("VERSION file is missing");
  process.exit(1);
}

const version = readFileSync(versionFile, "utf8").trim();
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error(`VERSION is not a valid version: ${version}`);
  process.exit(1);
}

const jsonTargets = [
  {
    path: resolve(root, "package.json"),
    get: (value) => value.version,
    set: (value, next) => {
      value.version = next;
    },
  },
  {
    path: resolve(root, "src/manifest.json"),
    get: (value) => value.version,
    set: (value, next) => {
      value.version = next;
    },
  },
];

const drift = [];

for (const target of jsonTargets) {
  const raw = JSON.parse(readFileSync(target.path, "utf8"));
  const current = target.get(raw);
  if (current !== version) {
    drift.push(`${target.path}: ${String(current)} -> ${version}`);
    if (!checkOnly) {
      target.set(raw, version);
      writeFileSync(target.path, `${JSON.stringify(raw, null, 2)}\n`);
    }
  }
}

const lockPath = resolve(root, "package-lock.json");
if (existsSync(lockPath)) {
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  const lockRoot = lock.packages?.[""];
  if (lock.version !== version || lockRoot?.version !== version) {
    drift.push(
      `package-lock.json: ${String(lock.version)}/${String(lockRoot?.version)} -> ${version}`,
    );
    if (!checkOnly) {
      lock.version = version;
      if (lockRoot) lockRoot.version = version;
      writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
    }
  }
}

const changelogPath = resolve(root, "CHANGELOG.md");
if (!existsSync(changelogPath)) {
  console.error("CHANGELOG.md is missing");
  process.exit(1);
}
const changelog = readFileSync(changelogPath, "utf8");
const heading = new RegExp(`^## \\[${version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\]`, "m");
if (!heading.test(changelog)) {
  console.error(`CHANGELOG.md is missing a "## [${version}]" section`);
  process.exit(1);
}

if (checkOnly && drift.length > 0) {
  console.error("Version drift detected:");
  for (const item of drift) console.error(`- ${item}`);
  process.exit(1);
}

if (checkOnly) {
  console.log(`version ${version} is consistent`);
} else {
  console.log(
    drift.length > 0
      ? `synced ${drift.length} file(s) to ${version}`
      : `version ${version} already consistent`,
  );
}
