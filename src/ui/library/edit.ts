import { findLink } from "../../core/library";
import type { Link } from "../../core/model";
import {
  countOpens,
  periodStart,
  timestampsFor,
  type StatsPeriod,
  type StatsVolumes,
} from "../../core/stats";
import { isDisplayableFaviconUrl, isRestorableUrl } from "../../core/url";
import { formatDateTime, formatTimestamp, t } from "../shared/i18n";
import { icon, PRESET_ICON_NAMES, type IconName } from "../shared/icons";
import {
  editCancel,
  editDialog,
  editHeading,
  editIconClear,
  editIconLabel,
  editIconLatest,
  editIconPreview,
  editNotesInput,
  editNotesLabel,
  editPresetGrid,
  editSave,
  editStats,
  editTime,
  editTitleInput,
  editTitleLabel,
  editUrlInput,
  editUrlLabel,
  h,
} from "./dom";
import { state } from "./state";
import { fetchStats } from "./stats-data";
import { run } from "./sync";

let editingId: string | null = null;
let editIcon: string | null = null;
let pendingFaviconUrl: string | null = null;
let currentLink: Link | null = null;
let statsVolumes: StatsVolumes | null = null;
let statsPeriod: StatsPeriod = "week";
let statsRequest = 0;
let iconSaveGeneration = 0;

const PERIOD_KEYS: Record<StatsPeriod, string> = {
  week: "statsPeriodWeek",
  month: "statsPeriodMonth",
  year: "statsPeriodYear",
};

function presetNames(): string[] {
  return PRESET_ICON_NAMES;
}

function previewIcon(): Element {
  if (editIcon && presetNames().includes(editIcon)) return icon(editIcon as IconName);
  const url = pendingFaviconUrl ?? currentLink?.favicon_url ?? "";
  if (isDisplayableFaviconUrl(url)) {
    const img = document.createElement("img");
    img.className = "icon-preview-img";
    img.alt = "";
    img.referrerPolicy = "no-referrer";
    img.src = url;
    img.addEventListener("error", () => img.replaceWith(icon("globe")));
    return img;
  }
  return icon("globe");
}

function renderIconPicker(): void {
  editIconPreview.replaceChildren(previewIcon());
  editIconLatest.disabled = state.readonly;
  editIconClear.disabled = state.readonly;
  editPresetGrid.replaceChildren(
    ...presetNames().map((name) => {
      const button = h(
        "button",
        {
          type: "button",
          class: editIcon === name ? "preset is-active" : "preset",
          title: name,
          "aria-label": name,
          "data-write": "true",
          disabled: state.readonly,
        },
        icon(name as IconName),
      );
      button.addEventListener("click", () => {
        editIcon = name;
        pendingFaviconUrl = null;
        renderIconPicker();
        void persistIcon({ icon: name });
      });
      return button;
    }),
  );
}

async function persistIcon(patch: {
  icon?: string | null;
  favicon_url?: string;
  url?: string;
}): Promise<void> {
  const id = editingId;
  if (!id || state.readonly) return;
  const generation = ++iconSaveGeneration;
  const ok = await run({ type: "link:update", id, patch });
  if (editingId !== id || !ok) return;
  const hit = state.lib ? findLink(state.lib, id) : null;
  if (hit) currentLink = hit.link;
  if (generation !== iconSaveGeneration) return;
  editIcon = hit?.link.icon ?? null;
  pendingFaviconUrl = null;
  renderIconPicker();
}

function setLabels(): void {
  editHeading.textContent = t("editLinkTitle");
  editTitleLabel.textContent = t("editLinkTitleLabel");
  editUrlLabel.textContent = t("editLinkUrlLabel");
  editNotesLabel.textContent = t("editLinkNotesLabel");
  editIconLabel.textContent = t("editLinkIconLabel");
  editIconLatest.textContent = t("editLinkIconLatest");
  editIconClear.textContent = t("editLinkIconClear");
  editCancel.textContent = t("commonCancel");
  editSave.textContent = t("commonSave");
}

function renderEditStats(): void {
  const link = currentLink;
  if (!link || !editingId) return;
  const volumes = statsVolumes ?? {};
  const all = timestampsFor(volumes, link.id);
  const now = Date.now();
  const periodCount = countOpens(all, periodStart(statsPeriod, now), now);
  const periodButtons = (Object.keys(PERIOD_KEYS) as StatsPeriod[]).map((period) => {
    const button = h(
      "button",
      {
        type: "button",
        class: period === statsPeriod ? "is-active" : "",
        role: "tab",
        "aria-selected": String(period === statsPeriod),
      },
      t(PERIOD_KEYS[period]),
    );
    button.addEventListener("click", () => {
      statsPeriod = period;
      renderEditStats();
    });
    return button;
  });
  // Render at most the newest rows; the summary above still reports the full
  // total so long-lived links cannot create an unbounded table.
  const MAX_EDIT_STATS_ROWS = 200;
  const recordRows = all
    .slice(0, MAX_EDIT_STATS_ROWS)
    .map((at) => h("tr", {}, h("td", { class: "edit-stats-time" }, formatDateTime(at))));
  if (all.length > MAX_EDIT_STATS_ROWS) {
    recordRows.push(
      h(
        "tr",
        {},
        h(
          "td",
          { class: "edit-stats-time", colspan: "1" },
          t("statsRecordsMore", [String(all.length - MAX_EDIT_STATS_ROWS)]),
        ),
      ),
    );
  }
  editStats.replaceChildren(
    h("h3", { class: "edit-stats-title" }, t("editStatsTitle")),
    h(
      "div",
      { class: "edit-stats-summary" },
      h("span", {}, t("editStatsTotal", [String(all.length)])),
      h("span", {}, t("editStatsLast", [all.length ? formatTimestamp(all[0]!, now) : "—"])),
    ),
    h(
      "div",
      { class: "edit-stats-period" },
      h("span", { class: "hint" }, t("editStatsPeriod")),
      h("div", { class: "edit-stats-seg", role: "tablist" }, ...periodButtons),
      h("span", {}, t("editStatsPeriodOpens", [String(periodCount)])),
    ),
    h("h4", { class: "edit-stats-records-title" }, t("editStatsRecords")),
    all.length > 0
      ? h(
          "div",
          { class: "edit-stats-table-wrap" },
          h(
            "table",
            { class: "edit-stats-table" },
            h("thead", {}, h("tr", {}, h("th", {}, t("statsColumnOpenedAt")))),
            h("tbody", {}, ...recordRows),
          ),
        )
      : h("div", { class: "edit-stats-empty" }, t("editStatsEmpty")),
  );
}

export function openEditLink(id: string): void {
  if (editDialog.open) return;
  const lib = state.lib;
  const hit = lib ? findLink(lib, id) : null;
  if (!hit) return;
  const link = hit.link;
  editingId = id;
  currentLink = link;
  editIcon = link.icon;
  pendingFaviconUrl = null;
  iconSaveGeneration += 1;
  setLabels();
  editTitleInput.value = link.title;
  editUrlInput.value = link.url;
  editUrlInput.setCustomValidity("");
  editNotesInput.value = link.notes;
  editTime.textContent = t("editLinkTime", [formatDateTime(link.captured_at_ms)]);
  renderIconPicker();
  statsVolumes = null;
  statsPeriod = "week";
  editStats.hidden = true;
  editStats.replaceChildren();
  const request = ++statsRequest;
  void (async () => {
    const data = await fetchStats();
    if (editingId !== id || request !== statsRequest) return;
    statsVolumes = data ?? {};
    editStats.hidden = false;
    renderEditStats();
  })();
  editDialog.showModal();
}

function closeEdit(): void {
  editDialog.close();
}

editCancel.addEventListener("click", closeEdit);

editDialog.addEventListener("close", () => {
  editingId = null;
  currentLink = null;
  pendingFaviconUrl = null;
  statsVolumes = null;
  statsRequest += 1;
  iconSaveGeneration += 1;
  editStats.hidden = true;
  editStats.replaceChildren();
});

editSave.addEventListener("click", () => {
  const id = editingId;
  if (!id) return;
  const url = editUrlInput.value.trim();
  if (!isRestorableUrl(url)) {
    editUrlInput.setCustomValidity(t("editLinkUrlInvalid"));
    editUrlInput.reportValidity();
    return;
  }
  editUrlInput.setCustomValidity("");
  const patch: {
    title: string;
    url: string;
    notes: string;
    icon: string | null;
    favicon_url?: string;
  } = {
    title: editTitleInput.value.trim(),
    url,
    notes: editNotesInput.value.trim(),
    icon: editIcon,
  };
  if (pendingFaviconUrl) patch.favicon_url = pendingFaviconUrl;
  void (async () => {
    if (await run({ type: "link:update", id, patch })) editDialog.close();
  })();
});

editIconLatest.addEventListener("click", () => {
  if (!currentLink) return;
  const raw = editUrlInput.value.trim();
  if (!isRestorableUrl(raw)) {
    editUrlInput.setCustomValidity(t("editLinkUrlInvalid"));
    editUrlInput.reportValidity();
    return;
  }
  editUrlInput.setCustomValidity("");
  editIcon = null;
  const parsed = new URL(raw);
  pendingFaviconUrl = `${parsed.origin}/favicon.ico?v=${Date.now()}`;
  renderIconPicker();
  const patch: { icon: null; favicon_url: string; url?: string } = {
    icon: null,
    favicon_url: pendingFaviconUrl,
  };
  if (raw !== currentLink.url) patch.url = raw;
  void persistIcon(patch);
});

editIconClear.addEventListener("click", () => {
  editIcon = null;
  pendingFaviconUrl = null;
  renderIconPicker();
  void persistIcon({ icon: null });
});
