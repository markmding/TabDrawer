import { browser } from "../platform/browser";
import { formatDateMinute, formatDateTime, relativeBucket } from "../core/datetime";
import type { LanguageSetting } from "./messages";
import en from "../_locales/en/messages.json";
import zhCN from "../_locales/zh_CN/messages.json";
import ja from "../_locales/ja/messages.json";
import ko from "../_locales/ko/messages.json";
import es from "../_locales/es/messages.json";
import fr from "../_locales/fr/messages.json";
import de from "../_locales/de/messages.json";
import ptBR from "../_locales/pt_BR/messages.json";
import ru from "../_locales/ru/messages.json";

export type Language = Exclude<LanguageSetting, "auto">;

type Catalog = Record<string, { message: string }>;

const CATALOGS: Record<Language, Catalog> = {
  zh_CN: zhCN,
  en,
  ja,
  ko,
  es,
  fr,
  de,
  pt_BR: ptBR,
  ru,
};

const LOCALE_PREFIXES: ReadonlyArray<readonly [prefix: string, language: Language]> = [
  ["zh", "zh_CN"],
  ["en", "en"],
  ["ja", "ja"],
  ["ko", "ko"],
  ["es", "es"],
  ["fr", "fr"],
  ["de", "de"],
  ["pt", "pt_BR"],
  ["ru", "ru"],
];

const HTML_TAGS: Record<Language, string> = {
  zh_CN: "zh-CN",
  en: "en",
  ja: "ja",
  ko: "ko",
  es: "es",
  fr: "fr",
  de: "de",
  pt_BR: "pt-BR",
  ru: "ru",
};

let activeLanguage: Language | null = null;

export function resolveLanguage(setting: LanguageSetting, uiLanguage: string): Language {
  if (setting !== "auto") return setting;
  const locale = uiLanguage.toLowerCase().replaceAll("_", "-");
  return LOCALE_PREFIXES.find(([prefix]) => locale.startsWith(prefix))?.[1] ?? "en";
}

export function browserLanguage(): Language {
  return resolveLanguage("auto", browser.i18n.getUILanguage());
}

export function htmlLanguageTag(language: Language): string {
  return HTML_TAGS[language];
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
