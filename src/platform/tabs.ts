import { DataError, type Page } from "../core/model";
import { isRestorableUrl, pageTitle, sanitizeFaviconUrl } from "../core/url";
import { browser } from "./browser";

export interface CapturedPage {
  title: string;
  url: string;
  favicon: string;
  favicon_url: string;
}

export interface Capture {
  pages: CapturedPage[];
  tabIds: number[];
  windowId: number;
  skipped: number;
}

export async function captureWindowTabs(): Promise<Capture> {
  const [focused] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
  let windowId = focused?.windowId;

  if (windowId === undefined) {
    const [current] = await browser.tabs.query({ active: true, currentWindow: true });
    windowId = current?.windowId;
  }
  if (windowId === undefined) throw new DataError("E_NO_TABS");

  const tabs = await browser.tabs.query({ windowId });
  tabs.sort((a, b) => (a.index ?? 0) - (b.index ?? 0));

  const pages: CapturedPage[] = [];
  const tabIds: number[] = [];
  let skipped = 0;

  for (const tab of tabs) {
    if (tab.pinned) continue;
    const url = tab.url ?? "";
    if (!url || !isRestorableUrl(url)) {
      skipped += 1;
      continue;
    }
    pages.push({
      title: pageTitle(tab.title, url),
      url,
      favicon: tab.favIconUrl ?? "",
      favicon_url: sanitizeFaviconUrl(tab.favIconUrl ?? ""),
    });
    if (tab.id !== undefined) tabIds.push(tab.id);
  }

  return { pages, tabIds, windowId, skipped };
}

export async function captureActiveTab(): Promise<Capture> {
  const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab || tab.windowId === undefined) throw new DataError("E_NO_TABS");

  const url = tab.url ?? "";
  if (tab.pinned || !url || !isRestorableUrl(url)) {
    return { pages: [], tabIds: [], windowId: tab.windowId, skipped: tab.pinned ? 0 : 1 };
  }

  return {
    pages: [
      {
        title: pageTitle(tab.title, url),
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

  const remaining = await browser.tabs.query({ windowId });
  if (remaining.length <= tabIds.length) {
    // Firefox closes the window when its last tab closes; keep one page alive.
    await browser.tabs.create({ windowId, active: true });
  }
  await browser.tabs.remove(tabIds);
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

export async function openPage(url: string): Promise<void> {
  if (!isRestorableUrl(url)) return;
  await browser.tabs.create({ url, active: true });
}

export async function restoreGroup(pages: Page[]): Promise<number> {
  const urls = pages.map((page) => page.url).filter(isRestorableUrl);
  if (urls.length === 0) return 0;
  await browser.windows.create({ url: urls });
  return urls.length;
}
