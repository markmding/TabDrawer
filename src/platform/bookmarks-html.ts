import {
  DataError,
  MAX_IMPORT_DEPTH,
  MAX_IMPORT_NODES,
  MAX_LINK_URL_LENGTH,
  SCHEMA_VERSION,
  createCategory,
  createLink,
  nowMs,
  type Category,
} from "../core/model";
import { isRestorableUrl } from "../core/url";

export interface BookmarksImport {
  /** v4 export envelope content: folders are categories, links have no stash. */
  categories: Category[];
  links: number;
  skipped: number;
}

/**
 * Netscape bookmark files (`<!DOCTYPE NETSCAPE-Bookmark-file-1>`), as exported
 * by Chromium/Firefox bookmark managers. Folder structure maps to categories;
 * bookmarks carry no "capture" origin, so they get no stash.
 */
export function parseBookmarksHtml(html: string, at = nowMs()): BookmarksImport {
  const doc = new DOMParser().parseFromString(html, "text/html");
  let links = 0;
  let skipped = 0;
  let nodes = 0;

  const parseLink = (anchor: Element): ReturnType<typeof createLink> | null => {
    nodes += 1;
    if (nodes > MAX_IMPORT_NODES) throw new DataError("E_IMPORT_TOO_DEEP");
    const url = anchor.getAttribute("href")?.trim() ?? "";
    if (!isRestorableUrl(url) || url.length > MAX_LINK_URL_LENGTH) {
      skipped += 1;
      return null;
    }
    const added = Number(anchor.getAttribute("add_date"));
    const captured = Number.isFinite(added) && added > 0 ? added * 1000 : at;
    links += 1;
    return createLink({
      title: anchor.textContent?.trim() || url,
      url,
      captured_at_ms: captured,
    });
  };

  const parseList = (
    dl: Element,
    linkTarget: Category,
    folders: Category[],
    depth: number,
  ): void => {
    if (depth > MAX_IMPORT_DEPTH) throw new DataError("E_IMPORT_TOO_DEEP");
    let pending: Category | null = null;
    for (const child of Array.from(dl.children)) {
      const tag = child.tagName.toUpperCase();
      if (tag === "DT") {
        const heading = child.querySelector("h3");
        const anchor = child.querySelector("a[href]");
        if (heading) {
          nodes += 1;
          if (nodes > MAX_IMPORT_NODES) throw new DataError("E_IMPORT_TOO_DEEP");
          const folder = createCategory(heading.textContent?.trim() || "", { createdAt: at });
          folders.push(folder);
          pending = folder;
          const nested = child.querySelector("dl");
          if (nested) parseList(nested, folder, folder.categories, depth + 1);
        } else if (anchor) {
          const link = parseLink(anchor);
          if (link) linkTarget.links.push(link);
        }
      } else if (tag === "DL") {
        if (pending) parseList(child, pending, pending.categories, depth + 1);
        else parseList(child, linkTarget, folders, depth);
      }
    }
  };

  const system = createCategory("", { is_system: true, createdAt: at });
  const folders: Category[] = [];
  const root = doc.querySelector("dl");
  if (root) parseList(root, system, folders, 1);

  const categories = system.links.length > 0 ? [system, ...folders] : folders;
  return { categories, links, skipped };
}

/** Wraps parsed folders as a standard v4 export, so importLibrary handles it. */
export function bookmarksEnvelope(parsed: BookmarksImport, at = nowMs()): string {
  return JSON.stringify({
    app: "TabDrawer",
    schemaVersion: SCHEMA_VERSION,
    exported_at_ms: at,
    categories: parsed.categories,
    stashes: [],
  });
}

export function bookmarksExportText(html: string, at = nowMs()): string {
  return bookmarksEnvelope(parseBookmarksHtml(html, at), at);
}
