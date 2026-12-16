import type { ErrorCode } from "./errors";
import { sanitizeFaviconUrl } from "./url";

export const SCHEMA_VERSION = 3;
export const SYSTEM_CATEGORY_ID = "uncategorized";
/**
 * Names older builds wrote for the system category. From v3 the stored name is
 * empty and localized while rendering, so data never carries a language.
 */
export const SYSTEM_CATEGORY_LEGACY_NAMES = ["未分类", "Uncategorized"];
export const TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const MAX_IMPORT_DEPTH = 100;
export const MAX_IMPORT_NODES = 50_000;
/** Raw JSON/HTML import size limit, shared by the page and the background. */
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;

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
  /**
   * Storage-only sidecar for nodes that failed validation. Written back so they
   * are never dropped, and never exported (exports rebuild from `categories`).
   */
  quarantine?: QuarantineEntry[];
}

export class DataError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message = code) {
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
  const system = createCategory("", {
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

/**
 * Raw payload of a node that failed structural validation.
 *
 * Kept verbatim and written back on the next save so a damaged node is never
 * silently dropped. Storage-only: exports rebuild from `categories` and never
 * include this list (see serializeCategories).
 */
export interface QuarantineEntry {
  kind: "page" | "group" | "category" | "trash";
  raw: unknown;
}

interface ParseLimits {
  maxDepth?: number;
  maxNodes?: number;
}

interface ParseState {
  quarantine: QuarantineEntry[];
  nodes: number;
  maxDepth: number;
  maxNodes: number;
}

function createParseState(limits: ParseLimits): ParseState {
  return {
    quarantine: [],
    nodes: 0,
    maxDepth: limits.maxDepth ?? MAX_IMPORT_DEPTH,
    maxNodes: limits.maxNodes ?? MAX_IMPORT_NODES,
  };
}

function isTooDeep(error: unknown): boolean {
  return error instanceof DataError && error.code === "E_IMPORT_TOO_DEEP";
}

function quarantine(state: ParseState, kind: QuarantineEntry["kind"], raw: unknown): void {
  state.quarantine.push({ kind, raw });
}

/**
 * Size guards stay fatal for the whole payload: a pathologically large file is
 * a rejection, not a single damaged node.
 */
function countNode(state: ParseState, depth: number): void {
  if (depth > state.maxDepth) throw new DataError("E_IMPORT_TOO_DEEP");
  state.nodes += 1;
  if (state.nodes > state.maxNodes) throw new DataError("E_IMPORT_TOO_DEEP");
}

function parsePageStrict(raw: unknown): Page {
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

function parsePageList(value: unknown, state: ParseState): Page[] {
  const pages: Page[] = [];
  for (const raw of asArray(value)) {
    state.nodes += 1;
    if (state.nodes > state.maxNodes) throw new DataError("E_IMPORT_TOO_DEEP");
    try {
      pages.push(parsePageStrict(raw));
    } catch (error) {
      if (isTooDeep(error)) throw error;
      quarantine(state, "page", raw);
    }
  }
  return pages;
}

function parseGroupStrict(raw: unknown, state: ParseState): Group {
  if (!isRecord(raw)) throw new DataError("E_BAD_FILE");
  return {
    id: str(raw.id) || newId(),
    name: str(raw.name),
    created_at_ms: num(raw.created_at_ms),
    pages: parsePageList(raw.pages, state),
  };
}

function parseGroupList(value: unknown, state: ParseState): Group[] {
  const groups: Group[] = [];
  for (const raw of asArray(value)) {
    state.nodes += 1;
    if (state.nodes > state.maxNodes) throw new DataError("E_IMPORT_TOO_DEEP");
    try {
      groups.push(parseGroupStrict(raw, state));
    } catch (error) {
      if (isTooDeep(error)) throw error;
      quarantine(state, "group", raw);
    }
  }
  return groups;
}

function parseCategoryStrict(raw: unknown, state: ParseState, depth: number): Category {
  if (!isRecord(raw)) throw new DataError("E_BAD_FILE");
  return {
    id: str(raw.id) || newId(),
    name: str(raw.name),
    is_system: raw.is_system === true,
    created_at_ms: num(raw.created_at_ms),
    categories: parseCategoryListInto(asArray(raw.categories), state, depth + 1),
    groups: parseGroupList(raw.groups, state),
    pages: parsePageList(raw.pages, state),
  };
}

function parseCategoryListInto(value: unknown[], state: ParseState, depth: number): Category[] {
  const categories: Category[] = [];
  for (const raw of value) {
    countNode(state, depth);
    try {
      categories.push(parseCategoryStrict(raw, state, depth));
    } catch (error) {
      if (isTooDeep(error)) throw error;
      quarantine(state, "category", raw);
    }
  }
  return categories;
}

function readQuarantine(raw: unknown): QuarantineEntry[] {
  const entries: QuarantineEntry[] = [];
  for (const item of asArray(raw)) {
    if (!isRecord(item)) continue;
    const kind = str(item.kind);
    if (kind === "page" || kind === "group" || kind === "category" || kind === "trash") {
      entries.push({ kind, raw: item.raw });
    }
  }
  return entries;
}

function parseTrashEntryStrict(raw: unknown, state: ParseState): TrashEntry {
  if (!isRecord(raw)) throw new DataError("E_BAD_FILE");
  const kind = str(raw.kind);
  if (kind !== "page" && kind !== "group" && kind !== "category") {
    throw new DataError("E_BAD_FILE");
  }
  const originRaw = isRecord(raw.origin) ? raw.origin : {};
  const groupId = str(originRaw.groupId);
  const item =
    kind === "page"
      ? parsePageStrict(raw.item)
      : kind === "group"
        ? parseGroupStrict(raw.item, state)
        : parseCategoryStrict(raw.item, state, 1);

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

function parseTrashList(value: unknown, state: ParseState): TrashEntry[] {
  const entries: TrashEntry[] = [];
  for (const raw of asArray(value)) {
    try {
      entries.push(parseTrashEntryStrict(raw, state));
    } catch (error) {
      if (isTooDeep(error)) throw error;
      quarantine(state, "trash", raw);
    }
  }
  return entries;
}

export interface ParseReport {
  categories: Category[];
  /** Nodes that failed validation; they are preserved, not dropped. */
  quarantine: QuarantineEntry[];
}

export function parseCategoryTree(value: unknown, limits: ParseLimits = {}): ParseReport {
  const state = createParseState(limits);
  const categories = parseCategoryListInto(asArray(value), state, 1);
  return { categories, quarantine: state.quarantine };
}

export function parseCategoryList(value: unknown, limits: ParseLimits = {}): Category[] {
  return parseCategoryTree(value, limits).categories;
}

export function parseLibrary(raw: unknown): Library {
  if (!isRecord(raw) || raw.app !== "TabDrawer") throw new DataError("E_BAD_FILE");

  const version = num(raw.schemaVersion, -1);
  if (version > SCHEMA_VERSION) throw new DataError("E_SCHEMA_NEWER");
  if (version < 1) throw new DataError("E_BAD_FILE");
  // Refuse to "repair" a non-array tree into an empty one: that would be a
  // silent wipe on the next save.
  if (raw.categories !== undefined && !Array.isArray(raw.categories)) {
    throw new DataError("E_BAD_FILE");
  }

  const state = createParseState({});
  const categories = parseCategoryListInto(asArray(raw.categories), state, 1);
  if (!categories.some((category) => category.is_system)) {
    categories.unshift(
      createCategory("", {
        id: SYSTEM_CATEGORY_ID,
        is_system: true,
      }),
    );
  }
  const trash = parseTrashList(raw.trash, state);
  const quarantine = [...readQuarantine(raw.quarantine), ...state.quarantine];

  const library: Library = {
    app: "TabDrawer",
    schemaVersion: SCHEMA_VERSION,
    categories,
    trash,
    ...(quarantine.length > 0 ? { quarantine } : {}),
  };
  migrateLibrary(library, version);
  return library;
}

/**
 * Schema v3 keeps no language in data: the system category stores an empty
 * name and is localized while rendering. Only the known legacy defaults are
 * blanked, so a custom name (hand-edited, or a user's own "未命名") survives.
 */
export function migrateLibrary(lib: Library, fromVersion = SCHEMA_VERSION): void {
  if (fromVersion < 3) {
    const blankSystemNames = (categories: Category[]): void => {
      for (const category of categories) {
        if (category.is_system && SYSTEM_CATEGORY_LEGACY_NAMES.includes(category.name.trim())) {
          category.name = "";
        }
        blankSystemNames(category.categories);
      }
    };
    blankSystemNames(lib.categories);
  }
  lib.schemaVersion = SCHEMA_VERSION;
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
    name: source.name,
    is_system: false,
    created_at_ms: at,
    categories: source.categories.map((child) => cloneCategoryDeep(child, at)),
    groups: source.groups.map((group) => ({
      id: newId(),
      name: group.name,
      created_at_ms: at,
      pages: group.pages.map((page) => clonePage(page, at)),
    })),
    pages: source.pages.map((page) => clonePage(page, at)),
  };
}
