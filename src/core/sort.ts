import type { Link } from "./model";

export const LINK_SORT_FIELDS = ["manual", "title", "url", "captured"] as const;

export type LinkSortField = (typeof LINK_SORT_FIELDS)[number];
export type LinkSortDirection = "asc" | "desc";

export interface LinkSortState {
  field: LinkSortField;
  direction: LinkSortDirection;
}

export const DEFAULT_LINK_SORT: LinkSortState = { field: "manual", direction: "asc" };

export function isLinkSortField(value: unknown): value is LinkSortField {
  return typeof value === "string" && (LINK_SORT_FIELDS as readonly string[]).includes(value);
}

export function normalizeLinkSortState(value: unknown): LinkSortState | null {
  if (typeof value !== "object" || value === null) return null;
  const raw = value as { field?: unknown; direction?: unknown };
  if (!isLinkSortField(raw.field)) return null;
  if (raw.direction !== "asc" && raw.direction !== "desc") return null;
  return { field: raw.field, direction: raw.direction };
}

function textCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" });
}

/**
 * Return a display-only copy in the requested order. The stored link arrays
 * are never modified by a sort; manual mode keeps the original order.
 */
export function sortLinks(links: readonly Link[], sort: LinkSortState): Link[] {
  const result = [...links];
  if (sort.field === "manual") return result;
  const sign = sort.direction === "desc" ? -1 : 1;
  result.sort((a, b) => {
    let primary = 0;
    if (sort.field === "title") primary = textCompare(a.title, b.title);
    else if (sort.field === "url") primary = textCompare(a.url, b.url);
    else primary = a.captured_at_ms - b.captured_at_ms;
    return sign * primary;
  });
  return result;
}
