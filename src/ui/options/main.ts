import "./style.css";
import { browser } from "../../platform/browser";
import type { Req, Res, Settings } from "../../shared/messages";
import { t } from "../shared/i18n";

const checkbox = document.querySelector<HTMLInputElement>("#close-after-capture")!;

async function send<T>(req: Req): Promise<Res<T>> {
  return (await browser.runtime.sendMessage(req)) as Res<T>;
}

function applyStaticText(): void {
  document.documentElement.lang = browser.i18n.getUILanguage();
  document.title = t("optionsTitle");
  document.querySelector("#heading")!.textContent = t("optionsHeading");
  document.querySelector("#close-label")!.textContent = t("optionsCloseAfterCapture");
  document.querySelector("#close-hint")!.textContent = t("optionsCloseHint");
  document.querySelector("#data-note")!.textContent = t("optionsDataNote");
  document.querySelector("#back")!.textContent = t("optionsBack");
}

async function boot(): Promise<void> {
  applyStaticText();
  const res = await send<Settings>({ type: "settings:get" });
  if (res.ok) checkbox.checked = res.data.closeAfterCapture;
}

checkbox.addEventListener("change", () => {
  void send<Settings>({
    type: "settings:set",
    settings: { closeAfterCapture: checkbox.checked },
  });
});

void boot();
