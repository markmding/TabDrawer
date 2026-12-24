import type { ErrorCode } from "./errors";
import { isRestorableUrl, sanitizeFaviconUrl } from "./url";

export const SCHEMA_VERSION = 6;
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
export const MAX_LINK_TITLE_LENGTH = 2048;
export const MAX_LINK_URL_LENGTH = 8192;
export const MAX_NOTES_LENGTH = 500;
export const MAX_ICON_KEY_LENGTH = 64;
export const MAX_CATEGORY_NAME_LENGTH = 512;

/** UTF-8 byte length without allocating a full encoded copy of the string. */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      index + 1 < text.length &&
      text.charCodeAt(index + 1) >= 0xdc00 &&
      text.charCodeAt(index + 1) <= 0xdfff
    ) {
      bytes += 4;
      index += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export function clampLinkTitle(title: string, url: string): string {
  const trimmed = title.trim().slice(0, MAX_LINK_TITLE_LENGTH);
  return trimmed || url.slice(0, MAX_LINK_TITLE_LENGTH);
}

/** A saved URL. A link always lives in exactly one category. */
export interface Link {
  id: string;
  title: string;
  url: string;
  /** Original remote icon URL supplied by the browser when the tab was captured. */
  favicon_url: string;
  /** Legacy/cached icon representation; kept for backwards-compatible exports. */
  favicon: string;
  captured_at_ms: number;
  /**
   * The stash this link came from, or null when it has none. A stash is a
   * label, not a container: links keep living in their category.
   */
  stash_id: string | null;
  /** Free-form user note. Empty string when unset. */
  notes: string;
  /** Preset icon key, or null to fall back to the site favicon. */
  icon: string | null;
  /** When this link was starred (ms since epoch); absent means not starred. */
  starred_at_ms?: number;
}

/** One stash event (a capture). Global, flat, never nested. */
export interface Stash {
  id: string;
  name: string;
  at_ms: number;
}

export interface Category {
  id: string;
  name: string;
  is_system: boolean;
  created_at_ms: number;
  categories: Category[];
  links: Link[];
}

export type TrashKind = "link" | "category" | "stash";

export interface TrashOrigin {
  /** Root -> direct parent category. For a deleted category this excludes itself. */
  categoryIds: string[];
}

/** A trashed link keeps its own origin: a stash may span several categories. */
export interface TrashLinkItem {
  link: Link;
  origin: TrashOrigin;
}

export type TrashEntry =
  | {
      id: string;
      kind: "link";
      deleted_at_ms: number;
      origin: TrashOrigin;
      link: Link;
    }
  | {
      id: string;
      kind: "category";
      deleted_at_ms: number;
      origin: TrashOrigin;
      category: Category;
      /** Stashes referenced by the deleted subtree; restored together. */
      stashes: Stash[];
    }
  | {
      id: string;
      kind: "stash";
      deleted_at_ms: number;
      stash: Stash;
      links: TrashLinkItem[];
    };

export interface Library {
  app: "TabDrawer";
  schemaVersion: number;
  categories: Category[];
  stashes: Stash[];
  trash: TrashEntry[];
  /**
   * Storage-only sidecar for nodes that failed validation. Written back so they
   * are never dropped, and never exported (exports rebuild from `categories`).
   */
  quarantine?: QuarantineEntry[];
}

export class DataError extends Error {
  readonly code: ErrorCode;
  /** Structural corruption that must reject the whole payload, not quarantine a node. */
  readonly fatal: boolean;

  constructor(code: ErrorCode, message = code, fatal = false) {
    super(message);
    this.name = "DataError";
    this.code = code;
    this.fatal = fatal;
  }
}

export function newId(): string {
  return crypto.randomUUID();
}

export function nowMs(): number {
  return Date.now();
}

export function createLink(input: {
  title: string;
  url: string;
  favicon?: string;
  favicon_url?: string;
  captured_at_ms?: number;
  stash_id?: string | null;
  notes?: string;
  icon?: string | null;
}): Link {
  return {
    id: newId(),
    title: clampLinkTitle(input.title, input.url),
    url: input.url,
    favicon_url: sanitizeFaviconUrl(input.favicon_url ?? input.favicon),
    favicon: typeof input.favicon === "string" ? input.favicon : "",
    captured_at_ms: input.captured_at_ms ?? nowMs(),
    stash_id: input.stash_id ?? null,
    notes: (input.notes ?? "").slice(0, MAX_NOTES_LENGTH),
    icon: typeof input.icon === "string" ? input.icon.slice(0, MAX_ICON_KEY_LENGTH) : null,
  };
}

export function createStash(name: string, at = nowMs()): Stash {
  return { id: newId(), name: name.slice(0, MAX_CATEGORY_NAME_LENGTH), at_ms: at };
}

export function createCategory(
  name: string,
  options: { id?: string; is_system?: boolean; createdAt?: number } = {},
): Category {
  return {
    id: options.id ?? newId(),
    name: name.slice(0, MAX_CATEGORY_NAME_LENGTH),
    is_system: options.is_system ?? false,
    created_at_ms: options.createdAt ?? nowMs(),
    categories: [],
    links: [],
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
    stashes: [],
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
  kind: "link" | "stash" | "category" | "trash";
  raw: unknown;
}

export interface ParseLimits {
  maxDepth?: number;
  maxNodes?: number;
}

/** Untrusted JSON payloads stay bounded; this guard is not for stored data. */
export const IMPORT_PARSE_LIMITS: ParseLimits = {
  maxDepth: MAX_IMPORT_DEPTH,
  maxNodes: MAX_IMPORT_NODES,
};

export const MAX_STORED_DEPTH = 1000;

/**
 * The extension's own stored library and snapshots have no artificial node cap.
 * Imports can still make them grow past MAX_IMPORT_NODES over time, so reusing
 * the import node guard here would eventually make valid data unreadable. A
 * generous depth cap still bounds recursion so damaged or hostile deeply nested
 * data cannot overflow the stack; new trees are capped at MAX_CATEGORY_DEPTH.
 */
export const STORED_PARSE_LIMITS: ParseLimits = {
  maxDepth: MAX_STORED_DEPTH,
  maxNodes: Number.POSITIVE_INFINITY,
};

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

function quarantineNode(state: ParseState, kind: QuarantineEntry["kind"], raw: unknown): void {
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

function parseLinkStrict(raw: unknown, stashId: string | null = null): Link {
  if (!isRecord(raw)) throw new DataError("E_BAD_FILE");
  const url = str(raw.url).trim();
  const favicon = sanitizeFaviconUrl(str(raw.favicon));
  const starredAt = num(raw.starred_at_ms, 0);
  if (!url || url.length > MAX_LINK_URL_LENGTH || !isRestorableUrl(url)) {
    throw new DataError("E_BAD_FILE");
  }
  return {
    id: str(raw.id) || newId(),
    title: clampLinkTitle(str(raw.title), url),
    url,
    favicon_url: sanitizeFaviconUrl(str(raw.favicon_url)) || favicon,
    favicon,
    captured_at_ms: num(raw.captured_at_ms),
    stash_id: typeof raw.stash_id === "string" && raw.stash_id ? raw.stash_id : stashId,
    notes: str(raw.notes).slice(0, MAX_NOTES_LENGTH),
    icon: typeof raw.icon === "string" && raw.icon ? raw.icon.slice(0, MAX_ICON_KEY_LENGTH) : null,
    ...(starredAt > 0 ? { starred_at_ms: starredAt } : {}),
  };
}

function parseLinkList(value: unknown, state: ParseState, stashId: string | null = null): Link[] {
  const links: Link[] = [];
  for (const raw of asArray(value)) {
    state.nodes += 1;
    if (state.nodes > state.maxNodes) throw new DataError("E_IMPORT_TOO_DEEP");
    try {
      links.push(parseLinkStrict(raw, stashId));
    } catch (error) {
      if (isTooDeep(error)) throw error;
      quarantineNode(state, "link", raw);
    }
  }
  return links;
}

function parseStashStrict(raw: unknown): Stash {
  if (!isRecord(raw)) throw new DataError("E_BAD_FILE");
  return {
    id: str(raw.id) || newId(),
    name: str(raw.name).slice(0, MAX_CATEGORY_NAME_LENGTH),
    at_ms: num(raw.at_ms, num(raw.created_at_ms)),
  };
}

function parseStashList(value: unknown, state: ParseState): Stash[] {
  const stashes: Stash[] = [];
  for (const raw of asArray(value)) {
    state.nodes += 1;
    if (state.nodes > state.maxNodes) throw new DataError("E_IMPORT_TOO_DEEP");
    try {
      stashes.push(parseStashStrict(raw));
    } catch (error) {
      if (isTooDeep(error)) throw error;
      quarantineNode(state, "stash", raw);
    }
  }
  return stashes;
}

function parseCategoryStrict(raw: unknown, state: ParseState, depth: number): Category {
  if (!isRecord(raw)) throw new DataError("E_BAD_FILE");
  if (raw.categories !== undefined && !Array.isArray(raw.categories)) {
    throw new DataError("E_BAD_FILE", "E_BAD_FILE", true);
  }
  if (raw.links !== undefined && !Array.isArray(raw.links)) {
    throw new DataError("E_BAD_FILE", "E_BAD_FILE", true);
  }
  return {
    id: str(raw.id) || newId(),
    name: str(raw.name).slice(0, MAX_CATEGORY_NAME_LENGTH),
    is_system: raw.is_system === true,
    created_at_ms: num(raw.created_at_ms),
    categories: parseCategoryListInto(asArray(raw.categories), state, depth + 1),
    links: parseLinkList(raw.links, state),
  };
}

function parseCategoryListInto(value: unknown[], state: ParseState, depth: number): Category[] {
  const categories: Category[] = [];
  for (const raw of value) {
    countNode(state, depth);
    try {
      categories.push(parseCategoryStrict(raw, state, depth));
    } catch (error) {
      if (isTooDeep(error) || (error instanceof DataError && error.fatal)) throw error;
      quarantineNode(state, "category", raw);
    }
  }
  return categories;
}

function readQuarantine(raw: unknown): QuarantineEntry[] {
  const entries: QuarantineEntry[] = [];
  for (const item of asArray(raw)) {
    if (!isRecord(item)) continue;
    const kind = str(item.kind);
    if (kind === "link" || kind === "stash" || kind === "category" || kind === "trash") {
      entries.push({ kind, raw: item.raw });
    }
  }
  return entries;
}

function parseOrigin(raw: unknown): TrashOrigin {
  const originRaw = isRecord(raw) ? raw : {};
  return {
    categoryIds: asArray(originRaw.categoryIds).filter(
      (id): id is string => typeof id === "string",
    ),
  };
}

function parseTrashEntryStrict(raw: unknown, state: ParseState): TrashEntry {
  if (!isRecord(raw)) throw new DataError("E_BAD_FILE");
  countNode(state, 1);
  const kind = str(raw.kind);
  const id = str(raw.id) || newId();
  const deleted_at_ms = num(raw.deleted_at_ms);

  if (kind === "stash") {
    const stash = parseStashStrict(raw.stash);
    countNode(state, 1);
    const links: TrashLinkItem[] = [];
    for (const item of asArray(raw.links)) {
      if (!isRecord(item)) throw new DataError("E_BAD_FILE");
      countNode(state, 1);
      links.push({
        link: parseLinkStrict(item.link, stash.id),
        origin: parseOrigin(item.origin),
      });
    }
    return { id, kind: "stash", deleted_at_ms, stash, links };
  }

  if (kind === "link") {
    countNode(state, 1);
    const link = parseLinkStrict(raw.link ?? raw.item);
    return { id, kind: "link", deleted_at_ms, origin: parseOrigin(raw.origin), link };
  }

  if (kind === "category") {
    const category = parseCategoryStrict(raw.category ?? raw.item, state, 1);
    const stashes: Stash[] = [];
    for (const item of asArray(raw.stashes)) {
      countNode(state, 1);
      stashes.push(parseStashStrict(item));
    }
    return {
      id,
      kind: "category",
      deleted_at_ms,
      origin: parseOrigin(raw.origin),
      category,
      stashes,
    };
  }

  throw new DataError("E_BAD_FILE");
}

function parseTrashList(value: unknown, state: ParseState): TrashEntry[] {
  const entries: TrashEntry[] = [];
  for (const raw of asArray(value)) {
    try {
      entries.push(parseTrashEntryStrict(raw, state));
    } catch (error) {
      if (isTooDeep(error)) throw error;
      quarantineNode(state, "trash", raw);
    }
  }
  return entries;
}

export interface ParseReport {
  categories: Category[];
  /** Nodes that failed validation; they are preserved, not dropped. */
  quarantine: QuarantineEntry[];
}

export function parseCategoryTree(
  value: unknown,
  limits: ParseLimits = IMPORT_PARSE_LIMITS,
): ParseReport {
  const state = createParseState(limits);
  const categories = parseCategoryListInto(asArray(value), state, 1);
  return { categories, quarantine: state.quarantine };
}

export function parseCategoryList(
  value: unknown,
  limits: ParseLimits = IMPORT_PARSE_LIMITS,
): Category[] {
  return parseCategoryTree(value, limits).categories;
}

export function parseStashes(value: unknown, limits: ParseLimits = IMPORT_PARSE_LIMITS): Stash[] {
  return parseStashList(value, createParseState(limits));
}

/** Like parseStashes, but also reports entries that failed validation. */
export function parseStashTree(
  value: unknown,
  limits: ParseLimits = IMPORT_PARSE_LIMITS,
): { stashes: Stash[]; quarantine: QuarantineEntry[] } {
  const state = createParseState(limits);
  if (value !== undefined && !Array.isArray(value)) throw new DataError("E_BAD_FILE");
  const stashes = parseStashList(value, state);
  return { stashes, quarantine: state.quarantine };
}

/**
 * Parses an export envelope's categories and stashes with one shared node
 * budget, so a category-heavy export cannot get twice the import allowance.
 */
export function parseImportTree(
  raw: Record<string, unknown>,
  limits: ParseLimits = IMPORT_PARSE_LIMITS,
): ParseReport & { stashes: Stash[] } {
  if (raw.categories !== undefined && !Array.isArray(raw.categories)) {
    throw new DataError("E_BAD_FILE");
  }
  if (raw.stashes !== undefined && !Array.isArray(raw.stashes)) {
    throw new DataError("E_BAD_FILE");
  }
  const state = createParseState(limits);
  const categories = parseCategoryListInto(asArray(raw.categories), state, 1);
  const stashes = parseStashList(raw.stashes, state);
  return { categories, stashes, quarantine: state.quarantine };
}

/**
 * v1–v3 stored groups nested inside categories (`category.groups[].pages[]`) and
 * a single `pages[]` list per category. v4 flattens stashes into a top-level
 * list and tags every link with `stash_id`, so old payloads are converted here
 * instead of keeping both shapes alive in the model.
 */
function convertLegacy(
  raw: Record<string, unknown>,
  version: number,
  limits: ParseLimits,
): Library {
  const state = createParseState(limits);
  const stashes: Stash[] = [];

  const convertCategory = (rawCategory: unknown, depth: number): Category => {
    if (!isRecord(rawCategory)) throw new DataError("E_BAD_FILE");
    const links: Link[] = parseLinkList(rawCategory.pages, state);

    for (const rawGroup of asArray(rawCategory.groups)) {
      if (!isRecord(rawGroup)) {
        quarantineNode(state, "stash", rawGroup);
        continue;
      }
      const stash: Stash = {
        id: str(rawGroup.id) || newId(),
        name: str(rawGroup.name).slice(0, MAX_CATEGORY_NAME_LENGTH),
        at_ms: num(rawGroup.created_at_ms),
      };
      stashes.push(stash);
      links.push(...parseLinkList(rawGroup.pages, state, stash.id));
    }

    return {
      id: str(rawCategory.id) || newId(),
      name: str(rawCategory.name).slice(0, MAX_CATEGORY_NAME_LENGTH),
      is_system: rawCategory.is_system === true,
      created_at_ms: num(rawCategory.created_at_ms),
      categories: asArray(rawCategory.categories)
        .map((child) => {
          countNode(state, depth + 1);
          try {
            return convertCategory(child, depth + 1);
          } catch (error) {
            if (isTooDeep(error)) throw error;
            quarantineNode(state, "category", child);
            return null;
          }
        })
        .filter((child): child is Category => child !== null),
      links,
    };
  };

  const categories = asArray(raw.categories)
    .map((rawCategory) => {
      countNode(state, 1);
      try {
        return convertCategory(rawCategory, 1);
      } catch (error) {
        if (isTooDeep(error)) throw error;
        quarantineNode(state, "category", rawCategory);
        return null;
      }
    })
    .filter((category): category is Category => category !== null);

  if (!categories.some((category) => category.is_system)) {
    categories.unshift(createCategory("", { id: SYSTEM_CATEGORY_ID, is_system: true }));
  }

  const trash: TrashEntry[] = [];
  for (const rawEntry of asArray(raw.trash)) {
    try {
      if (!isRecord(rawEntry)) throw new DataError("E_BAD_FILE");
      const id = str(rawEntry.id) || newId();
      const deleted_at_ms = num(rawEntry.deleted_at_ms);
      const origin = parseOrigin(rawEntry.origin);
      const kind = str(rawEntry.kind);
      const item = rawEntry.item;
      if (kind === "link") {
        trash.push({ id, kind: "link", deleted_at_ms, origin, link: parseLinkStrict(item) });
      } else if (kind === "stash" && isRecord(item)) {
        const stash: Stash = {
          id: str(item.id) || newId(),
          name: str(item.name).slice(0, MAX_CATEGORY_NAME_LENGTH),
          at_ms: num(item.created_at_ms),
        };
        stashes.push(stash);
        const links = parseLinkList(item.pages, state, stash.id).map((link) => ({
          link,
          origin,
        }));
        trash.push({ id, kind: "stash", deleted_at_ms, stash, links });
      } else if (kind === "category") {
        const category = convertCategory(item, 1) as Category;
        const referenced = new Set<string>();
        const collect = (node: Category): void => {
          for (const link of node.links) if (link.stash_id) referenced.add(link.stash_id);
          for (const child of node.categories) collect(child);
        };
        collect(category);
        const kept = stashes.filter((stash) => referenced.has(stash.id));
        for (const stash of kept) {
          const index = stashes.indexOf(stash);
          if (index >= 0) stashes.splice(index, 1);
        }
        trash.push({
          id,
          kind: "category",
          deleted_at_ms,
          origin,
          category,
          stashes: kept,
        });
      } else {
        throw new DataError("E_BAD_FILE");
      }
    } catch (error) {
      if (isTooDeep(error)) throw error;
      quarantineNode(state, "trash", rawEntry);
    }
  }

  // Old files may have been written before v3 blanked the system name.
  if (version < 3) {
    const blankSystemNames = (nodes: Category[]): void => {
      for (const category of nodes) {
        if (category.is_system && SYSTEM_CATEGORY_LEGACY_NAMES.includes(category.name.trim())) {
          category.name = "";
        }
        blankSystemNames(category.categories);
      }
    };
    blankSystemNames(categories);
  }

  const quarantine = [...readQuarantine(raw.quarantine), ...state.quarantine];
  return {
    app: "TabDrawer",
    schemaVersion: SCHEMA_VERSION,
    categories,
    stashes,
    trash,
    ...(quarantine.length > 0 ? { quarantine } : {}),
  };
}

/**
 * Parses a library payload. The default is import-safe; storage reads and
 * snapshots must opt into STORED_PARSE_LIMITS so valid local data never becomes
 * unreadable merely by crossing an import guard.
 */
export function parseLibrary(raw: unknown, limits: ParseLimits = IMPORT_PARSE_LIMITS): Library {
  if (!isRecord(raw) || raw.app !== "TabDrawer") throw new DataError("E_BAD_FILE");

  const version = raw.schemaVersion;
  if (typeof version !== "number" || !Number.isInteger(version)) {
    throw new DataError("E_BAD_FILE");
  }
  if (version > SCHEMA_VERSION) throw new DataError("E_SCHEMA_NEWER");
  if (version < 1) throw new DataError("E_BAD_FILE");
  // Refuse to "repair" a non-array tree into an empty one: that would be a
  // silent wipe on the next save.
  if (raw.categories !== undefined && !Array.isArray(raw.categories)) {
    throw new DataError("E_BAD_FILE");
  }

  if (version < 4) return convertLegacy(raw, version, limits);

  const state = createParseState(limits);
  const categories = parseCategoryListInto(asArray(raw.categories), state, 1);
  if (!categories.some((category) => category.is_system)) {
    categories.unshift(
      createCategory("", {
        id: SYSTEM_CATEGORY_ID,
        is_system: true,
      }),
    );
  }
  const stashes = parseStashList(raw.stashes, state);
  const trash = parseTrashList(raw.trash, state);
  const quarantine = [...readQuarantine(raw.quarantine), ...state.quarantine];

  return {
    app: "TabDrawer",
    schemaVersion: SCHEMA_VERSION,
    categories,
    stashes,
    trash,
    ...(quarantine.length > 0 ? { quarantine } : {}),
  };
}

export function cloneLink(source: Link, at = nowMs()): Link {
  return {
    id: newId(),
    title: source.title || source.url,
    url: source.url,
    favicon_url: sanitizeFaviconUrl(source.favicon_url) || sanitizeFaviconUrl(source.favicon),
    favicon: source.favicon ?? "",
    captured_at_ms: source.captured_at_ms || at,
    stash_id: source.stash_id ?? null,
    notes: source.notes ?? "",
    icon: source.icon ?? null,
    ...(typeof source.starred_at_ms === "number" && source.starred_at_ms > 0
      ? { starred_at_ms: source.starred_at_ms }
      : {}),
  };
}

export function cloneStash(source: Stash, at = nowMs()): Stash {
  return { id: newId(), name: source.name, at_ms: source.at_ms || at };
}

export function cloneCategoryDeep(source: Category, at = nowMs()): Category {
  return {
    id: newId(),
    name: source.name,
    is_system: false,
    created_at_ms: at,
    categories: source.categories.map((child) => cloneCategoryDeep(child, at)),
    links: source.links.map((link) => cloneLink(link, at)),
  };
}
