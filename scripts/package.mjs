import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";

const root = resolve(".");
const version = readFileSync(resolve(root, "VERSION"), "utf8").trim();
const releaseDir = resolve(root, "release");
const webExt = resolve(root, "node_modules/web-ext/bin/web-ext.js");

if (!existsSync(webExt)) {
  console.error("web-ext is not installed");
  process.exit(1);
}
if (!existsSync(resolve(root, "dist/manifest.json"))) {
  console.error("dist/ is missing; run npm run build first");
  process.exit(1);
}

mkdirSync(releaseDir, { recursive: true });

const chromeName = `tabdrawer_chrome_${version}.zip`;
const firefoxName = `tabdrawer_firefox_${version}.xpi`;
const edgeName = `tabdrawer_edge_${version}.zip`;
const sourceName = `tabdrawer_firefox_${version}_source.zip`;
const checksumName = `TabDrawer_sha256_${version}.txt`;

// Keep earlier releases on disk: rebuild only this version's artifacts, so a
// package already submitted for review stays available for reference.
for (const name of [chromeName, edgeName, firefoxName, sourceName, checksumName]) {
  rmSync(resolve(releaseDir, name), { force: true });
}

/**
 * Each store gets a manifest with only the background keys it understands:
 * Chromium rejects `background.scripts` under MV3, and Firefox warns about
 * `background.service_worker`. Build from a staged copy so the shared dist/
 * (used for local two-browser loading) is never mutated.
 */
function stageDistribution(stripKey) {
  const dir = mkdtempSync(join(tmpdir(), "tabdrawer-pkg-"));
  cpSync(resolve(root, "dist"), dir, { recursive: true });
  const manifestPath = join(dir, "manifest.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  delete manifest.background[stripKey];
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return dir;
}

const chromiumDist = stageDistribution("scripts");
const firefoxDist = stageDistribution("service_worker");
try {
  for (const name of [chromeName, firefoxName]) {
    execFileSync(
      process.execPath,
      [
        webExt,
        "build",
        "--source-dir",
        name === chromeName ? chromiumDist : firefoxDist,
        "--artifacts-dir",
        "release",
        "--filename",
        name,
        "--overwrite-dest",
      ],
      { cwd: root, stdio: "inherit" },
    );
  }

  copyFileSync(resolve(releaseDir, chromeName), resolve(releaseDir, edgeName));
} finally {
  rmSync(chromiumDist, { recursive: true, force: true });
  rmSync(firefoxDist, { recursive: true, force: true });
}

/**
 * Deterministic minimal ZIP writer. `web-ext build` requires a manifest at the
 * archive root, but the AMO source bundle is the repository itself (its manifest
 * lives in src/), so the archive is written directly with a fixed timestamp to
 * keep the result reproducible.
 */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function writeZip(target, entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  const dosTime = 0;
  const dosDate = (1 << 5) | 1; // 1980-01-01, fixed so the archive is reproducible

  for (const entry of entries) {
    const name = Buffer.from(entry.name.replaceAll("\\", "/"), "utf8");
    const data = entry.data;
    const compressed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, name, compressed);

    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(0, 8);
    directory.writeUInt16LE(8, 10);
    directory.writeUInt16LE(dosTime, 12);
    directory.writeUInt16LE(dosDate, 14);
    directory.writeUInt32LE(crc, 16);
    directory.writeUInt32LE(compressed.length, 20);
    directory.writeUInt32LE(data.length, 24);
    directory.writeUInt16LE(name.length, 28);
    directory.writeUInt16LE(0, 30);
    directory.writeUInt16LE(0, 32);
    directory.writeUInt16LE(0, 34);
    directory.writeUInt16LE(0, 36);
    directory.writeUInt32LE(0, 38);
    directory.writeUInt32LE(offset, 42);
    central.push(directory, name);

    offset += local.length + name.length + compressed.length;
  }

  const centralBuffer = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuffer.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);

  writeFileSync(target, Buffer.concat([...parts, centralBuffer, end]));
}

/**
 * Everything needed to rebuild the extension from source: the same file set the
 * public source repository ships (no docs, tests, CI or prototype).
 */
const SOURCE_FILES = [
  ".editorconfig",
  ".gitattributes",
  ".gitignore",
  ".npmrc",
  "CHANGELOG.md",
  "LICENSE",
  "README.md",
  "README.en.md",
  "TabDrawer-icon.png",
  "VERSION",
  "package.json",
  "package-lock.json",
  // All build/verify tooling: build, version sync, Firefox lint, packaging.
  "scripts",
  "tsconfig.json",
  "vite.config.ts",
  "vite.background.config.ts",
  "src",
];

function collectSources() {
  const entries = [];
  const walk = (relative) => {
    const full = resolve(root, relative);
    if (!existsSync(full)) return;
    if (statSync(full).isDirectory()) {
      for (const child of readdirSync(full)) walk(`${relative}/${child}`);
      return;
    }
    entries.push({ name: relative.replaceAll("\\", "/"), data: readFileSync(full) });
  };
  for (const relative of SOURCE_FILES) walk(relative);

  // The privacy statement lives under docs/ in this repo but ships at the root.
  if (!entries.some((entry) => entry.name === "PRIVACY.md")) {
    entries.push({ name: "PRIVACY.md", data: readFileSync(resolve(root, "docs/PRIVACY.md")) });
  }

  return entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

const sourceEntries = collectSources();
writeZip(resolve(releaseDir, sourceName), sourceEntries);
console.log(`${sourceName}: ${sourceEntries.length} source files`);

const packages = [
  { name: chromeName, chromium: true },
  { name: edgeName, chromium: true },
  { name: firefoxName, chromium: false },
  { name: sourceName, kind: "source" },
];

function readEntries(buffer) {
  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error("ZIP end-of-central-directory not found");

  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const entries = [];

  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error("Invalid ZIP central directory entry");
    }
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
    entries.push({ name, method, compressedSize, localOffset });
    offset += 46 + nameLength + extraLength + commentLength;
  }

  return entries;
}

function readEntry(buffer, entry) {
  const local = entry.localOffset;
  if (buffer.readUInt32LE(local) !== 0x04034b50) {
    throw new Error(`Invalid local header for ${entry.name}`);
  }
  const nameLength = buffer.readUInt16LE(local + 26);
  const extraLength = buffer.readUInt16LE(local + 28);
  const start = local + 30 + nameLength + extraLength;
  const data = buffer.subarray(start, start + entry.compressedSize);
  return entry.method === 8 ? inflateRawSync(data) : data;
}

const required = [
  "manifest.json",
  "background.js",
  "ui/library/index.html",
  "ui/options/index.html",
  "_locales/zh_CN/messages.json",
  "_locales/en/messages.json",
  "icons/icon-128.png",
];

const hashes = [];
for (const item of packages) {
  const file = resolve(releaseDir, item.name);
  const buffer = readFileSync(file);
  const entries = readEntries(buffer);
  const names = new Set(entries.map((entry) => entry.name));

  if (item.kind === "source") {
    // AMO source bundle: a buildable repo tree, never build output or deps.
    for (const name of ["package.json", "src/manifest.json", "vite.config.ts"]) {
      if (!names.has(name)) throw new Error(`${item.name} is missing ${name}`);
    }
    if ([...names].some((name) => name.startsWith("dist/") || name.startsWith("node_modules/"))) {
      throw new Error(`${item.name} accidentally contains build output`);
    }
    const sourceManifest = entries.find((entry) => entry.name === "src/manifest.json");
    const manifest = JSON.parse(readEntry(buffer, sourceManifest).toString("utf8"));
    if (manifest.version !== version) {
      throw new Error(`${item.name} manifest version ${manifest.version} != ${version}`);
    }

    const sourceDigest = createHash("sha256").update(buffer).digest("hex");
    hashes.push(`${sourceDigest}  ${item.name}`);
    console.log(`${item.name}: ${entries.length} entries, source ${manifest.version}`);
    continue;
  }

  for (const name of required) {
    if (!names.has(name)) throw new Error(`${item.name} is missing ${name}`);
  }
  if ([...names].some((name) => name.startsWith("src/"))) {
    throw new Error(`${item.name} accidentally contains src/`);
  }

  const manifestEntry = entries.find((entry) => entry.name === "manifest.json");
  const manifest = JSON.parse(readEntry(buffer, manifestEntry).toString("utf8"));
  if (manifest.version !== version) {
    throw new Error(`${item.name} manifest version ${manifest.version} != ${version}`);
  }

  // The two manifest flavours are the whole point of the split package step;
  // assert them here so a manual checklist item cannot silently rot.
  const background = manifest.background ?? {};
  if (item.chromium) {
    if (!background.service_worker) {
      throw new Error(`${item.name} is missing background.service_worker`);
    }
    if ("scripts" in background) {
      throw new Error(`${item.name} must not ship background.scripts (MV3 stores reject it)`);
    }
  } else {
    if (!Array.isArray(background.scripts) || background.scripts.length === 0) {
      throw new Error(`${item.name} is missing background.scripts`);
    }
    if ("service_worker" in background) {
      throw new Error(`${item.name} must not ship background.service_worker (Firefox ignores it)`);
    }
    if (!manifest.browser_specific_settings?.gecko?.id) {
      throw new Error(`${item.name} is missing a gecko id`);
    }
  }

  const digest = createHash("sha256").update(buffer).digest("hex");
  hashes.push(`${digest}  ${item.name}`);
  console.log(`${item.name}: ${entries.length} entries, manifest ${manifest.version}`);
}

const checksumFile = resolve(releaseDir, checksumName);
writeFileSync(checksumFile, `${hashes.join("\n")}\n`);
console.log(`checksums: ${checksumFile}`);
