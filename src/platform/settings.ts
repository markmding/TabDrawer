import type { Settings } from "../shared/messages";
import { browser, SETTINGS_KEY } from "./browser";

export const DEFAULT_SETTINGS: Settings = {
  closeAfterCapture: true,
  captureAsBatch: false,
  language: "auto",
  theme: "system",
  backupInterval: "daily",
  leftClickAction: "all",
  menuCaptureAll: false,
  menuCaptureCurrent: false,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function normalizeSettings(raw: unknown): Settings {
  if (!isRecord(raw)) return { ...DEFAULT_SETTINGS };
  return {
    closeAfterCapture: raw.closeAfterCapture !== false,
    captureAsBatch: raw.captureAsBatch === true,
    language:
      raw.language === "zh_CN" || raw.language === "en" || raw.language === "auto"
        ? raw.language
        : DEFAULT_SETTINGS.language,
    theme:
      raw.theme === "light" || raw.theme === "dark" || raw.theme === "system"
        ? raw.theme
        : DEFAULT_SETTINGS.theme,
    backupInterval:
      raw.backupInterval === "off" ||
      raw.backupInterval === "daily" ||
      raw.backupInterval === "weekly" ||
      raw.backupInterval === "monthly"
        ? raw.backupInterval
        : DEFAULT_SETTINGS.backupInterval,
    leftClickAction: raw.leftClickAction === "current" ? "current" : "all",
    menuCaptureAll: raw.menuCaptureAll === true,
    menuCaptureCurrent: raw.menuCaptureCurrent === true,
  };
}

export async function readSettings(): Promise<Settings> {
  const stored = await browser.storage.local.get(SETTINGS_KEY);
  return normalizeSettings(stored[SETTINGS_KEY]);
}

export async function writeSettings(settings: Settings): Promise<Settings> {
  const normalized = normalizeSettings(settings);
  await browser.storage.local.set({ [SETTINGS_KEY]: normalized });
  return normalized;
}
