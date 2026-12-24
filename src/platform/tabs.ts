import { DataError } from "../core/model";
import { isRestorableUrl, tabTitle, sanitizeFaviconUrl } from "../core/url";
import { browser } from "./browser";

export interface CapturedLink {
  title: string;
  url: string;
  favicon: string;
  favicon_url: string;
}

export interface StashCapture {
  links: CapturedLink[];
  tabIds: number[];
  windowId: number;
  skipped: number;
}

export async function stashWindowTabs(): Promise<StashCapture> {
  const [focused] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
  let windowId = focused?.windowId;

  if (windowId === undefined) {
    const [current] = await browser.tabs.query({ active: true, currentWindow: true });
    windowId = current?.windowId;
  }
  if (windowId === undefined) throw new DataError("E_NO_TABS");

  const tabs = await browser.tabs.query({ windowId });
  tabs.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

  const links: CapturedLink[] = [];
  const tabIds: number[] = [];
  let skipped = 0;

  for (const tab of tabs) {
    if (tab.pinned) continue;
    const url = tab.url ?? "";
    if (!url || !isRestorableUrl(url)) {
      skipped += 1;
      continue;
    }
    links.push({
      title: tabTitle(tab.title, url),
      url,
      favicon: tab.favIconUrl ?? "",
      favicon_url: sanitizeFaviconUrl(tab.favIconUrl ?? ""),
    });
    if (tab.id !== undefined) tabIds.push(tab.id);
  }

  return { links, tabIds, windowId, skipped };
}

export async function stashActiveTab(): Promise<StashCapture> {
  const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab || tab.windowId === undefined) throw new DataError("E_NO_TABS");

  const url = tab.url ?? "";
  if (tab.pinned || !url || !isRestorableUrl(url)) {
    return { links: [], tabIds: [], windowId: tab.windowId, skipped: tab.pinned ? 0 : 1 };
  }

  return {
    links: [
      {
        title: tabTitle(tab.title, url),
        url,
        favicon: tab.favIconUrl ?? "",
        favicon_url: sanitizeFaviconUrl(tab.favIconUrl ?? ""),
      },
    ],
    tabIds: tab.id === undefined ? [] : [tab.id],
    windowId: tab.windowId,
    skipped: 0,
  };
}

export async function closeTabs(windowId: number, tabIds: number[]): Promise<void> {
  if (tabIds.length === 0) return;

  const captured = new Set(tabIds);
  const remaining = await browser.tabs.query({ windowId });
  const toClose = remaining.flatMap((tab) =>
    tab.id !== undefined && captured.has(tab.id) ? [tab.id] : [],
  );
  if (toClose.length === 0) return;
  const survivors = remaining.some((tab) => tab.id === undefined || !captured.has(tab.id));
  if (!survivors) {
    // Firefox closes the window when its last tab closes; keep one page alive.
    await browser.tabs.create({ windowId, active: true });
  }
  await browser.tabs.remove(toClose);
}

export async function openLibrary(): Promise<void> {
  const url = browser.runtime.getURL("ui/library/index.html");
  const existing = await browser.tabs.query({ url });
  const tab = existing[0];

  if (tab?.id !== undefined) {
    await browser.tabs.update(tab.id, { active: true });
    if (tab.windowId !== undefined) {
      await browser.windows.update(tab.windowId, { focused: true });
    }
    return;
  }

  await browser.tabs.create({ url });
}

export async function openLink(url: string): Promise<void> {
  if (!isRestorableUrl(url)) return;
  await browser.tabs.create({ url, active: true });
}

export async function restoreStash(links: Array<{ url: string; title?: string }>): Promise<number> {
  const urls = links.map((link) => link.url).filter(isRestorableUrl);
  if (urls.length === 0) return 0;
  await browser.windows.create({ url: urls });
  return urls.length;
}
