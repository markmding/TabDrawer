export function isRestorableUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const MAX_INLINE_FAVICON_LENGTH = 256 * 1024;
const INLINE_FAVICON_PATTERN =
  /^data:image\/(?:png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/=]+$/i;

const MAX_REMOTE_FAVICON_LENGTH = 4096;

/** True only for locally embedded raster favicons. */
export function isInlineFaviconUrl(value: string | undefined): boolean {
  if (!value || value.length > MAX_INLINE_FAVICON_LENGTH) return false;
  return INLINE_FAVICON_PATTERN.test(value);
}

/** True for normal http(s) favicon URLs; unsafe schemes are rejected. */
export function isRemoteFaviconUrl(value: string | undefined): boolean {
  return Boolean(value && value.length <= MAX_REMOTE_FAVICON_LENGTH && isRestorableUrl(value));
}

/** Favicons that may be rendered: inline raster data or http(s) remote URLs. */
export function isDisplayableFaviconUrl(value: string | undefined): boolean {
  return isInlineFaviconUrl(value) || isRemoteFaviconUrl(value);
}

export function sanitizeFaviconUrl(value: string | undefined): string {
  if (!value) return "";
  if (isRemoteFaviconUrl(value)) return value;
  return isInlineFaviconUrl(value) ? value : "";
}

export function tabTitle(title: string | undefined, url: string): string {
  const trimmed = title?.trim();
  return trimmed ? trimmed : url;
}
