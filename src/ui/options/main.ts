import "./style.css";
import type { BackupSummary, SnapshotReason } from "../../core/backup";
import { stampFile } from "../../core/datetime";
import { BACKUP_KEY, browser, SETTINGS_KEY } from "../../platform/browser";
import { DEFAULT_SETTINGS, SETTINGS_VERSION } from "../../platform/settings";
import type { Req, Res, Settings } from "../../shared/messages";
import { getLanguage, htmlLanguageTag, resolveLanguage, setLanguage } from "../../shared/i18n";
import { errorText, formatDateTime, t } from "../shared/i18n";
import { mountBrand } from "../shared/brand";
import { icon, type IconName } from "../shared/icons";
import { applyTheme } from "../shared/theme";
import { setupSettingsMasonry } from "./masonry";

const PROJECT_URL = "https://github.com/markmding/TabDrawer";

const closeAfterStash = document.querySelector<HTMLInputElement>("#close-after-stash")!;
const autoStash = document.querySelector<HTMLInputElement>("#auto-stash")!;
const theme = document.querySelector<HTMLSelectElement>("#theme")!;
const language = document.querySelector<HTMLSelectElement>("#language")!;
const showStarred = document.querySelector<HTMLInputElement>("#show-starred")!;
const showTop10 = document.querySelector<HTMLInputElement>("#show-top10")!;
const detectDuplicates = document.querySelector<HTMLInputElement>("#detect-duplicates")!;
const leftClick = document.querySelector<HTMLSelectElement>("#left-click")!;
const menuStashAll = document.querySelector<HTMLInputElement>("#menu-stash-all")!;
const menuStashCurrent = document.querySelector<HTMLInputElement>("#menu-stash-current")!;
const shortcutValue = document.querySelector<HTMLElement>("#shortcut-value")!;
const shortcutOpen = document.querySelector<HTMLButtonElement>("#shortcut-open")!;
const status = document.querySelector<HTMLElement>("#status")!;
const brand = document.querySelector<HTMLElement>("#brand")!;
const back = document.querySelector<HTMLAnchorElement>("#back")!;
const aboutSource = document.querySelector<HTMLAnchorElement>("#about-source")!;
const backupInterval = document.querySelector<HTMLSelectElement>("#backup-interval")!;
const backupNow = document.querySelector<HTMLButtonElement>("#backup-now")!;
const backupLast = document.querySelector<HTMLElement>("#backup-last")!;
const backupList = document.querySelector<HTMLElement>("#backup-list")!;
const backupToggle = document.querySelector<HTMLButtonElement>("#backup-toggle")!;
const backupToggleLabel = document.querySelector<HTMLElement>("#backup-toggle-label")!;
const backupToggleArrow = document.querySelector<HTMLElement>("#backup-toggle-arrow")!;
const confirmDialog = document.querySelector<HTMLDialogElement>("#confirm-dialog")!;
const confirmTitle = document.querySelector<HTMLElement>("#confirm-title")!;
const confirmText = document.querySelector<HTMLElement>("#confirm-text")!;
const confirmCancel = document.querySelector<HTMLButtonElement>("#confirm-cancel")!;
const confirmOk = document.querySelector<HTMLButtonElement>("#confirm-ok")!;
const settingsGrid = document.querySelector<HTMLElement>(".settings-grid")!;

let settings: Settings | null = null;
let saveQueue: Promise<void> = Promise.resolve();
let statusTimer: number | undefined;
let relayoutSettings = (): void => {};

async function send<T>(req: Req): Promise<Res<T>> {
  return (await browser.runtime.sendMessage(req)) as Res<T>;
}

function setText(id: string, text: string): void {
  const element = document.querySelector<HTMLElement>(`#${id}`);
  if (element) element.textContent = text;
}

function applyStaticText(): void {
  document.documentElement.lang = htmlLanguageTag(getLanguage());
  document.title = t("optionsTitle");
  setText("heading", t("optionsHeading"));
  setText("section-stash", t("optionsSectionStash"));
  setText("close-label", t("optionsCloseAfterStash"));
  setText("close-hint", t("optionsCloseHint"));
  setText("auto-stash-label", t("optionsAutoStash"));
  setText("auto-stash-hint", t("optionsAutoStashHint"));
  setText("section-backup", t("optionsSectionBackup"));
  setText("backup-hint", t("optionsBackupHint"));
  setText("backup-interval-label", t("optionsBackupInterval"));
  setText("backup-last-label", t("optionsBackupLast"));
  backupNow.textContent = t("optionsBackupNow");
  confirmCancel.textContent = t("commonCancel");
  setText("section-appearance", t("optionsSectionAppearance"));
  setText("theme-label", t("optionsTheme"));
  setText("language-label", t("optionsLanguage"));
  setText("show-starred-label", t("optionsShowStarred"));
  setText("show-starred-hint", t("optionsShowStarredHint"));
  setText("show-top10-label", t("optionsShowTop10"));
  setText("show-top10-hint", t("optionsShowTop10Hint"));
  setText("detect-duplicates-label", t("optionsDetectDuplicates"));
  setText("detect-duplicates-hint", t("optionsDetectDuplicatesHint"));
  setText("section-mouse", t("optionsSectionMouse"));
  setText("left-click-label", t("optionsLeftClick"));
  setText("right-menu-label", t("optionsRightMenu"));
  setText("menu-all-label", t("optionsMenuStashAll"));
  setText("menu-current-label", t("optionsMenuStashCurrent"));
  setText("section-shortcut", t("optionsSectionShortcut"));
  setText("shortcut-label", t("optionsShortcut"));
  setText("section-about", t("optionsSectionAbout"));
  setText("about-version-label", t("optionsAboutVersion"));
  setText("about-permissions-label", t("optionsAboutPermissions"));
  setText("about-license-label", t("optionsAboutLicense"));
  setText("about-source-label", t("optionsAboutSource"));
  back.textContent = t("optionsBack");
  back.setAttribute("aria-label", t("optionsBack"));

  aboutSource.href = PROJECT_URL;
  aboutSource.textContent = PROJECT_URL;

  shortcutOpen.textContent = t("optionsOpenShortcutSettings");

  theme.options[0]!.textContent = t("optionsThemeSystem");
  theme.options[1]!.textContent = t("optionsThemeLight");
  theme.options[2]!.textContent = t("optionsThemeDark");
  language.options[0]!.textContent = t("optionsLanguageAuto");
  language.options[1]!.textContent = t("optionsLanguageZh");
  language.options[2]!.textContent = t("optionsLanguageEn");
  language.options[3]!.textContent = t("optionsLanguageJa");
  language.options[4]!.textContent = t("optionsLanguageKo");
  language.options[5]!.textContent = t("optionsLanguageEs");
  language.options[6]!.textContent = t("optionsLanguageFr");
  language.options[7]!.textContent = t("optionsLanguageDe");
  language.options[8]!.textContent = t("optionsLanguagePtBr");
  language.options[9]!.textContent = t("optionsLanguageRu");
  leftClick.options[0]!.textContent = t("optionsLeftClickAll");
  leftClick.options[1]!.textContent = t("optionsLeftClickCurrent");
  backupInterval.options[0]!.textContent = t("optionsBackupOff");
  backupInterval.options[1]!.textContent = t("optionsBackupDaily");
  backupInterval.options[2]!.textContent = t("optionsBackupWeekly");
  backupInterval.options[3]!.textContent = t("optionsBackupMonthly");
  relayoutSettings();
}

function fillForm(value: Settings): void {
  closeAfterStash.checked = value.closeAfterStash;
  autoStash.checked = value.autoStash;
  theme.value = value.theme;
  language.value = value.language;
  backupInterval.value = value.backupInterval;
  leftClick.value = value.leftClickAction;
  menuStashAll.checked = value.menuStashAll;
  menuStashCurrent.checked = value.menuStashCurrent;
  showStarred.checked = value.showStarred;
  showTop10.checked = value.showTop10;
  detectDuplicates.checked = value.detectDuplicates;
}

function readForm(): Settings {
  return {
    settingsVersion: SETTINGS_VERSION,
    closeAfterStash: closeAfterStash.checked,
    autoStash: autoStash.checked,
    theme: theme.value as Settings["theme"],
    language: language.value as Settings["language"],
    backupInterval: backupInterval.value as Settings["backupInterval"],
    leftClickAction: leftClick.value as Settings["leftClickAction"],
    menuStashAll: menuStashAll.checked,
    menuStashCurrent: menuStashCurrent.checked,
    showStarred: showStarred.checked,
    showTop10: showTop10.checked,
    detectDuplicates: detectDuplicates.checked,
  };
}

function showStatus(text: string, danger = false): void {
  window.clearTimeout(statusTimer);
  status.textContent = text;
  status.classList.toggle("danger", danger);
  statusTimer = window.setTimeout(() => {
    status.textContent = "";
    status.classList.remove("danger");
  }, 2500);
}

async function save(next: Settings): Promise<void> {
  applyTheme(next.theme);
  let res: Res<Settings>;
  try {
    res = await send<Settings>({ type: "settings:set", settings: next });
  } catch {
    showStatus(t("optionsSaveFailed", [errorText("E_STORAGE_WRITE")]), true);
    return;
  }
  if (!res.ok) {
    showStatus(t("optionsSaveFailed", [errorText(res.code)]), true);
    fillForm(settings ?? DEFAULT_SETTINGS);
    return;
  }
  const previousLanguage = settings?.language;
  settings = res.data;
  const resolved = resolveLanguage(res.data.language, browser.i18n.getUILanguage());
  setLanguage(resolved);
  if (previousLanguage !== res.data.language) applyStaticText();
  fillForm(res.data);
  showStatus(t("optionsSaved"));
}

function queueSave(): void {
  const next = readForm();
  saveQueue = saveQueue.then(() => save(next)).catch(() => undefined);
}

for (const control of [
  closeAfterStash,
  autoStash,
  theme,
  language,
  showStarred,
  showTop10,
  detectDuplicates,
  backupInterval,
  leftClick,
  menuStashAll,
  menuStashCurrent,
]) {
  control.addEventListener("change", queueSave);
}

async function loadShortcut(): Promise<void> {
  try {
    const commands = await browser.commands.getAll();
    const command = commands.find((item) => item.name === "open-library");
    const manifest = browser.runtime.getManifest() as {
      commands?: Record<string, { suggested_key?: { default?: string } }>;
    };
    const suggested = manifest.commands?.["open-library"]?.suggested_key?.default;
    shortcutValue.textContent = command?.shortcut || suggested || t("optionsShortcutUnknown");
  } catch {
    shortcutValue.textContent = t("optionsShortcutUnknown");
  }
}

/**
 * Browsers refuse `tabs.create` for their own privileged links, so the inline
 * path is the reliable route and this only tries the shortcut.
 */
function shortcutSettingsUrl(): string {
  return "getBrowserInfo" in browser.runtime ? "about:addons" : "chrome://extensions/shortcuts";
}

async function openShortcutSettings(): Promise<void> {
  const url = shortcutSettingsUrl();
  try {
    await browser.tabs.create({ url });
  } catch {
    showStatus(t("optionsOpenShortcutsFailed", [url]), true);
  }
}

shortcutOpen.addEventListener("click", () => void openShortcutSettings());

const REASON_KEYS: Record<SnapshotReason, string> = {
  interval: "backupReasonInterval",
  "before-delete": "backupReasonBeforeDelete",
  "before-empty-trash": "backupReasonBeforeEmptyTrash",
  "before-import": "backupReasonBeforeImport",
  "before-restore": "backupReasonBeforeRestore",
  manual: "backupReasonManual",
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function backupSummaryText(snapshot: BackupSummary): string {
  const { categories, stashes, links } = snapshot.counts;
  const counts = t("optionsBackupCounts", [String(categories), String(stashes), String(links)]);
  return `${counts} · ${formatBytes(snapshot.bytes)}`;
}

function iconButton(name: IconName, label: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "backup-action";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.append(icon(name));
  return button;
}

function renderBackups(list: BackupSummary[]): void {
  backupToggleLabel.textContent = t("optionsBackupListTitle", [String(list.length)]);
  if (list.length === 0) {
    const empty = document.createElement("p");
    empty.className = "backup-empty";
    empty.textContent = t("optionsBackupNever");
    backupList.replaceChildren(empty);
    backupLast.textContent = t("optionsBackupNever");
    relayoutSettings();
    return;
  }

  const newest = list[0]!;
  backupLast.textContent = `${formatDateTime(newest.at_ms)} · ${t(REASON_KEYS[newest.reason])}`;

  backupList.replaceChildren(
    ...list.map((snapshot) => {
      const restore = iconButton("rotate", t("commonRestore"));
      restore.dataset.restoreBackup = snapshot.id;
      restore.addEventListener("click", () => askRestore(snapshot));

      const exportBtn = iconButton("download", t("commonExport"));
      exportBtn.dataset.exportBackup = snapshot.id;
      exportBtn.addEventListener("click", () => void exportBackup(snapshot));

      const remove = iconButton("trash", t("commonDelete"));
      remove.classList.add("danger");
      remove.dataset.deleteBackup = snapshot.id;
      remove.addEventListener("click", () => askDeleteBackup(snapshot));

      const row = document.createElement("div");
      row.className = "backup-row";
      const head = document.createElement("div");
      head.className = "backup-head";
      const name = document.createElement("span");
      name.className = "backup-name";
      const time = document.createElement("span");
      time.className = "backup-time";
      time.textContent = formatDateTime(snapshot.at_ms);
      const reason = document.createElement("span");
      reason.className = "backup-reason";
      reason.textContent = t(REASON_KEYS[snapshot.reason]);
      const actions = document.createElement("span");
      actions.className = "backup-actions";
      name.append(time, reason);
      actions.append(exportBtn, restore, remove);
      head.append(name, actions);
      const meta = document.createElement("div");
      meta.className = "backup-meta";
      meta.textContent = backupSummaryText(snapshot);
      row.append(head, meta);
      return row;
    }),
  );
  relayoutSettings();
}

async function loadBackups(): Promise<void> {
  try {
    const res = await send<BackupSummary[]>({ type: "backup:list" });
    if (!res.ok) {
      showStatus(t("optionsBackupFailed", [errorText(res.code)]), true);
      return;
    }
    renderBackups(res.data);
  } catch {
    showStatus(t("optionsBackupFailed", [errorText("E_STORAGE_READ")]), true);
  }
}

async function createBackup(): Promise<void> {
  backupNow.disabled = true;
  try {
    const res = await send<BackupSummary[]>({ type: "backup:create" });
    if (!res.ok) {
      showStatus(t("optionsBackupFailed", [errorText(res.code)]), true);
      return;
    }
    renderBackups(res.data);
    showStatus(
      res.warning ? t("libraryBackupWarning") : t("optionsBackupCreated"),
      Boolean(res.warning),
    );
  } catch {
    showStatus(t("optionsBackupFailed", [errorText("E_STORAGE_WRITE")]), true);
  } finally {
    backupNow.disabled = false;
  }
}

let pendingConfirm: { kind: "restore" | "delete"; id: string } | null = null;

function askRestore(snapshot: BackupSummary): void {
  pendingConfirm = { kind: "restore", id: snapshot.id };
  confirmTitle.textContent = t("confirmRestoreBackupTitle");
  confirmText.textContent = t("confirmRestoreBackupBody", [formatDateTime(snapshot.at_ms)]);
  // The dialog is shared; every opener must label both buttons.
  confirmOk.textContent = t("commonRestore");
  confirmCancel.textContent = t("commonCancel");
  confirmDialog.showModal();
}

function askDeleteBackup(snapshot: BackupSummary): void {
  pendingConfirm = { kind: "delete", id: snapshot.id };
  confirmTitle.textContent = t("confirmDeleteBackupTitle");
  confirmText.textContent = t("confirmDeleteBackupBody", [formatDateTime(snapshot.at_ms)]);
  confirmOk.textContent = t("commonDelete");
  confirmCancel.textContent = t("commonCancel");
  confirmDialog.showModal();
}

async function deleteBackup(id: string): Promise<void> {
  try {
    const res = await send<BackupSummary[]>({ type: "backup:delete", id });
    if (!res.ok) {
      showStatus(t("optionsBackupFailed", [errorText(res.code)]), true);
      return;
    }
    renderBackups(res.data);
    showStatus(t("optionsBackupDeleted"));
  } catch {
    showStatus(t("optionsBackupFailed", [errorText("E_STORAGE_WRITE")]), true);
  }
}

async function exportBackup(snapshot: BackupSummary): Promise<void> {
  try {
    const res = await send<{ text: string; at_ms: number }>({
      type: "backup:export",
      id: snapshot.id,
    });
    if (!res.ok) {
      showStatus(t("optionsBackupFailed", [errorText(res.code)]), true);
      return;
    }
    const blob = new Blob([res.data.text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `tabdrawer_snapshot_${stampFile(res.data.at_ms)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  } catch {
    showStatus(t("optionsBackupFailed", [errorText("E_STORAGE_READ")]), true);
  }
}

async function restoreBackup(id: string): Promise<void> {
  try {
    const res = await send<BackupSummary[]>({ type: "backup:restore", id });
    if (!res.ok) {
      showStatus(t("optionsBackupFailed", [errorText(res.code)]), true);
      return;
    }
    renderBackups(res.data);
    showStatus(
      res.warning ? t("libraryBackupWarning") : t("optionsBackupRestored"),
      Boolean(res.warning),
    );
  } catch {
    showStatus(t("optionsBackupFailed", [errorText("E_STORAGE_WRITE")]), true);
  }
}

backupNow.addEventListener("click", () => void createBackup());

confirmCancel.addEventListener("click", () => {
  pendingConfirm = null;
  confirmDialog.close();
});

confirmDialog.addEventListener("close", () => {
  pendingConfirm = null;
});

confirmOk.addEventListener("click", () => {
  const pending = pendingConfirm;
  pendingConfirm = null;
  confirmDialog.close();
  if (!pending) return;
  if (pending.kind === "restore") void restoreBackup(pending.id);
  else void deleteBackup(pending.id);
});

let backupsCollapsed = true;

function applyBackupListState(): void {
  backupList.hidden = backupsCollapsed;
  backupToggle.setAttribute("aria-expanded", String(!backupsCollapsed));
  backupToggleArrow.textContent = backupsCollapsed ? "▸" : "▾";
  relayoutSettings();
}

backupToggle.addEventListener("click", () => {
  backupsCollapsed = !backupsCollapsed;
  applyBackupListState();
});

applyBackupListState();

// Backups and settings can also change from the background or another options
// tab, so keep the form and backup list live instead of showing stale state.
browser.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes[BACKUP_KEY]) void loadBackups();
  if (changes[SETTINGS_KEY]) void reloadSettings();
});

async function reloadSettings(): Promise<void> {
  let res: Res<Settings>;
  try {
    res = await send<Settings>({ type: "settings:get" });
  } catch {
    return;
  }
  if (!res.ok) return;
  const previousLanguage = settings?.language;
  const switched = previousLanguage !== res.data.language;
  settings = res.data;
  const resolved = resolveLanguage(res.data.language, browser.i18n.getUILanguage());
  setLanguage(resolved);
  applyTheme(res.data.theme);
  if (switched) applyStaticText();
  fillForm(res.data);
}

async function boot(): Promise<void> {
  const version = browser.runtime.getManifest().version;
  mountBrand(brand);
  setText("about-version", `v${version}`);

  setLanguage(resolveLanguage(DEFAULT_SETTINGS.language, browser.i18n.getUILanguage()));
  applyTheme(DEFAULT_SETTINGS.theme);
  applyStaticText();
  fillForm(DEFAULT_SETTINGS);

  let res: Res<Settings>;
  try {
    res = await send<Settings>({ type: "settings:get" });
  } catch {
    showStatus(t("optionsSaveFailed", [errorText("E_STORAGE_READ")]), true);
    void loadShortcut();
    return;
  }
  if (!res.ok) {
    showStatus(t("optionsSaveFailed", [errorText(res.code)]), true);
    void loadShortcut();
    return;
  }

  settings = res.data;
  setLanguage(resolveLanguage(settings.language, browser.i18n.getUILanguage()));
  applyTheme(settings.theme);
  applyStaticText();
  fillForm(settings);
  void loadShortcut();
  void loadBackups();
}

relayoutSettings = setupSettingsMasonry(settingsGrid);
void boot();
