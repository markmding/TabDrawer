import { LANGUAGE_SETTINGS, type LanguageSetting, type Settings } from "../shared/messages";
import { browser, SETTINGS_KEY } from "./browser";
import { nextRevision, REVISIONS_KEY } from "./revisions";

/**
 * Bumped when a default changes in a way existing installs must pick up.
 * v2: stashing creates a dated stash; links only land in 无集合 when the user
 * turns that off.
 * v3: captureAsBatch renamed to stashOnCapture.
 * v4: field names aligned with the stash vocabulary (closeAfterStash,
 * autoStash, menuStashAll, menuStashCurrent); old names are still read.
 * v5: showTop10 added, default off.
 * v6: detectDuplicates added, default off.
 * v7: showStarred added, default on to keep existing starred blocks visible.
 */
export const SETTINGS_VERSION = 7;

export const DEFAULT_SETTINGS: Settings = {
  settingsVersion: SETTINGS_VERSION,
  closeAfterStash: true,
  autoStash: true,
  language: "auto",
  theme: "system",
  backupInterval: "daily",
  leftClickAction: "all",
  menuStashAll: false,
  menuStashCurrent: false,
  showStarred: true,
  showTop10: false,
  detectDuplicates: false,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isLanguageSetting(value: unknown): value is LanguageSetting {
  return typeof value === "string" && (LANGUAGE_SETTINGS as readonly string[]).includes(value);
}

export function normalizeSettings(raw: unknown): Settings {
  if (!isRecord(raw)) return { ...DEFAULT_SETTINGS };
  const version = typeof raw.settingsVersion === "number" ? raw.settingsVersion : 1;
  const closeAfterStash =
    typeof raw.closeAfterStash === "boolean"
      ? raw.closeAfterStash
      : raw.closeAfterCapture !== false;
  // v2 flipped the default to "create a stash"; v3 renamed captureAsBatch to
  // stashOnCapture; v4 renamed that to autoStash. A pre-v2 stored `false` is
  // indistinguishable from the old default, so those installs use the new default.
  const autoStash =
    typeof raw.autoStash === "boolean"
      ? raw.autoStash
      : typeof raw.stashOnCapture === "boolean"
        ? raw.stashOnCapture
        : version < 2
          ? true
          : raw.captureAsBatch !== false;
  const menuStashAll =
    typeof raw.menuStashAll === "boolean" ? raw.menuStashAll : raw.menuCaptureAll === true;
  const menuStashCurrent =
    typeof raw.menuStashCurrent === "boolean"
      ? raw.menuStashCurrent
      : raw.menuCaptureCurrent === true;
  return {
    settingsVersion: SETTINGS_VERSION,
    closeAfterStash,
    autoStash,
    language: isLanguageSetting(raw.language) ? raw.language : DEFAULT_SETTINGS.language,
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
    menuStashAll,
    menuStashCurrent,
    showStarred: raw.showStarred !== false,
    showTop10: raw.showTop10 === true,
    detectDuplicates: raw.detectDuplicates === true,
  };
}

export async function readSettings(): Promise<Settings> {
  const stored = await browser.storage.local.get(SETTINGS_KEY);
  return normalizeSettings(stored[SETTINGS_KEY]);
}

export async function writeSettings(settings: Settings): Promise<Settings> {
  const normalized = normalizeSettings(settings);
  const revision = await nextRevision("settings");
  await browser.storage.local.set({ [SETTINGS_KEY]: normalized, [REVISIONS_KEY]: revision });
  return normalized;
}
