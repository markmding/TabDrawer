import type { Library } from "../../core/model";
import type { Settings } from "../../shared/messages";
import { DEFAULT_SETTINGS } from "../../platform/settings";

const COLLAPSED_KEY = "tabdrawer.collapsed";
const EXPANDED_KEY = "tabdrawer.outline-expanded";
const GROUP_COLLAPSED_KEY = "tabdrawer.outline-groups-collapsed";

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
  selectedPages: Set<string>;
  collapsed: Set<string>;
  expandedCategories: Set<string>;
  collapsedGroups: Set<string>;
  pageCounts: Map<string, number>;
  totalPageCount: number;
  refreshGeneration: number;
}

export const state: LibraryUiState = {
  lib: null,
  settings: { ...DEFAULT_SETTINGS },
  selected: "all",
  query: "",
  readonly: false,
  selectedPages: new Set<string>(),
  collapsed: loadSavedSet(COLLAPSED_KEY),
  expandedCategories: loadSavedSet(EXPANDED_KEY),
  collapsedGroups: loadSavedSet(GROUP_COLLAPSED_KEY),
  pageCounts: new Map<string, number>(),
  totalPageCount: 0,
  refreshGeneration: 0,
};

export function saveCollapsed(): void {
  saveSet(COLLAPSED_KEY, state.collapsed);
}

export function saveExpandedCategories(): void {
  saveSet(EXPANDED_KEY, state.expandedCategories);
}

export function saveCollapsedGroups(): void {
  saveSet(GROUP_COLLAPSED_KEY, state.collapsedGroups);
}
