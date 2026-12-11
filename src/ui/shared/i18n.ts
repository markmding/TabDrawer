import { browser } from "../../platform/browser";

export function t(key: string, substitutions?: string | string[]): string {
  const message = browser.i18n.getMessage(key, substitutions);
  return message || key;
}

export function errorText(code: string): string {
  const key = `error${code}`;
  const message = browser.i18n.getMessage(key);
  return message || code;
}

export function formatDate(at: number): string {
  const locale = browser.i18n.getUILanguage();
  return new Intl.DateTimeFormat(locale, {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(at));
}
