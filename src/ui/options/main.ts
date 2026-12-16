import "./style.css";
import type { BackupSummary, SnapshotReason } from "../../core/backup";
import { BACKUP_KEY, browser } from "../../platform/browser";
import { DEFAULT_SETTINGS } from "../../platform/settings";
import type { Req, Res, Settings } from "../../shared/messages";
import { getLanguage, resolveLanguage, setLanguage } from "../../shared/i18n";
import { errorText, formatDateTime, t } from "../shared/i18n";
import { mountBrand } from "../shared/brand";
import { applyTheme } from "../shared/theme";

const PROJECT_URL = "https://github.com/markmding/TabDrawer";

const closeAfterCapture = document.querySelector<HTMLInputElement>("#close-after-capture")!;
const captureAsBatch = document.querySelector<HTMLInputElement>("#capture-as-batch")!;
const theme = document.querySelector<HTMLSelectElement>("#theme")!;
const language = document.querySelector<HTMLSelectElement>("#language")!;
const leftClick = document.querySelector<HTMLSelectElement>("#left-click")!;
const menuCaptureAll = document.querySelector<HTMLInputElement>("#menu-capture-all")!;
const menuCaptureCurrent = document.querySelector<HTMLInputElement>("#menu-capture-current")!;
const shortcutValue = document.querySelector<HTMLElement>("#shortcut-value")!;
const shortcutPath = document.querySelector<HTMLElement>("#shortcut-path")!;
const shortcutOpen = document.querySelector<HTMLButtonElement>("#shortcut-open")!;
const status = document.querySelector<HTMLElement>("#status")!;
const brand = document.querySelector<HTMLElement>("#brand")!;
const back = document.querySelector<HTMLAnchorElement>("#back")!;
const aboutSource = document.querySelector<HTMLAnchorElement>("#about-source")!;
const backupInterval = document.querySelector<HTMLSelectElement>("#backup-interval")!;
const backupNow = document.querySelector<HTMLButtonElement>("#backup-now")!;
const backupLast = document.querySelector<HTMLElement>("#backup-last")!;
const backupList = document.querySelector<HTMLElement>("#backup-list")!;
const confirmDialog = document.querySelector<HTMLDialogElement>("#confirm-dialog")!;
const confirmTitle = document.querySelector<HTMLElement>("#confirm-title")!;
const confirmText = document.querySelector<HTMLElement>("#confirm-text")!;
const confirmCancel = document.querySelector<HTMLButtonElement>("#confirm-cancel")!;
const confirmOk = document.querySelector<HTMLButtonElement>("#confirm-ok")!;

let settings: Settings | null = null;
let saveQueue: Promise<void> = Promise.resolve();
let statusTimer: number | undefined;

async function send<T>(req: Req): Promise<Res<T>> {
  return (await browser.runtime.sendMessage(req)) as Res<T>;
}

function setText(id: string, text: string): void {
  const element = document.querySelector<HTMLElement>(`#${id}`);
  if (element) element.textContent = text;
}

function applyStaticText(): void {
  document.documentElement.lang = getLanguage() === "zh_CN" ? "zh-CN" : "en";
  document.title = t("optionsTitle");
  setText("heading", t("optionsHeading"));
  setText("section-capture", t("optionsSectionCapture"));
  setText("close-label", t("optionsCloseAfterCapture"));
  setText("close-hint", t("optionsCloseHint"));
  setText("capture-batch-label", t("optionsCaptureAsBatch"));
  setText("capture-batch-hint", t("optionsCaptureAsBatchHint"));
  setText("section-backup", t("optionsSectionBackup"));
  setText("backup-hint", t("optionsBackupHint"));
  setText("backup-interval-label", t("optionsBackupInterval"));
  setText("backup-last-label", t("optionsBackupLast"));
  backupNow.textContent = t("optionsBackupNow");
  confirmCancel.textContent = t("commonCancel");
  setText("section-appearance", t("optionsSectionAppearance"));
  setText("theme-label", t("optionsTheme"));
  setText("language-label", t("optionsLanguage"));
  setText("language-hint", t("optionsLanguageHint"));
  setText("section-mouse", t("optionsSectionMouse"));
  setText("left-click-label", t("optionsLeftClick"));
  setText("right-menu-label", t("optionsRightMenu"));
  setText("right-menu-hint", t("optionsRightMenuHint"));
  setText("menu-all-label", t("optionsMenuCaptureAll"));
  setText("menu-current-label", t("optionsMenuCaptureCurrent"));
  setText("section-shortcut", t("optionsSectionShortcut"));
  setText("shortcut-label", t("optionsShortcut"));
  setText("shortcut-hint", t("optionsShortcutHint"));
  setText("shortcut-path-hint", t("optionsShortcutPathHint"));
  shortcutPath.textContent = shortcutSettingsUrl();
  setText("section-about", t("optionsSectionAbout"));
  setText("about-version-label", t("optionsAboutVersion"));
  setText("about-permissions-label", t("optionsAboutPermissions"));
  setText("about-license-label", t("optionsAboutLicense"));
  setText("about-privacy", t("optionsAboutPrivacy"));
  setText("about-source-label", t("optionsAboutSource"));
  setText("data-note", t("optionsDataNote"));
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
  leftClick.options[0]!.textContent = t("optionsLeftClickAll");
  leftClick.options[1]!.textContent = t("optionsLeftClickCurrent");
  backupInterval.options[0]!.textContent = t("optionsBackupOff");
  backupInterval.options[1]!.textContent = t("optionsBackupDaily");
  backupInterval.options[2]!.textContent = t("optionsBackupWeekly");
  backupInterval.options[3]!.textContent = t("optionsBackupMonthly");
}

function fillForm(value: Settings): void {
  closeAfterCapture.checked = value.closeAfterCapture;
  captureAsBatch.checked = value.captureAsBatch;
  theme.value = value.theme;
  language.value = value.language;
  backupInterval.value = value.backupInterval;
  leftClick.value = value.leftClickAction;
  menuCaptureAll.checked = value.menuCaptureAll;
  menuCaptureCurrent.checked = value.menuCaptureCurrent;
}

function readForm(): Settings {
  return {
    closeAfterCapture: closeAfterCapture.checked,
    captureAsBatch: captureAsBatch.checked,
    theme: theme.value as Settings["theme"],
    language: language.value as Settings["language"],
    backupInterval: backupInterval.value as Settings["backupInterval"],
    leftClickAction: leftClick.value as Settings["leftClickAction"],
    menuCaptureAll: menuCaptureAll.checked,
    menuCaptureCurrent: menuCaptureCurrent.checked,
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
  closeAfterCapture,
  captureAsBatch,
  theme,
  language,
  backupInterval,
  leftClick,
  menuCaptureAll,
  menuCaptureCurrent,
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
 * Browsers refuse `tabs.create` for their own privileged pages, so the inline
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
  const { categories, groups, pages } = snapshot.counts;
  const counts = t("optionsBackupCounts", [String(categories), String(groups), String(pages)]);
  return `${counts} · ${formatBytes(snapshot.bytes)}`;
}

function renderBackups(list: BackupSummary[]): void {
  if (list.length === 0) {
    const empty = document.createElement("p");
    empty.className = "backup-empty";
    empty.textContent = t("optionsBackupNever");
    backupList.replaceChildren(empty);
    backupLast.textContent = t("optionsBackupNever");
    return;
  }

  const newest = list[0]!;
  backupLast.textContent = `${formatDateTime(newest.at_ms)} · ${t(REASON_KEYS[newest.reason])}`;

  backupList.replaceChildren(
    ...list.map((snapshot) => {
      const restore = document.createElement("button");
      restore.type = "button";
      restore.dataset.restoreBackup = snapshot.id;
      restore.textContent = t("commonRestore");
      restore.addEventListener("click", () => askRestore(snapshot));

      const row = document.createElement("div");
      row.className = "backup-row";
      const time = document.createElement("span");
      time.textContent = formatDateTime(snapshot.at_ms);
      const reason = document.createElement("span");
      reason.className = "muted";
      reason.textContent = t(REASON_KEYS[snapshot.reason]);
      const meta = document.createElement("span");
      meta.className = "backup-meta";
      meta.textContent = backupSummaryText(snapshot);
      row.append(time, reason, meta, restore);
      return row;
    }),
  );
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
    showStatus(t("optionsBackupCreated"));
  } catch {
    showStatus(t("optionsBackupFailed", [errorText("E_STORAGE_WRITE")]), true);
  } finally {
    backupNow.disabled = false;
  }
}

let pendingRestore: string | null = null;

function askRestore(snapshot: BackupSummary): void {
  pendingRestore = snapshot.id;
  confirmTitle.textContent = t("confirmRestoreBackupTitle");
  confirmText.textContent = t("confirmRestoreBackupBody", [formatDateTime(snapshot.at_ms)]);
  confirmDialog.showModal();
}

async function restoreBackup(id: string): Promise<void> {
  try {
    const res = await send<BackupSummary[]>({ type: "backup:restore", id });
    if (!res.ok) {
      showStatus(t("optionsBackupFailed", [errorText(res.code)]), true);
      return;
    }
    renderBackups(res.data);
    showStatus(t("optionsBackupRestored"));
  } catch {
    showStatus(t("optionsBackupFailed", [errorText("E_STORAGE_WRITE")]), true);
  }
}

backupNow.addEventListener("click", () => void createBackup());

confirmCancel.addEventListener("click", () => {
  pendingRestore = null;
  confirmDialog.close();
});

confirmDialog.addEventListener("close", () => {
  pendingRestore = null;
});

confirmOk.addEventListener("click", () => {
  const id = pendingRestore;
  pendingRestore = null;
  confirmDialog.close();
  if (id) void restoreBackup(id);
});

// Backups also change from the background (deletes, interval snapshots), so
// keep the list live instead of showing a stale one.
browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[BACKUP_KEY]) void loadBackups();
});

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

void boot();
