import type { Library } from "../../core/model";
import { browser } from "../../platform/browser";
import type { Req, Res } from "../../shared/messages";
import { errorText, t } from "../shared/i18n";
import { banner, h, notice } from "./dom";
import { exportRaw } from "./download";
import { rebuildCounts, renderContent, renderTree } from "./render";
import { pruneSelectionToVisible } from "./selection";
import { state } from "./state";

export async function send<T>(req: Req): Promise<Res<T>> {
  return (await browser.runtime.sendMessage(req)) as Res<T>;
}

export function showBanner(text: string, danger = false): void {
  banner.textContent = text;
  banner.hidden = false;
  banner.classList.toggle("danger", danger);
}

export function hideBanner(): void {
  banner.hidden = true;
}

export function showReadonlyBanner(code: string): void {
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
  renderTree();
  renderContent();
  pruneSelectionToVisible();
  applyReadonly();
  renderQuarantineNotice();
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
  notice.replaceChildren(
    h("span", {}, t("libraryQuarantine", [String(count)])),
    h("div", { class: "banner-actions" }, raw),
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
    element.disabled = state.readonly || element.dataset.emptyRestore === "true";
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
  return true;
}
