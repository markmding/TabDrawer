import { findCategory } from "../../core/library";
import type { Library } from "../../core/model";
import { browser } from "../../platform/browser";
import type { Req, Res } from "../../shared/messages";
import { errorText, t } from "../shared/i18n";
import { banner, content, h, notice, tree } from "./dom";
import { exportRaw } from "./download";
import { openConfirm } from "./dialogs";
import {
  categoryCount,
  hasVisibleDuplicates,
  hasVisibleStarred,
  hasVisibleTop,
  rebuildCounts,
  renderContent,
  renderTree,
} from "./render";
import { pruneSelectionToVisible } from "./selection";
import { DUPLICATES_VIEW, STARRED_VIEW, TOP_VIEW, state } from "./state";
import { loadTop10Stats } from "./top10";

export async function send<T>(req: Req): Promise<Res<T>> {
  try {
    return (await browser.runtime.sendMessage(req)) as Res<T>;
  } catch {
    // The background worker can stop between messages (browser crash/update,
    // or MV3 eviction). Treat it as a failed request instead of throwing into
    // the click handler; nothing was confirmed as written.
    return { ok: false, code: "E_UNKNOWN" };
  }
}

/** How long a transient success banner stays visible before hiding itself. */
export const BANNER_AUTO_HIDE_MS = 4000;

let bannerTimer: number | null = null;

function clearBannerTimer(): void {
  if (bannerTimer !== null) {
    window.clearTimeout(bannerTimer);
    bannerTimer = null;
  }
}

/**
 * Show an action banner. Only callers that pass autoHideMs get a self-hiding
 * success message; errors, warnings and the readonly banner stay until the
 * next refresh or action replaces them.
 */
export function showBanner(text: string, danger = false, autoHideMs?: number): void {
  clearBannerTimer();
  banner.textContent = text;
  banner.hidden = false;
  banner.classList.toggle("danger", danger);
  if (autoHideMs !== undefined && autoHideMs > 0) {
    bannerTimer = window.setTimeout(() => {
      bannerTimer = null;
      // A later banner may have replaced this one; never hide that newer text.
      if (banner.textContent !== text) return;
      hideBanner();
    }, autoHideMs);
  }
}

export function hideBanner(): void {
  clearBannerTimer();
  banner.hidden = true;
}

export function showReadonlyBanner(code: string): void {
  clearBannerTimer();
  const retry = h("button", { type: "button" }, t("commonRetry"));
  retry.addEventListener("click", () => void refresh());
  const raw = h("button", { type: "button" }, t("libraryExportRaw"));
  raw.addEventListener("click", () => void exportRaw());

  banner.replaceChildren(
    h("span", {}, t("libraryReadonly", [code])),
    h("div", { class: "banner-actions" }, retry, raw),
  );
  banner.hidden = false;
  banner.classList.add("danger");
}

export function render(): void {
  if (!state.lib) return;
  rebuildCounts();
  normalizeSelection();
  renderTree();
  renderContent();
  enforceTopOptOut();
  pruneSelectionToVisible();
  applyReadonly();
  renderQuarantineNotice();
}

/**
 * Last line of defence for a stale DOM: when the option is off neither the
 * source view nor a TOP block may survive in either pane, whatever earlier
 * render path produced it.
 */
function enforceTopOptOut(): void {
  if (state.settings.showTop10) return;
  let stale = content.querySelector(".top10-block, .top-view") !== null;
  if (state.selected === TOP_VIEW) {
    state.selected = "all";
    stale = true;
  }
  if (stale) renderContent();
  content.querySelectorAll(".top10-block, .top-view").forEach((node) => node.remove());
  tree.querySelectorAll('[data-select="virtual:top"]').forEach((node) => node.remove());
}

/** A virtual view that lost its data or setting cannot stay selected. */
function normalizeSelection(): void {
  const lib = state.lib;
  if (!lib) return;
  if (state.selected === STARRED_VIEW) {
    if (!hasVisibleStarred(lib)) state.selected = "all";
    return;
  }
  if (state.selected === TOP_VIEW) {
    if (!hasVisibleTop(lib)) state.selected = "all";
    return;
  }
  if (state.selected === DUPLICATES_VIEW) {
    if (!hasVisibleDuplicates(lib)) state.selected = "all";
    return;
  }
  if (state.selected === "all" || state.selected === "trash" || state.selected === "stats") return;
  const hit = findCategory(lib, state.selected);
  if (hit?.category.is_system && categoryCount(hit.category) === 0) state.selected = "all";
}

/**
 * A damaged node is preserved but invisible in the tree; say so instead of
 * letting the user assume it was never there.
 */
export function renderQuarantineNotice(): void {
  const count = state.lib?.quarantine?.length ?? 0;
  if (count === 0) {
    notice.hidden = true;
    notice.replaceChildren();
    return;
  }
  const raw = h("button", { type: "button" }, t("libraryExportRaw"));
  raw.addEventListener("click", () => void exportRaw());
  const clear = h(
    "button",
    { type: "button", class: "danger", "data-clear-quarantine": "true" },
    t("libraryQuarantineClear"),
  );
  clear.addEventListener("click", () => {
    openConfirm(
      {
        title: t("confirmClearQuarantineTitle"),
        body: t("confirmClearQuarantineBody", [String(count)]),
        confirmText: t("libraryQuarantineClear"),
      },
      () => void run({ type: "quarantine:clear" }),
    );
  });
  notice.replaceChildren(
    h("span", {}, t("libraryQuarantine", [String(count)])),
    h("div", { class: "banner-actions" }, raw, clear),
  );
  notice.hidden = false;
}

export function refreshContent(): void {
  renderContent();
  pruneSelectionToVisible();
  applyReadonly();
}

export function applyReadonly(): void {
  document.querySelectorAll<HTMLButtonElement>("[data-write]").forEach((element) => {
    element.disabled =
      state.readonly ||
      element.dataset.emptyRestore === "true" ||
      element.dataset.cleanupEmpty === "true";
  });
}

export async function refresh(clearBanner = true): Promise<void> {
  const generation = ++state.refreshGeneration;
  let res: Res<Library>;
  try {
    res = await send<Library>({ type: "library:get" });
  } catch {
    if (generation !== state.refreshGeneration) return;
    state.readonly = true;
    showReadonlyBanner("E_STORAGE_READ");
    applyReadonly();
    return;
  }
  if (generation !== state.refreshGeneration) return;

  if (!res.ok) {
    state.readonly = true;
    showReadonlyBanner(res.code);
    applyReadonly();
    return;
  }
  state.readonly = false;
  state.lib = res.data;
  if (typeof res.revision === "number") state.seenLibraryRevision = res.revision;
  if (clearBanner) hideBanner();
  render();
}

export async function run(req: Req): Promise<boolean> {
  if (state.readonly) return false;
  const res = await send(req);
  if (!res.ok) {
    showBanner(t("libraryActionFailed", [errorText(res.code)]), true);
    return false;
  }
  await refresh();
  if (res.warning) showBanner(t("libraryBackupWarning"), false);
  return true;
}

export async function openLinkById(id: string): Promise<void> {
  const res = await send<boolean>({ type: "link:open", id });
  if (!res.ok) {
    showBanner(t("libraryActionFailed", [errorText(res.code)]), true);
    return;
  }
  if (res.ok && state.settings.showTop10) {
    // TOP is also a sidebar destination, so an open from any view can change
    // its ranking and count. Refresh the cached stats before the next render.
    await loadTop10Stats(true);
    if (state.settings.showTop10) {
      renderTree();
      if (!state.query.trim() && (state.selected === "all" || state.selected === TOP_VIEW)) {
        renderContent();
      }
    }
  }
}
