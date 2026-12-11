import { sanitizeFaviconUrl } from "./url";

export const SCHEMA_VERSION = 2;
export const SYSTEM_CATEGORY_ID = "uncategorized";
export const SYSTEM_CATEGORY_NAME = "未分类";
export const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_IMPORT_DEPTH = 100;
export const MAX_IMPORT_NODES = 50_000;

export interface Page {
  id: string;
  title: string;
  url: string;
  /** Original remote icon URL supplied by the browser when the tab was captured. */
  favicon_url: string;
  /** Legacy/cached icon representation; kept for backwards-compatible exports. */
  favicon: string;
  captured_at_ms: number;
}

export interface Group {
  id: string;
  name: string;
  created_at_ms: number;
  pages: Page[];
}

export interface Category {
  id: string;
  name: string;
  is_system: boolean;
  created_at_ms: number;
  categories: Category[];
  groups: Group[];
  pages: Page[];
}

export type TrashKind = "page" | "group" | "category";

export interface TrashOrigin {
  /** Root -> direct parent category. For a deleted category this excludes itself. */
  categoryIds: string[];
  groupId?: string;
}

export interface TrashEntry {
  id: string;
  kind: TrashKind;
  deleted_at_ms: number;
  origin: TrashOrigin;
  item: Page | Group | Category;
}

export interface Library {
  app: "TabDrawer";
  schemaVersion: number;
  categories: Category[];
  trash: TrashEntry[];
}

export class DataError extends Error {
  readonly code: string;

  constructor(code: string, message = code) {
    super(message);
    this.name = "DataError";
    this.code = code;
  }
}

export function newId(): string {
  return crypto.randomUUID();
}

export function nowMs(): number {
  return Date.now();
}

export function createPage(input: {
  title: string;
  url: string;
  favicon?: string;
  favicon_url?: string;
  captured_at_ms?: number;
}): Page {
  return {
    id: newId(),
    title: input.title || input.url,
    url: input.url,
    favicon_url: sanitizeFaviconUrl(input.favicon_url ?? input.favicon),
    favicon: input.favicon ?? "",
    captured_at_ms: input.captured_at_ms ?? nowMs(),
  };
}

export function createGroup(name: string, pages: Page[] = [], createdAt = nowMs()): Group {
  return { id: newId(), name, created_at_ms: createdAt, pages };
}

export function createCategory(
  name: string,
  options: { id?: string; is_system?: boolean; createdAt?: number } = {},
): Category {
  return {
    id: options.id ?? newId(),
    name,
    is_system: options.is_system ?? false,
    created_at_ms: options.createdAt ?? nowMs(),
    categories: [],
    groups: [],
    pages: [],
  };
}

export function createLibrary(at = nowMs()): Library {
  const system = createCategory(SYSTEM_CATEGORY_NAME, {
    id: SYSTEM_CATEGORY_ID,
    is_system: true,
    createdAt: at,
  });
  return {
    app: "TabDrawer",
    schemaVersion: SCHEMA_VERSION,
    categories: [system],
    trash: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function parsePage(raw: unknown): Page {
  if (!isRecord(raw)) throw new DataError("E_BAD_FILE");
  const url = str(raw.url);
  const favicon = str(raw.favicon);
  return {
    id: str(raw.id) || newId(),
    title: str(raw.title) || url,
    url,
    favicon_url: sanitizeFaviconUrl(str(raw.favicon_url)) || sanitizeFaviconUrl(str(raw.favicon)),
    favicon,
    captured_at_ms: num(raw.captured_at_ms),
  };
}

function parseGroup(raw: unknown): Group {
  if (!isRecord(raw)) throw new DataError("E_BAD_FILE");
  return {
    id: str(raw.id) || newId(),
    name: str(raw.name) || "未命名",
    created_at_ms: num(raw.created_at_ms),
    pages: asArray(raw.pages).map(parsePage),
  };
}

interface ParseLimits {
  maxDepth?: number;
  maxNodes?: number;
}

export function parseCategoryList(value: unknown, limits: ParseLimits = {}): Category[] {
  const maxDepth = limits.maxDepth ?? MAX_IMPORT_DEPTH;
  const maxNodes = limits.maxNodes ?? MAX_IMPORT_NODES;
  let nodes = 0;

  const parseCategory = (raw: unknown, depth: number): Category => {
    if (!isRecord(raw)) throw new DataError("E_BAD_FILE");
    if (depth > maxDepth) throw new DataError("E_IMPORT_TOO_DEEP");
    nodes += 1;
    if (nodes > maxNodes) throw new DataError("E_IMPORT_TOO_DEEP");

    return {
      id: str(raw.id) || newId(),
      name: str(raw.name) || "未命名",
      is_system: raw.is_system === true,
      created_at_ms: num(raw.created_at_ms),
      categories: asArray(raw.categories).map((child) => parseCategory(child, depth + 1)),
      groups: asArray(raw.groups).map(parseGroup),
      pages: asArray(raw.pages).map(parsePage),
    };
  };

  return asArray(value).map((child) => parseCategory(child, 1));
}

function parseTrashEntry(raw: unknown): TrashEntry {
  if (!isRecord(raw)) throw new DataError("E_BAD_FILE");
  const kind = str(raw.kind);
  if (kind !== "page" && kind !== "group" && kind !== "category") {
    throw new DataError("E_BAD_FILE");
  }
  const originRaw = isRecord(raw.origin) ? raw.origin : {};
  const groupId = str(originRaw.groupId);
  const item =
    kind === "page"
      ? parsePage(raw.item)
      : kind === "group"
        ? parseGroup(raw.item)
        : parseCategoryList([raw.item])[0];
  if (!item) throw new DataError("E_BAD_FILE");

  return {
    id: str(raw.id) || newId(),
    kind,
    deleted_at_ms: num(raw.deleted_at_ms),
    origin: {
      categoryIds: asArray(originRaw.categoryIds).filter(
        (id): id is string => typeof id === "string",
      ),
      ...(groupId ? { groupId } : {}),
    },
    item,
  };
}

export function parseLibrary(raw: unknown): Library {
  if (!isRecord(raw) || raw.app !== "TabDrawer") throw new DataError("E_BAD_FILE");

  const version = num(raw.schemaVersion, -1);
  if (version > SCHEMA_VERSION) throw new DataError("E_SCHEMA_NEWER");
  if (version < 1) throw new DataError("E_BAD_FILE");

  const categories = parseCategoryList(raw.categories);
  if (!categories.some((category) => category.is_system)) {
    categories.unshift(
      createCategory(SYSTEM_CATEGORY_NAME, {
        id: SYSTEM_CATEGORY_ID,
        is_system: true,
      }),
    );
  }

  return {
    app: "TabDrawer",
    schemaVersion: SCHEMA_VERSION,
    categories,
    trash: asArray(raw.trash).map(parseTrashEntry),
  };
}

export function clonePage(source: Page, at = nowMs()): Page {
  return {
    id: newId(),
    title: source.title || source.url,
    url: source.url,
    favicon_url: sanitizeFaviconUrl(source.favicon_url) || sanitizeFaviconUrl(source.favicon),
    favicon: source.favicon ?? "",
    captured_at_ms: source.captured_at_ms || at,
  };
}

export function cloneCategoryDeep(source: Category, at = nowMs()): Category {
  return {
    id: newId(),
    name: source.name || "未命名",
    is_system: false,
    created_at_ms: at,
    categories: source.categories.map((child) => cloneCategoryDeep(child, at)),
    groups: source.groups.map((group) => ({
      id: newId(),
      name: group.name || "未命名",
      created_at_ms: at,
      pages: group.pages.map((page) => clonePage(page, at)),
    })),
    pages: source.pages.map((page) => clonePage(page, at)),
  };
}
