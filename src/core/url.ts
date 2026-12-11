export function isRestorableUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function sanitizeFaviconUrl(value: string | undefined): string {
  if (!value) return "";
  return isRestorableUrl(value) ? value : "";
}

export function pageTitle(title: string | undefined, url: string): string {
  const trimmed = title?.trim();
  return trimmed ? trimmed : url;
}
