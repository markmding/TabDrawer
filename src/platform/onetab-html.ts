import { DataError, MAX_IMPORT_DEPTH, MAX_IMPORT_NODES, MAX_LINK_URL_LENGTH } from "../core/model";
import type { OneTabParseResult, OneTabStash } from "../core/onetab";
import { isRestorableUrl } from "../core/url";

function splitContainers(root: Element, depth = 1): Element[] {
  if (depth > MAX_IMPORT_DEPTH) throw new DataError("E_IMPORT_TOO_DEEP");
  const directAnchors = Array.from(root.children).filter(
    (element) => element.tagName === "A" && element.hasAttribute("href"),
  );
  const blockChildren = Array.from(root.children).filter(
    (element) => element.querySelector("a[href]") !== null,
  );

  if (blockChildren.length === 0) {
    return directAnchors.length > 0 ? [root] : [];
  }

  if (blockChildren.length === 1 && directAnchors.length === 0) {
    return splitContainers(blockChildren[0]!, depth + 1);
  }

  // A list of one-link items is one group, not one group per item.
  const singleAnchorBlocks = blockChildren.every(
    (element) => element.querySelectorAll("a[href]").length === 1,
  );
  const totalAnchors = root.querySelectorAll("a[href]").length;
  if (singleAnchorBlocks && totalAnchors === blockChildren.length + directAnchors.length) {
    return [root];
  }

  return blockChildren.flatMap((element) => splitContainers(element, depth + 1));
}

function stashName(container: Element, index: number, nameFor: (index: number) => string): string {
  const explicit = container.getAttribute("data-title") ?? container.getAttribute("aria-label");
  if (explicit?.trim()) return explicit.trim();

  if (container !== container.ownerDocument.body) {
    const heading = container.querySelector("h1, h2, h3, h4, h5, h6");
    const headingText = heading?.textContent?.trim();
    if (headingText) return headingText;

    const label = Array.from(container.querySelectorAll("[class]")).find((element) => {
      if (element.querySelector("a[href]")) return false;
      const className = typeof element.className === "string" ? element.className : "";
      const matches = /(^|[-_ ])(group|title|label|name)([-_ ]|$)/i.test(className);
      return matches && !!element.textContent?.trim();
    });
    const labelText = label?.textContent?.trim();
    if (labelText) return labelText;
  }

  return nameFor(index);
}

export function parseOneTabHtml(
  html: string,
  nameFor: (index: number) => string,
): OneTabParseResult {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, style, noscript").forEach((element) => element.remove());

  const containers = splitContainers(doc.body);
  const stashes: OneTabStash[] = [];
  let total = 0;
  let skipped = 0;
  let seen = 0;

  for (const container of containers) {
    const links: OneTabStash["links"] = [];

    for (const anchor of Array.from(container.querySelectorAll("a[href]"))) {
      seen += 1;
      if (seen > MAX_IMPORT_NODES - 2) throw new DataError("E_IMPORT_TOO_DEEP");
      const url = anchor.getAttribute("href")?.trim() ?? "";
      if (!isRestorableUrl(url) || url.length > MAX_LINK_URL_LENGTH) {
        skipped += 1;
        continue;
      }

      const title = anchor.textContent?.trim() || url;
      links.push({ url, title });
      total += 1;
    }

    if (links.length > 0) {
      stashes.push({
        name: stashName(container, stashes.length + 1, nameFor),
        links,
      });
    }
  }

  return { stashes, total, skipped };
}
