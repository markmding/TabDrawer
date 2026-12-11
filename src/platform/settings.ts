import type { Settings } from "../shared/messages";
import { browser, SETTINGS_KEY } from "./browser";

export const DEFAULT_SETTINGS: Settings = { closeAfterCapture: true };

export async function readSettings(): Promise<Settings> {
  const stored = await browser.storage.local.get(SETTINGS_KEY);
  const raw = stored[SETTINGS_KEY];
  if (!raw || typeof raw !== "object") return { ...DEFAULT_SETTINGS };
  const value = raw as Partial<Settings>;
  return { closeAfterCapture: value.closeAfterCapture !== false };
}

export async function writeSettings(settings: Settings): Promise<void> {
  await browser.storage.local.set({ [SETTINGS_KEY]: settings });
}
