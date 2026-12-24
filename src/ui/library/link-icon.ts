import type { Link } from "../../core/model";
import { isDisplayableFaviconUrl } from "../../core/url";
import { icon, PRESET_ICON_NAMES, type IconName } from "../shared/icons";
import { h } from "./dom";

const PRESET_ICONS = new Set<string>(PRESET_ICON_NAMES);

export function linkIconElement(link: Link): HTMLElement {
  const wrap = h("span", { class: "link-icon type-link" });
  if (link.icon && PRESET_ICONS.has(link.icon)) {
    wrap.append(icon(link.icon as IconName));
    return wrap;
  }
  // Remote favicons are rendered directly by the extension page; no-referrer
  // avoids leaking the extension page URL, and errors fall back to the globe.
  const faviconUrl = link.favicon_url;
  if (isDisplayableFaviconUrl(faviconUrl)) {
    const img = document.createElement("img");
    img.className = "link-favicon";
    img.alt = "";
    img.referrerPolicy = "no-referrer";
    img.loading = "lazy";
    img.decoding = "async";
    img.src = faviconUrl;
    img.addEventListener("error", () => img.replaceWith(icon("globe")));
    wrap.append(img);
    return wrap;
  }
  wrap.append(icon("globe"));
  return wrap;
}
