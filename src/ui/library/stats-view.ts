import type { Category, Link } from "../../core/model";
import {
  countOpens,
  periodStart,
  timestampsFor,
  type StatsPeriod,
  type StatsVolumes,
} from "../../core/stats";
import { formatDateTime, formatTimestamp, t } from "../shared/i18n";
import { contentHeader } from "./content-header";
import { openConfirm } from "./dialogs";
import { h } from "./dom";
import { linkIconElement } from "./link-icon";
import { state } from "./state";
import { clearStatsRemote, fetchStats } from "./stats-data";
import { resetTop10Stats } from "./top10";

const PERIODS: StatsPeriod[] = ["week", "month", "year"];
const PERIOD_KEYS: Record<StatsPeriod, string> = {
  week: "statsPeriodWeek",
  month: "statsPeriodMonth",
  year: "statsPeriodYear",
};

interface LinkRow {
  link: Link;
  categoryPath: string;
  timestamps: number[];
}

function categoryLabel(category: Category): string {
  const name = category.name.trim();
  if (name) return name;
  return category.is_system ? t("categoryUncategorized") : t("libraryUntitled");
}

function collectRows(volumes: StatsVolumes): LinkRow[] {
  const lib = state.lib;
  if (!lib) return [];
  const rows: LinkRow[] = [];
  const walk = (category: Category, parents: string[]): void => {
    const path = [...parents, categoryLabel(category)];
    for (const link of category.links) {
      rows.push({
        link,
        categoryPath: path.join(" / "),
        timestamps: timestampsFor(volumes, link.id),
      });
    }
    for (const child of category.categories) walk(child, path);
  };
  for (const category of lib.categories) walk(category, []);
  return rows;
}

function buildHeader(clear: (() => void) | null): HTMLElement {
  const clearButton = h(
    "button",
    { type: "button", id: "stats-clear", class: "danger", disabled: clear === null },
    t("statsClear"),
  );
  if (clear) clearButton.addEventListener("click", clear);
  return h(
    "div",
    { class: "content-top" },
    contentHeader(t("statsTitle"), {
      meta: t("statsMeta"),
      actions: h("div", { class: "actions" }, clearButton),
    }),
  );
}

function buildPeriodBar(period: StatsPeriod, onSelect: (period: StatsPeriod) => void): HTMLElement {
  const buttons = PERIODS.map((candidate) => {
    const button = h(
      "button",
      {
        type: "button",
        class: candidate === period ? "is-active" : "",
        role: "tab",
        "aria-selected": String(candidate === period),
      },
      t(PERIOD_KEYS[candidate]),
    );
    button.addEventListener("click", () => onSelect(candidate));
    return button;
  });
  return h(
    "div",
    { class: "stats-period-bar" },
    h("span", { class: "hint" }, t("statsPeriodLabel")),
    h("div", { class: "stats-seg", role: "tablist" }, ...buttons),
    h(
      "span",
      { class: "hint stats-period-range" },
      t("statsFrom", [formatDateTime(periodStart(period, Date.now())).slice(0, 16)]),
    ),
  );
}

function statCard(value: string, label: string, sub: string): HTMLElement {
  return h(
    "div",
    { class: "stats-card" },
    h("div", { class: "stats-card-num" }, value),
    h("div", { class: "stats-card-label" }, label),
    h("div", { class: "stats-card-sub" }, sub),
  );
}

function buildStatsBody(
  volumes: StatsVolumes,
  period: StatsPeriod,
  failed: boolean,
  onPeriod: (period: StatsPeriod) => void,
  onClear: () => void,
  notice: string | null,
): HTMLElement[] {
  const now = Date.now();
  const start = periodStart(period, now);
  const rows = collectRows(volumes);
  const periodCount = (row: LinkRow): number => countOpens(row.timestamps, start, now);
  const sorted = [...rows].sort(
    (a, b) =>
      periodCount(b) - periodCount(a) ||
      b.timestamps.length - a.timestamps.length ||
      a.link.title.localeCompare(b.link.title),
  );
  const totalAll = rows.reduce((sum, row) => sum + row.timestamps.length, 0);
  const totalPeriod = rows.reduce((sum, row) => sum + periodCount(row), 0);
  const linksWithOpens = rows.filter((row) => row.timestamps.length > 0).length;
  const lastAll = rows.reduce((latest, row) => Math.max(latest, row.timestamps[0] ?? 0), 0);

  const nodes: HTMLElement[] = [
    buildHeader(onClear),
    buildPeriodBar(period, onPeriod),
    h(
      "div",
      { class: "stats-cards" },
      statCard(String(totalAll), t("statsTotalOpens"), t("statsAllHistory")),
      statCard(
        String(totalPeriod),
        t("statsPeriodOpensLabel", [t(PERIOD_KEYS[period])]),
        t("statsInPeriod"),
      ),
      statCard(
        String(linksWithOpens),
        t("statsLinksWithOpens"),
        t("statsLinksTotal", [String(rows.length)]),
      ),
      statCard(
        lastAll ? formatTimestamp(lastAll, now) : "—",
        t("statsLastOpened"),
        t("statsLocalTime"),
      ),
    ),
  ];

  if (failed) nodes.push(h("div", { class: "stats-note" }, t("statsUnavailable")));
  if (notice) nodes.push(h("div", { class: "stats-note" }, notice));

  const linkRows = sorted.map((row) => {
    const last = row.timestamps[0] ?? 0;
    const properties = h(
      "button",
      { type: "button", class: "stats-properties", "data-edit-link": row.link.id },
      t("statsColumnProperties"),
    );
    return h(
      "tr",
      {},
      h(
        "td",
        {},
        h(
          "div",
          { class: "stats-link-cell" },
          h("span", { class: "stats-link-icon" }, linkIconElement(row.link)),
          h(
            "div",
            { class: "stats-link-text" },
            h("span", { class: "stats-link-title", title: row.link.url }, row.link.title),
            h("span", { class: "stats-link-url", title: row.link.url }, row.link.url),
          ),
        ),
      ),
      h("td", { class: "stats-muted-cell" }, row.categoryPath),
      h("td", { class: "stats-num" }, String(periodCount(row))),
      h("td", { class: "stats-num" }, String(row.timestamps.length)),
      h("td", { class: "stats-muted-cell" }, last ? formatTimestamp(last, now) : "—"),
      h("td", {}, properties),
    );
  });
  if (linkRows.length === 0) {
    linkRows.push(
      h("tr", {}, h("td", { colspan: "6" }, h("div", { class: "stats-empty" }, t("statsNoLinks")))),
    );
  }

  nodes.push(
    h(
      "div",
      { class: "stats-section" },
      h(
        "div",
        { class: "stats-card-title" },
        h("strong", {}, t("statsLinkTableTitle")),
        h("span", { class: "hint" }, t("statsLinkTableHint")),
      ),
      h(
        "div",
        { class: "stats-table-wrap" },
        h(
          "table",
          { class: "stats-table" },
          h(
            "thead",
            {},
            h(
              "tr",
              {},
              h("th", {}, t("statsColumnLink")),
              h("th", {}, t("statsColumnCategory")),
              h("th", { class: "stats-num" }, t("statsColumnPeriodOpens")),
              h("th", { class: "stats-num" }, t("statsColumnTotalOpens")),
              h("th", {}, t("statsColumnLastOpened")),
              h("th", {}),
            ),
          ),
          h("tbody", {}, ...linkRows),
        ),
      ),
    ),
  );

  const records: Array<{ at: number; title: string; path: string }> = [];
  for (const row of rows) {
    for (const at of row.timestamps) {
      if (at >= start && at <= now) {
        records.push({ at, title: row.link.title, path: row.categoryPath });
      }
    }
  }
  records.sort((a, b) => b.at - a.at);
  const MAX_STATS_RECORD_ROWS = 300;
  const recordRows = records
    .slice(0, MAX_STATS_RECORD_ROWS)
    .map((record) =>
      h(
        "tr",
        {},
        h("td", { class: "stats-muted-cell" }, formatDateTime(record.at)),
        h("td", {}, record.title),
        h("td", { class: "stats-muted-cell" }, record.path),
      ),
    );
  if (records.length > MAX_STATS_RECORD_ROWS) {
    recordRows.push(
      h(
        "tr",
        {},
        h(
          "td",
          { colspan: "3" },
          h(
            "div",
            { class: "stats-muted-cell" },
            t("statsRecordsMore", [String(records.length - MAX_STATS_RECORD_ROWS)]),
          ),
        ),
      ),
    );
  }
  if (recordRows.length === 0) {
    recordRows.push(
      h(
        "tr",
        {},
        h("td", { colspan: "3" }, h("div", { class: "stats-empty" }, t("statsEmptyPeriod"))),
      ),
    );
  }
  nodes.push(
    h(
      "div",
      { class: "stats-section" },
      h(
        "div",
        { class: "stats-card-title" },
        h("strong", {}, t("statsRecordsTitle")),
        h(
          "span",
          { class: "hint" },
          t("statsRecordsMeta", [t(PERIOD_KEYS[period]), String(records.length)]),
        ),
      ),
      h(
        "div",
        { class: "stats-table-wrap" },
        h(
          "table",
          { class: "stats-table" },
          h(
            "thead",
            {},
            h(
              "tr",
              {},
              h("th", {}, t("statsColumnOpenedAt")),
              h("th", {}, t("statsColumnLink")),
              h("th", {}, t("statsColumnCategory")),
            ),
          ),
          h("tbody", {}, ...recordRows),
        ),
      ),
    ),
  );
  nodes.push(h("p", { class: "stats-note" }, t("statsNote")));
  return nodes;
}

function createStatsPage(): HTMLElement {
  const root = h("div", { class: "stats-page" });
  let volumes: StatsVolumes | null = null;
  let failed = false;
  let period: StatsPeriod = "week";
  let notice: string | null = null;

  const render = (): void => {
    if (volumes === null) {
      root.replaceChildren(buildHeader(null), h("div", { class: "stats-note" }, t("statsLoading")));
      return;
    }
    const clear = (): void => {
      openConfirm(
        {
          title: t("confirmClearStatsTitle"),
          body: t("confirmClearStatsBody"),
          confirmText: t("statsClearButton"),
        },
        () => {
          void (async () => {
            const ok = await clearStatsRemote();
            if (ok) {
              volumes = {};
              failed = false;
              notice = null;
              resetTop10Stats();
            } else {
              notice = t("statsUnavailable");
            }
            render();
          })();
        },
      );
    };
    root.replaceChildren(
      ...buildStatsBody(
        volumes,
        period,
        failed,
        (next) => {
          period = next;
          render();
        },
        clear,
        notice,
      ),
    );
  };

  render();
  void (async () => {
    const data = await fetchStats();
    volumes = data ?? {};
    failed = data === null;
    render();
  })();
  return root;
}

export function renderStatsPage(): HTMLElement {
  return createStatsPage();
}
