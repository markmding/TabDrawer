import "./style.css";
import { browser } from "../../platform/browser";
import { DEFAULT_SETTINGS } from "../../platform/settings";
import type { Req, Res, Settings } from "../../shared/messages";
import { getLanguage, resolveLanguage, setLanguage } from "../../shared/i18n";
import { errorText, t } from "../shared/i18n";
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
const shortcutOpen = document.querySelector<HTMLButtonElement>("#shortcut-open")!;
const status = document.querySelector<HTMLElement>("#status")!;
const brand = document.querySelector<HTMLElement>("#brand")!;
const back = document.querySelector<HTMLAnchorElement>("#back")!;
const aboutSource = document.querySelector<HTMLAnchorElement>("#about-source")!;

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
}

function fillForm(value: Settings): void {
  closeAfterCapture.checked = value.closeAfterCapture;
  captureAsBatch.checked = value.captureAsBatch;
  theme.value = value.theme;
  language.value = value.language;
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

async function openShortcutSettings(): Promise<void> {
  const isFirefox = "getBrowserInfo" in browser.runtime;
  const url = isFirefox ? "about:addons" : "chrome://extensions/shortcuts";
  try {
    await browser.tabs.create({ url });
  } catch {
    showStatus(t("optionsOpenShortcutsFailed", [url]), true);
  }
}

shortcutOpen.addEventListener("click", () => void openShortcutSettings());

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
}

void boot();
