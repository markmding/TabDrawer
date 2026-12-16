import { browser } from "../platform/browser";
import { formatDateMinute, formatDateTime, relativeBucket } from "../core/datetime";
import type { LanguageSetting } from "./messages";
import en from "../_locales/en/messages.json";
import zhCN from "../_locales/zh_CN/messages.json";

export type Language = "zh_CN" | "en";

type Catalog = Record<string, { message: string }>;

const CATALOGS: Record<Language, Catalog> = {
  zh_CN: zhCN,
  en,
};

let activeLanguage: Language | null = null;

export function resolveLanguage(setting: LanguageSetting, uiLanguage: string): Language {
  if (setting === "zh_CN" || setting === "en") return setting;
  return /^zh/i.test(uiLanguage) ? "zh_CN" : "en";
}

export function browserLanguage(): Language {
  return /^zh/i.test(browser.i18n.getUILanguage()) ? "zh_CN" : "en";
}

export function setLanguage(language: Language): void {
  activeLanguage = language;
}

export function getLanguage(): Language {
  return activeLanguage ?? browserLanguage();
}

function substitute(text: string, substitutions?: string | string[]): string {
  if (substitutions === undefined) return text;
  const values = Array.isArray(substitutions) ? substitutions : [substitutions];
  return values.reduce((acc, value, index) => acc.replaceAll(`$${index + 1}`, value), text);
}

export function t(key: string, substitutions?: string | string[]): string {
  const message = CATALOGS[getLanguage()][key]?.message;
  if (message) return substitute(message, substitutions);
  return browser.i18n.getMessage(key, substitutions) || key;
}

export function errorText(code: string): string {
  return t(`error${code}`);
}

export { formatDateTime };

/**
 * Relative inside the last week (localized), absolute `YYYY-MM-DD HH:mm` after.
 * Use `formatDateTime` when full precision (with seconds) is needed.
 */
export function formatTimestamp(at: number, now = Date.now()): string {
  const bucket = relativeBucket(at, now);
  switch (bucket.kind) {
    case "just-now":
      return t("timeJustNow");
    case "minutes":
      return t("timeMinutesAgo", [String(bucket.value)]);
    case "hours":
      return t("timeHoursAgo", [String(bucket.value)]);
    case "yesterday":
      return t("timeYesterday");
    case "days":
      return t("timeDaysAgo", [String(bucket.value)]);
    default:
      return formatDateMinute(at);
  }
}
