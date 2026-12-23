const NARROW_QUERY = "(max-width: 900px)";
const CARD_GAP = 16;

/**
 * Lay the settings cards out as two independent columns without giving up the
 * original DOM order (and therefore keyboard/screen-reader order).
 *
 * CSS Grid cannot balance differently-sized cards natively, so each card's
 * height becomes a span on a 1px row grid. Re-measure when text, fonts or the
 * backup list change the card heights; at <=900px the normal one-column grid
 * takes over again.
 */
export function setupSettingsMasonry(grid: HTMLElement): () => void {
  const cards = [...grid.querySelectorAll<HTMLElement>(":scope > .settings-card")];
  let frame = 0;

  function layout(): void {
    frame = 0;
    if (window.matchMedia(NARROW_QUERY).matches) {
      delete grid.dataset.masonryReady;
      for (const card of cards) card.style.removeProperty("grid-row-end");
      return;
    }

    grid.dataset.masonryReady = "true";
    for (const card of cards) card.style.gridRowEnd = "auto";
    const spans = cards.map((card) => Math.ceil(card.getBoundingClientRect().height) + CARD_GAP);
    cards.forEach((card, index) => {
      card.style.gridRowEnd = `span ${spans[index]}`;
    });
  }

  function schedule(): void {
    if (frame !== 0) return;
    frame = window.requestAnimationFrame(layout);
  }

  window.addEventListener("resize", schedule);
  if (typeof ResizeObserver !== "undefined") {
    const observer = new ResizeObserver(schedule);
    for (const card of cards) observer.observe(card);
  }
  void document.fonts?.ready.then(schedule);
  schedule();
  return schedule;
}
