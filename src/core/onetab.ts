import {
  DataError,
  MAX_IMPORT_NODES,
  createCategory,
  createLink,
  createStash,
  nowMs,
  type Library,
} from "./model";
import { isRestorableUrl } from "./url";

export interface OneTabLinkInput {
  title: string;
  url: string;
  favicon?: string;
}

export interface OneTabStash {
  name: string;
  links: OneTabLinkInput[];
}

export interface OneTabParseResult {
  stashes: OneTabStash[];
  total: number;
  skipped: number;
}

export interface OneTabImportSummary {
  stashes: number;
  links: number;
  skipped: number;
}

/**
 * Counts the nodes an import would create: its root category, one stash per
 * input group, and every submitted link. Invalid entries still count so the
 * message boundary is bounded before any source records are walked in detail.
 */
export function oneTabImportNodeCount(stashes: OneTabStash[]): number {
  let nodes = 1;
  for (const stash of stashes) {
    nodes += 1;
    if (stash && Array.isArray(stash.links)) nodes += stash.links.length;
  }
  return nodes;
}

export function parseOneTabText(
  text: string,
  nameFor: (index: number) => string,
): OneTabParseResult {
  const blocks = text.split(/\r?\n\s*\r?\n/);
  const stashes: OneTabStash[] = [];
  let total = 0;
  let skipped = 0;

  for (const block of blocks) {
    const links: OneTabLinkInput[] = [];
    for (const rawLine of block.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;

      const separator = line.indexOf("|");
      const url = (separator >= 0 ? line.slice(0, separator) : line).trim();
      const title = separator >= 0 ? line.slice(separator + 1).trim() : "";

      if (!isRestorableUrl(url)) {
        skipped += 1;
        continue;
      }

      links.push({ url, title: title || url });
      total += 1;
    }

    if (links.length > 0) {
      stashes.push({ name: nameFor(stashes.length + 1), links });
    }
  }

  return { stashes, total, skipped };
}

export function importOneTabStashes(
  lib: Library,
  stashes: OneTabStash[],
  at = nowMs(),
  categoryName = `导入 ${new Date(at).toLocaleString()}`,
): OneTabImportSummary {
  if (!Array.isArray(stashes)) throw new DataError("E_BAD_FILE");
  if (oneTabImportNodeCount(stashes) > MAX_IMPORT_NODES) {
    throw new DataError("E_IMPORT_TOO_DEEP");
  }

  const category = createCategory(categoryName, { createdAt: at });
  let stashCount = 0;
  let linkCount = 0;
  let skipped = 0;

  for (const stash of stashes) {
    if (!stash || !Array.isArray(stash.links)) continue;

    const record = createStash(stash.name || "导入集合", at);
    const links = [];
    for (const input of stash.links) {
      if (!input || !isRestorableUrl(input.url)) {
        skipped += 1;
        continue;
      }
      links.push(
        createLink({
          title: input.title || input.url,
          url: input.url,
          favicon: input.favicon,
          captured_at_ms: at,
          stash_id: record.id,
        }),
      );
    }

    if (links.length === 0) continue;
    lib.stashes.push(record);
    category.links.push(...links);
    stashCount += 1;
    linkCount += links.length;
  }

  if (linkCount === 0) throw new DataError("E_IMPORT_EMPTY");
  lib.categories.push(category);
  return { stashes: stashCount, links: linkCount, skipped };
}
