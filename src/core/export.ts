import {
  DataError,
  MAX_IMPORT_DEPTH,
  MAX_IMPORT_NODES,
  SCHEMA_VERSION,
  cloneLink,
  createCategory,
  newId,
  nowMs,
  parseCategoryTree,
  parseLibrary,
  parseStashTree,
  type Category,
  type Library,
  type Link,
  type Stash,
} from "./model";
import { stampShort } from "./datetime";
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

export function parseExport(text: string): ExportEnvelope {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new DataError("E_BAD_FILE");
  }

  if (!isRecord(raw) || raw.app !== "TabDrawer") throw new DataError("E_BAD_FILE");

  const version = typeof raw.schemaVersion === "number" ? raw.schemaVersion : -1;
  if (version > SCHEMA_VERSION) throw new DataError("E_SCHEMA_NEWER");
  if (version < 1) throw new DataError("E_BAD_FILE");

  if (version < 4) {
    // v1–v3 kept groups nested in categories; parseLibrary converts them.
    const legacy = parseLibrary(raw);
    return {
      schemaVersion: version,
      categories: legacy.categories,
      stashes: legacy.stashes,
      invalid: legacy.quarantine?.length ?? 0,
    };
  }

  if (raw.categories !== undefined && !Array.isArray(raw.categories)) {
    throw new DataError("E_BAD_FILE");
  }
  const report = parseCategoryTree(raw.categories, {
    maxDepth: MAX_IMPORT_DEPTH,
    maxNodes: MAX_IMPORT_NODES,
  });
  const stashReport = parseStashTree(raw.stashes, {
    maxDepth: MAX_IMPORT_DEPTH,
    maxNodes: MAX_IMPORT_NODES,
  });

  return {
    schemaVersion: version,
    categories: report.categories,
    stashes: stashReport.stashes,
    invalid: report.quarantine.length + stashReport.quarantine.length,
  };
}

function validLink(link: Link): boolean {
  return link.url.trim().length > 0;
}

function collectStashRefs(category: Category, out: Set<string>): void {
  for (const link of category.links) {
    if (validLink(link) && link.stash_id) out.add(link.stash_id);
  }
  for (const child of category.categories) collectStashRefs(child, out);
}

export function importLibrary(
  lib: Library,
  text: string,
  at = nowMs(),
  suffix?: string,
): ImportSummary {
  const { categories, stashes, invalid } = parseExport(text);
  const summary: ImportSummary = { categories: 0, stashes: 0, links: 0, skipped: invalid };
  const label = suffix?.trim() ? suffix : `（导入 ${stampShort(at)}）`;

  const referenced = new Set<string>();
  for (const category of categories) collectStashRefs(category, referenced);

  const remap = new Map<string, string>();
  const importedStashes: Stash[] = [];
  for (const stash of stashes) {
    if (!referenced.has(stash.id)) continue;
    const copy: Stash = { id: newId(), name: stash.name, at_ms: stash.at_ms || at };
    remap.set(stash.id, copy.id);
    importedStashes.push(copy);
    summary.stashes += 1;
  }

  const cloneLinks = (source: Link[]): Link[] => {
    const links: Link[] = [];
    for (const link of source) {
      if (!validLink(link)) {
        summary.skipped += 1;
        continue;
      }
      const copy = cloneLink(link, at);
      copy.stash_id = link.stash_id ? (remap.get(link.stash_id) ?? null) : null;
      links.push(copy);
      summary.links += 1;
    }
    return links;
  };

  const cloneCategory = (source: Category, root: boolean): Category => {
    const category = createCategory(root ? `${source.name}${label}` : source.name, {
      createdAt: at,
    });
    category.is_system = false;
    category.categories = source.categories.map((child) => cloneCategory(child, false));
    category.links = cloneLinks(source.links);
    summary.categories += 1;
    return category;
  };

  const targetSystem = systemCategory(lib);
  const mergeSystem = (source: Category): void => {
    for (const child of source.categories) {
      targetSystem.categories.push(cloneCategory(child, false));
    }
    targetSystem.links.push(...cloneLinks(source.links));
  };

  const imported: Category[] = [];
  for (const category of categories) {
    if (category.is_system) {
      mergeSystem(category);
      continue;
    }
    imported.push(cloneCategory(category, true));
  }

  if (summary.links === 0) throw new DataError("E_IMPORT_EMPTY");

  lib.categories.push(...imported);
  lib.stashes.push(...importedStashes);
  return summary;
}
