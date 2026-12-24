import type { Library } from "../../core/model";
import { DEFAULT_LINK_SORT, normalizeLinkSortState, type LinkSortState } from "../../core/sort";
import type { StatsVolumes } from "../../core/stats";
import type { Settings } from "../../shared/messages";
import { DEFAULT_SETTINGS } from "../../platform/settings";

const COLLAPSED_KEY = "tabdrawer.collapsed";
const EXPANDED_KEY = "tabdrawer.outline-expanded";
const STASH_COLLAPSED_KEY = "tabdrawer.outline-stashes-collapsed";
const NO_STASH_COLLAPSED_KEY = "tabdrawer.no-stash-collapsed";
const SORT_MODES_KEY = "tabdrawer.link-sort-modes";

export const STARRED_VIEW = "virtual:starred";
export const TOP_VIEW = "virtual:top";
export const DUPLICATES_VIEW = "virtual:duplicates";

function loadSavedSet(key: string): Set<string> {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((value): value is string => typeof value === "string"));
  } catch {
    return new Set();
  }
}

function saveSet(key: string, values: Set<string>): void {
  try {
    sessionStorage.setItem(key, JSON.stringify([...values]));
  } catch {
    // Session storage is optional.
  }
}

/** Mutable UI state shared by the library page modules. */
export interface LibraryUiState {
  lib: Library | null;
  settings: Settings;
  selected: string;
  query: string;
  readonly: boolean;
  selectedLinks: Set<string>;
  collapsed: Set<string>;
  expandedCategories: Set<string>;
  collapsedStashes: Set<string>;
  collapsedNoStash: Set<string>;
  linkCounts: Map<string, number>;
  totalLinkCount: number;
  refreshGeneration: number;
  seenLibraryRevision: number | null;
  seenSettingsRevision: number | null;
  top10Stats: StatsVolumes | null;
  top10StatsLoaded: boolean;
  top10StatsLoading: boolean;
  top10StatsError: boolean;
  sortModes: Record<string, LinkSortState>;
}

function loadSortModes(): Record<string, LinkSortState> {
  try {
    const raw = sessionStorage.getItem(SORT_MODES_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const modes: Record<string, LinkSortState> = {};
    for (const [key, value] of Object.entries(parsed)) {
      const normalized = normalizeLinkSortState(value);
      if (normalized) modes[key] = normalized;
    }
    return modes;
  } catch {
    return {};
  }
}

export const state: LibraryUiState = {
  lib: null,
  settings: { ...DEFAULT_SETTINGS },
  selected: "all",
  query: "",
  readonly: false,
  selectedLinks: new Set<string>(),
  collapsed: loadSavedSet(COLLAPSED_KEY),
  expandedCategories: loadSavedSet(EXPANDED_KEY),
  collapsedStashes: loadSavedSet(STASH_COLLAPSED_KEY),
  collapsedNoStash: loadSavedSet(NO_STASH_COLLAPSED_KEY),
  linkCounts: new Map<string, number>(),
  totalLinkCount: 0,
  refreshGeneration: 0,
  seenLibraryRevision: null,
  seenSettingsRevision: null,
  top10Stats: null,
  top10StatsLoaded: false,
  top10StatsLoading: false,
  top10StatsError: false,
  sortModes: loadSortModes(),
};

export function saveCollapsed(): void {
  saveSet(COLLAPSED_KEY, state.collapsed);
}

export function saveExpandedCategories(): void {
  saveSet(EXPANDED_KEY, state.expandedCategories);
}

export function saveCollapsedStashes(): void {
  saveSet(STASH_COLLAPSED_KEY, state.collapsedStashes);
}

export function saveCollapsedNoStash(): void {
  saveSet(NO_STASH_COLLAPSED_KEY, state.collapsedNoStash);
}

export function saveSortModes(): void {
  try {
    sessionStorage.setItem(SORT_MODES_KEY, JSON.stringify(state.sortModes));
  } catch {
    // Session storage is optional.
  }
}

export function categorySortKey(categoryId: string): string {
  return JSON.stringify(["category", categoryId]);
}

export function stashSortKey(categoryId: string, stashId: string): string {
  return JSON.stringify(["stash", categoryId, stashId]);
}

export function sortStateFor(key: string): LinkSortState {
  return state.sortModes[key] ?? DEFAULT_LINK_SORT;
}
