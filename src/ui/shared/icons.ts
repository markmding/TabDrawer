const SVG_NS = "http://www.w3.org/2000/svg";

export type IconName =
  | "folder"
  | "stack"
  | "globe"
  | "trash"
  | "search"
  | "sliders"
  | "keyboard"
  | "pencil"
  | "external"
  | "move"
  | "unlink"
  | "plus"
  | "download"
  | "x"
  | "rotate"
  | "star"
  | "bookmark"
  | "code"
  | "doc"
  | "video"
  | "music"
  | "shop"
  | "mail"
  | "news"
  | "chat"
  | "chart"
  | "help"
  | "copy"
  | "expand"
  | "collapse";

const PATHS: Record<IconName, string[]> = {
  folder: [
    "M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z",
  ],
  stack: ["M12 3 3 8l9 5 9-5-9-5Z", "m3 12 9 5 9-5", "m3 16 9 5 9-5"],
  globe: [
    "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z",
    "M3 12h18",
    "M12 3c2.5 2.4 3.8 5.4 3.8 9s-1.3 6.6-3.8 9c-2.5-2.4-3.8-5.4-3.8-9S9.5 5.4 12 3Z",
  ],
  trash: [
    "M4 7h16",
    "M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2",
    "M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12",
    "M10 11v6",
    "M14 11v6",
  ],
  search: ["M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Z", "m20 20-4-4"],
  sliders: ["M4 7h10", "M18 7h2", "M4 12h4", "M12 12h8", "M4 17h10", "M18 17h2"],
  keyboard: ["M3 7h18v10H3z", "M6 10h.01", "M10 10h.01", "M14 10h.01", "M18 10h.01", "M8 14h8"],
  pencil: ["M4 20h4L18.5 9.5a2.8 2.8 0 0 0-4-4L4 16z", "m13.5 6.5 4 4"],
  external: [
    "M14 4h6v6",
    "m20 4-8.5 8.5",
    "M19 14v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  ],
  move: [
    "M3 7.5A1.5 1.5 0 0 1 4.5 6H9l2 2h8.5A1.5 1.5 0 0 1 21 9.5v8A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z",
    "M9 13.5h6",
    "m13 11.5 2 2-2 2",
  ],
  unlink: ["M9 15 7 17a3 3 0 0 1-4-4l2-2", "m15 9 2-2a3 3 0 0 1 4 4l-2 2", "M8 12h8"],
  plus: ["M12 5v14", "M5 12h14"],
  download: ["M12 4v11", "m8 11 4 4 4-4", "M5 20h14"],
  x: ["m6 6 12 12", "M18 6 6 18"],
  rotate: ["M4 12a8 8 0 1 0 2.3-5.7", "M4 4v5h5"],
  star: ["m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8 6.6 19.7l1.1-6.1L3.2 9.4l6.1-.8z"],
  bookmark: ["M6 3h12v18l-6-4-6 4z"],
  code: ["M8 9l-4 3 4 3", "M16 9l4 3-4 3", "M13 6l-2 12"],
  doc: ["M6 3h9l4 4v14H6z", "M8 8h8", "M8 12h8", "M8 16h5"],
  video: ["M3 6h13v12H3z", "m16 10 5-3v10l-5-3z"],
  music: ["M9 18V6l10-2v12", "M6.5 18a2.5 2.5 0 1 0 5 0", "M16.5 16a2.5 2.5 0 1 0 5 0"],
  shop: ["M5 8h14l-1 12H6z", "M9 8a3 3 0 0 1 6 0"],
  mail: ["M3 5h18v14H3z", "m4 7 8 6 8-6"],
  news: ["M4 4h16v16H4z", "M8 8h8", "M8 12h8", "M8 16h5"],
  chat: ["M4 5h16v11H9l-5 4z"],
  chart: ["M4 20V10", "M10 20V4", "M16 20v-7", "M22 20H2"],
  help: [
    "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z",
    "M9.3 9.5a2.8 2.8 0 1 1 4.6 2.1c-1.1.8-1.9 1.3-1.9 2.4",
    "M12 17h.01",
  ],
  copy: [
    "M9 9h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10a1 1 0 0 1 1-1Z",
    "M15 9V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h4",
  ],
  expand: ["m6 9 6 6 6-6"],
  collapse: ["m6 15 6-6 6 6"],
};

/** Keys users may store in `Link.icon`. */
export const PRESET_ICON_NAMES: IconName[] = [
  "globe",
  "star",
  "bookmark",
  "code",
  "doc",
  "video",
  "music",
  "shop",
  "folder",
  "mail",
  "news",
  "chat",
];

export function icon(name: IconName, className = ""): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", `icon ${className}`.trim());

  for (const d of PATHS[name]) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    svg.append(path);
  }
  return svg;
}
