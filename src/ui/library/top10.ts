import type { StatsVolumes } from "../../core/stats";
import { browser } from "../../platform/browser";
import type { Res } from "../../shared/messages";
import { state } from "./state";

let inflight: Promise<void> | null = null;

/** Forget the cached ranking, e.g. after the option was toggled off and on. */
export function resetTop10Stats(): void {
  state.top10Stats = null;
  state.top10StatsLoaded = false;
  state.top10StatsLoading = false;
  state.top10StatsError = false;
}

async function requestStats(): Promise<void> {
  let res: Res<StatsVolumes>;
  try {
    res = (await browser.runtime.sendMessage({ type: "stats:get" })) as Res<StatsVolumes>;
  } catch {
    res = { ok: false, code: "E_UNKNOWN" };
  }
  if (!state.settings.showTop10) {
    // The option was turned off while the request was in flight.
    resetTop10Stats();
    return;
  }
  state.top10StatsLoaded = true;
  state.top10StatsError = !res.ok;
  state.top10Stats = res.ok ? res.data : null;
}

/**
 * Read local statistics for the TOP10 block. Repeated renders share the active
 * request, and a loaded cache is kept until `force` asks for fresh numbers.
 * Resolves to true when state changed and the caller should render again.
 */
export async function loadTop10Stats(force = false): Promise<boolean> {
  if (!state.settings.showTop10) return false;
  if (inflight) {
    await inflight;
    if (!force) return false;
    if (!state.settings.showTop10) return false;
    return loadTop10Stats(true);
  }
  if (state.top10StatsLoaded && !force) return false;
  state.top10StatsLoading = true;
  state.top10StatsError = false;
  const pending = requestStats().finally(() => {
    state.top10StatsLoading = false;
    inflight = null;
  });
  inflight = pending;
  await pending;
  return true;
}
