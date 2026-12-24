import {
  DataError,
  IMPORT_PARSE_LIMITS,
  MAX_CATEGORY_NAME_LENGTH,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_NODES,
  MAX_LINK_URL_LENGTH,
  SCHEMA_VERSION,
  clampLinkTitle,
  newId,
  nowMs,
  parseImportTree,
  parseLibrary,
  utf8ByteLength,
  type Category,
  type Library,
  type Link,
  type Stash,
} from "./model";
import { systemCategory } from "./library";
import { sanitizeFaviconUrl } from "./url";

export interface ExportEnvelope {
  schemaVersion: number;
  categories: Category[];
  stashes: Stash[];
  /** Nodes the parser had to skip; counted into the import summary. */
  invalid: number;
}

export interface ImportSummary {
  categories: number;
  stashes: number;
  links: number;
  skipped: number;
}

export interface ExportUsage {
  nodes: number;
  bytes: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function serializeContent(categories: Category[], stashes: Stash[], at: number): string {
  return JSON.stringify(
    {
      app: "TabDrawer",
      schemaVersion: SCHEMA_VERSION,
      exported_at_ms: at,
      categories,
      stashes,
    },
    (key, value: unknown) =>
      key === "favicon_url" && typeof value === "string" ? sanitizeFaviconUrl(value) : value,
    2,
  );
}

export function serializeLibrary(lib: Library, at = nowMs()): string {
  return serializeContent(lib.categories, lib.stashes, at);
}

/**
 * Size and node usage of the data an export would contain. Trash is excluded,
 * matching the export format. Used before persisting mutations so the library
 * can never grow past what a fresh install is allowed to import.
 */
export function exportUsage(lib: Library, at = nowMs()): ExportUsage {
  let nodes = lib.stashes.length;
  const walk = (categories: Category[]): void => {
    for (const category of categories) {
      nodes += 1 + category.links.length;
      walk(category.categories);
    }
  };
  walk(lib.categories);
  // Exact serialized size is required because JSON escaping (quotes,
  // backslashes, control characters) can exceed the raw string byte sum.
  const bytes = utf8ByteLength(serializeLibrary(lib, at));
  return { nodes, bytes };
}

export function exceedsLibraryCapacity(after: ExportUsage, before: ExportUsage): boolean {
  return (
    (after.nodes > MAX_IMPORT_NODES && after.nodes > before.nodes) ||
    (after.bytes > MAX_IMPORT_BYTES && after.bytes > before.bytes)
  );
}

/** Per-category export: only the stashes referenced inside the subtree travel. */
export function serializeCategory(category: Category, stashes: Stash[] = [], at = nowMs()): string {
  const used = new Set<string>();
  const collect = (node: Category): void => {
    for (const link of node.links) if (link.stash_id) used.add(link.stash_id);
    for (const child of node.categories) collect(child);
  };
  collect(category);
  return serializeContent(
    [category],
    stashes.filter((stash) => used.has(stash.id)),
    at,
  );
}

export function serializeFlatLibrary(lib: Library, at = nowMs()): string {
  const stashNames = new Map(lib.stashes.map((stash) => [stash.id, stash.name]));
  const links: Array<Record<string, unknown>> = [];

  const walk = (categories: Category[], path: string[]): void => {
    for (const category of categories) {
      const nextPath = [...path, category.name];
      for (const link of category.links) {
        links.push({
          title: link.title,
          url: link.url,
          favicon_url: sanitizeFaviconUrl(link.favicon_url),
          favicon: link.favicon,
          captured_at_ms: link.captured_at_ms,
          category_path: nextPath,
          ...(link.notes ? { notes: link.notes } : {}),
          ...(link.icon ? { icon: link.icon } : {}),
          ...(link.stash_id && stashNames.has(link.stash_id)
            ? { stash_name: stashNames.get(link.stash_id) }
            : {}),
        });
      }
      walk(category.categories, nextPath);
    }
  };

  walk(lib.categories, []);
  return JSON.stringify(
    {
      app: "TabDrawer",
      format: "flat",
      schemaVersion: SCHEMA_VERSION,
      exported_at_ms: at,
      exported_at: new Date(at).toISOString(),
      links,
    },
    null,
    2,
  );
}

export function parseExportValue(input: unknown): ExportEnvelope {
  if (!isRecord(input) || input.app !== "TabDrawer") throw new DataError("E_BAD_FILE");
  if (input.format === "flat") throw new DataError("E_IMPORT_FLAT");

  const version = input.schemaVersion;
  if (typeof version !== "number" || !Number.isInteger(version)) {
    throw new DataError("E_BAD_FILE");
  }
  if (version > SCHEMA_VERSION) throw new DataError("E_SCHEMA_NEWER");
  if (version < 1) throw new DataError("E_BAD_FILE");

  if (version < 4) {
    // v1–v3 kept groups nested in categories; parseLibrary converts them.
    const legacy = parseLibrary(input, IMPORT_PARSE_LIMITS);
    return {
      schemaVersion: version,
      categories: legacy.categories,
      stashes: legacy.stashes,
      invalid: legacy.quarantine?.length ?? 0,
    };
  }

  const report = parseImportTree(input, IMPORT_PARSE_LIMITS);
  return {
    schemaVersion: version,
    categories: report.categories,
    stashes: report.stashes,
    invalid: report.quarantine.length,
  };
}

export function parseExport(text: string): ExportEnvelope {
  // Strip a UTF-8 BOM, which Windows editors commonly prepend to JSON files.
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    throw new DataError("E_BAD_FILE");
  }
  return parseExportValue(raw);
}

function validLink(link: Link): boolean {
  return link.url.trim().length > 0 && link.url.length <= MAX_LINK_URL_LENGTH;
}

function collectStashRefs(category: Category, out: Set<string>): void {
  for (const link of category.links) {
    if (validLink(link) && link.stash_id) out.add(link.stash_id);
  }
  for (const child of category.categories) collectStashRefs(child, out);
}

function importEnvelope(lib: Library, envelope: ExportEnvelope, at: number): ImportSummary {
  const { categories, stashes, invalid } = envelope;
  const summary: ImportSummary = { categories: 0, stashes: 0, links: 0, skipped: invalid };

  const referenced = new Set<string>();
  for (const category of categories) collectStashRefs(category, referenced);

  // Reuse the freshly parsed objects in place: re-cloning the whole tree here
  // doubled memory and CPU for large imports.
  const remap = new Map<string, string>();
  const importedStashes: Stash[] = [];
  for (const stash of stashes) {
    if (!referenced.has(stash.id)) continue;
    const oldId = stash.id;
    stash.id = newId();
    stash.name = stash.name.slice(0, MAX_CATEGORY_NAME_LENGTH);
    stash.at_ms = stash.at_ms || at;
    remap.set(oldId, stash.id);
    importedStashes.push(stash);
    summary.stashes += 1;
  }

  const adoptLinks = (links: Link[]): Link[] => {
    const kept: Link[] = [];
    for (const link of links) {
      if (!validLink(link)) {
        summary.skipped += 1;
        continue;
      }
      link.id = newId();
      link.title = clampLinkTitle(link.title, link.url);
      link.captured_at_ms = link.captured_at_ms || at;
      link.stash_id = link.stash_id ? (remap.get(link.stash_id) ?? null) : null;
      kept.push(link);
      summary.links += 1;
    }
    return kept;
  };

  const adoptCategory = (category: Category): Category => {
    category.id = newId();
    category.name = category.name.slice(0, MAX_CATEGORY_NAME_LENGTH);
    category.is_system = false;
    category.created_at_ms = at;
    category.categories = category.categories.map((child) => adoptCategory(child));
    category.links = adoptLinks(category.links);
    summary.categories += 1;
    return category;
  };

  const targetSystem = systemCategory(lib);
  const mergeSystem = (source: Category): void => {
    for (const child of source.categories) {
      targetSystem.categories.push(adoptCategory(child));
    }
    targetSystem.links.push(...adoptLinks(source.links));
  };

  const imported: Category[] = [];
  for (const category of categories) {
    if (category.is_system) {
      mergeSystem(category);
      continue;
    }
    imported.push(adoptCategory(category));
  }

  if (summary.links === 0) throw new DataError("E_IMPORT_EMPTY");

  lib.categories.push(...imported);
  lib.stashes.push(...importedStashes);
  return summary;
}

export function importLibrary(lib: Library, text: string, at = nowMs()): ImportSummary {
  return importEnvelope(lib, parseExport(text), at);
}

export function importLibraryValue(lib: Library, raw: unknown, at = nowMs()): ImportSummary {
  return importEnvelope(lib, parseExportValue(raw), at);
}
