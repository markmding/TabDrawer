import type { StatsVolumes } from "../../core/stats";
import { browser } from "../../platform/browser";
import type { Res } from "../../shared/messages";

export async function fetchStats(): Promise<StatsVolumes | null> {
  try {
    const res = (await browser.runtime.sendMessage({ type: "stats:get" })) as Res<StatsVolumes>;
    return res.ok ? res.data : null;
  } catch {
    return null;
  }
}

export async function clearStatsRemote(): Promise<boolean> {
  try {
    const res = (await browser.runtime.sendMessage({ type: "stats:clear" })) as Res<null>;
    return res.ok;
  } catch {
    return false;
  }
}
