import { browser } from "../../platform/browser";

export function mountBrand(container: HTMLElement, version?: string): void {
  const mark = document.createElement("img");
  mark.className = "brand-mark";
  mark.src = browser.runtime.getURL("icons/icon-128.png");
  mark.alt = "";
  mark.width = 24;
  mark.height = 24;

  const word = document.createElement("span");
  word.className = "brand-word";
  word.textContent = "TabDrawer";

  const children: Node[] = [mark, word];
  if (version) {
    const chip = document.createElement("span");
    chip.className = "version-chip";
    chip.textContent = `v${version}`;
    children.push(chip);
  }

  container.replaceChildren(...children);
  container.setAttribute("aria-label", version ? `TabDrawer v${version}` : "TabDrawer");
}
