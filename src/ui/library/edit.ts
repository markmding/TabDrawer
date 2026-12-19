import { findLink } from "../../core/library";
import type { Link } from "../../core/model";
import { isRestorableUrl, sanitizeFaviconUrl } from "../../core/url";
import { formatDateTime, t } from "../shared/i18n";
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
  editTime,
  editTitleInput,
  editTitleLabel,
  editUrlInput,
  editUrlLabel,
  h,
} from "./dom";
import { state } from "./state";
import { run } from "./sync";

let editingId: string | null = null;
let editIcon: string | null = null;
let pendingFaviconUrl: string | null = null;
let currentLink: Link | null = null;

function presetNames(): string[] {
  return PRESET_ICON_NAMES;
}

function previewIcon(): Element {
  if (editIcon && presetNames().includes(editIcon)) return icon(editIcon as IconName);
  const url = pendingFaviconUrl ?? currentLink?.favicon_url ?? "";
  const clean = sanitizeFaviconUrl(url);
  if (clean) {
    const img = document.createElement("img");
    img.className = "icon-preview-img";
    img.alt = "";
    img.src = clean;
    img.addEventListener("error", () => img.replaceWith(icon("globe")));
    return img;
  }
  return icon("globe");
}

function renderIconPicker(): void {
  editIconPreview.replaceChildren(previewIcon());
  editPresetGrid.replaceChildren(
    ...presetNames().map((name) => {
      const button = h(
        "button",
        {
          type: "button",
          class: editIcon === name ? "preset is-active" : "preset",
          title: name,
          "aria-label": name,
        },
        icon(name as IconName),
      );
      button.addEventListener("click", () => {
        editIcon = name;
        pendingFaviconUrl = null;
        renderIconPicker();
      });
      return button;
    }),
  );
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

export function openEditLink(id: string): void {
  const lib = state.lib;
  const hit = lib ? findLink(lib, id) : null;
  if (!hit) return;
  const link = hit.link;
  editingId = id;
  currentLink = link;
  editIcon = link.icon;
  pendingFaviconUrl = null;
  setLabels();
  editTitleInput.value = link.title;
  editUrlInput.value = link.url;
  editUrlInput.setCustomValidity("");
  editNotesInput.value = link.notes;
  editTime.textContent = t("editLinkTime", [formatDateTime(link.captured_at_ms)]);
  renderIconPicker();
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
  editIcon = null;
  try {
    const parsed = new URL(editUrlInput.value.trim());
    pendingFaviconUrl = `${parsed.origin}/favicon.ico?v=${Date.now()}`;
  } catch {
    pendingFaviconUrl = null;
  }
  renderIconPicker();
});

editIconClear.addEventListener("click", () => {
  editIcon = null;
  pendingFaviconUrl = null;
  renderIconPicker();
});
