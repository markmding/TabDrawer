import type { Library } from "../../core/model";
import type { Settings } from "../../shared/messages";
import { DEFAULT_SETTINGS } from "../../platform/settings";

const COLLAPSED_KEY = "tabdrawer.collapsed";
const EXPANDED_KEY = "tabdrawer.outline-expanded";
const STASH_COLLAPSED_KEY = "tabdrawer.outline-stashes-collapsed";
const NO_STASH_COLLAPSED_KEY = "tabdrawer.no-stash-collapsed";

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
