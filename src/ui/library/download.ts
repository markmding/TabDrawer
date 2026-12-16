import { stampFile } from "../../core/datetime";
import { browser, STORAGE_KEY } from "../../platform/browser";

export function downloadJson(text: string, filename: string): void {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** Dumps storage verbatim, for inspecting data the parser could not read. */
export async function exportRaw(): Promise<void> {
  const stored = await browser.storage.local.get(STORAGE_KEY);
  const text = JSON.stringify(stored[STORAGE_KEY] ?? null, null, 2);
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const stamp = stampFile(Date.now());
  anchor.href = url;
  anchor.download = `tabdrawer-raw-${stamp}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
}
