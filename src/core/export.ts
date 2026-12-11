import {
  DataError,
  MAX_IMPORT_DEPTH,
  MAX_IMPORT_NODES,
  SCHEMA_VERSION,
  clonePage,
  createCategory,
  newId,
  nowMs,
  parseCategoryList,
  type Category,
  type Group,
  type Library,
  type Page,
} from "./model";
import { systemCategory } from "./library";
import { sanitizeFaviconUrl } from "./url";

export interface ExportEnvelope {
  schemaVersion: number;
  categories: Category[];
}

export interface ImportSummary {
  categories: number;
  groups: number;
  pages: number;
  skipped: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function serializeCategories(categories: Category[], at: number): string {
  return JSON.stringify(
    {
      app: "TabDrawer",
      schemaVersion: SCHEMA_VERSION,
      exported_at_ms: at,
      categories,
    },
    (key, value: unknown) =>
      key === "favicon_url" && typeof value === "string" ? sanitizeFaviconUrl(value) : value,
    2,
  );
}

export function serializeLibrary(lib: Library, at = nowMs()): string {
  return serializeCategories(lib.categories, at);
}

export function serializeCategory(category: Category, at = nowMs()): string {
  return serializeCategories([category], at);
}

export function serializeFlatLibrary(lib: Library, at = nowMs()): string {
  const pages: Array<Record<string, unknown>> = [];

  const walk = (categories: Category[], path: string[]): void => {
    for (const category of categories) {
      const nextPath = [...path, category.name];
      for (const page of category.pages) {
        pages.push({
          title: page.title,
          url: page.url,
          favicon_url: sanitizeFaviconUrl(page.favicon_url),
          favicon: page.favicon,
          captured_at_ms: page.captured_at_ms,
          category_path: nextPath,
        });
      }
      for (const group of category.groups) {
        for (const page of group.pages) {
          pages.push({
            title: page.title,
            url: page.url,
            favicon_url: sanitizeFaviconUrl(page.favicon_url),
            favicon: page.favicon,
            captured_at_ms: page.captured_at_ms,
            category_path: nextPath,
            group_name: group.name,
          });
        }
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
      pages,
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

  const categories = parseCategoryList(raw.categories, {
    maxDepth: MAX_IMPORT_DEPTH,
    maxNodes: MAX_IMPORT_NODES,
  });

  return { schemaVersion: version, categories };
}

function validPage(page: Page): boolean {
  return page.url.trim().length > 0;
}

function stamp(at: number): string {
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getMonth() + 1}-${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function clonePagesForImport(source: Page[], at: number, summary: ImportSummary): Page[] {
  const pages: Page[] = [];
  for (const page of source) {
    if (!validPage(page)) {
      summary.skipped += 1;
      continue;
    }
    pages.push(clonePage(page, at));
    summary.pages += 1;
  }
  return pages;
}

function cloneGroupForImport(group: Group, at: number, summary: ImportSummary): Group {
  summary.groups += 1;
  return {
    id: newId(),
    name: group.name || "未命名",
    created_at_ms: at,
    pages: clonePagesForImport(group.pages, at, summary),
  };
}

function cloneForImport(
  source: Category,
  at: number,
  suffix: string,
  root: boolean,
  summary: ImportSummary,
): Category {
  const category = createCategory(
    root ? `${source.name || "未命名"}${suffix}` : source.name || "未命名",
    {
      createdAt: at,
    },
  );
  category.is_system = false;

  category.categories = source.categories.map((child) =>
    cloneForImport(child, at, suffix, false, summary),
  );
  category.groups = source.groups.map((group) => cloneGroupForImport(group, at, summary));
  category.pages = clonePagesForImport(source.pages, at, summary);

  summary.categories += 1;
  return category;
}

function mergeSystemCategory(
  source: Category,
  target: Category,
  at: number,
  summary: ImportSummary,
): void {
  for (const group of source.groups) {
    target.groups.push(cloneGroupForImport(group, at, summary));
  }
  target.pages.push(...clonePagesForImport(source.pages, at, summary));
  for (const child of source.categories) {
    target.categories.push(cloneForImport(child, at, "", false, summary));
  }
}

export function importLibrary(
  lib: Library,
  text: string,
  at = nowMs(),
  suffix?: string,
): ImportSummary {
  const { categories } = parseExport(text);
  const summary: ImportSummary = { categories: 0, groups: 0, pages: 0, skipped: 0 };
  const label = suffix?.trim() ? suffix : `（导入 ${stamp(at)}）`;
  const targetSystem = systemCategory(lib);
  const imported: Category[] = [];

  for (const category of categories) {
    if (category.is_system) {
      mergeSystemCategory(category, targetSystem, at, summary);
      continue;
    }
    imported.push(cloneForImport(category, at, label, true, summary));
  }

  if (summary.pages === 0) throw new DataError("E_IMPORT_EMPTY");

  lib.categories.push(...imported);
  return summary;
}
