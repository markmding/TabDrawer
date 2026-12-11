import { browser } from "../platform/browser";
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

export function formatDate(at: number): string {
  const locale = getLanguage() === "zh_CN" ? "zh-CN" : "en-US";
  return new Intl.DateTimeFormat(locale, {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(at));
}
