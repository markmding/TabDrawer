import { h } from "./dom";

export interface ContentHeaderOptions {
  /** Ancestor labels, outermost first. One label adds no context over the title. */
  crumbs?: string[];
  meta?: string;
  actions?: Node;
}

/** Shared page heading: one title, optional context trail, meta text and actions. */
export function contentHeader(title: string, options: ContentHeaderOptions = {}): HTMLElement {
  const head = h("div", { class: "content-head" });
  const trail = options.crumbs ?? [];
  if (trail.length > 1) head.append(h("div", { class: "crumbs" }, trail.join(" / ")));
  const row = h("div", { class: "head-row" }, h("h1", { class: "content-title" }, title));
  if (options.meta !== undefined) row.append(h("span", { class: "content-meta" }, options.meta));
  if (options.actions) row.append(options.actions);
  head.append(row);
  return head;
}
