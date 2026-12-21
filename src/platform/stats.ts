import {
  addOpenTimes,
  parseStatsIndex,
  parseStatsVolume,
  STATS_VERSION,
  statsYear,
  type StatsIndex,
  type StatsVolumes,
} from "../core/stats";
import { nowMs } from "../core/model";
import { browser } from "./browser";

export const STATS_INDEX_KEY = "tabdrawer.stats.v1";
const VOLUME_PREFIX = `${STATS_INDEX_KEY}.`;

export function statsVolumeKey(year: number): string {
  return `${VOLUME_PREFIX}${year}`;
}

let statsQueue: Promise<unknown> = Promise.resolve();

function runStatsQueue<T>(task: () => Promise<T>): Promise<T> {
  const next = statsQueue.then(task, task);
  statsQueue = next.catch(() => undefined);
  return next;
}

async function readIndex(): Promise<StatsIndex> {
  try {
    const stored = await browser.storage.local.get(STATS_INDEX_KEY);
    return parseStatsIndex(stored[STATS_INDEX_KEY]);
  } catch {
    return { version: STATS_VERSION, years: [] };
  }
}

export async function readStatsVolumes(): Promise<StatsVolumes> {
  const index = await readIndex();
  if (index.years.length === 0) return {};
  const keys = index.years.map(statsVolumeKey);
  const stored = await browser.storage.local.get(keys);
  const volumes: StatsVolumes = {};
  for (const year of index.years) {
    volumes[String(year)] = parseStatsVolume(stored[statsVolumeKey(year)], year);
  }
  return volumes;
}

export async function recordOpens(linkIds: string[], at = nowMs()): Promise<void> {
  const ids = [...new Set(linkIds)];
  if (ids.length === 0) return;
  await runStatsQueue(async () => {
    const year = statsYear(at);
    const volumeKey = statsVolumeKey(year);
    const stored = await browser.storage.local.get([STATS_INDEX_KEY, volumeKey]);
    const index = parseStatsIndex(stored[STATS_INDEX_KEY]);
    const volume = parseStatsVolume(stored[volumeKey], year);
    const next = addOpenTimes(volume, ids, at);
    const years = index.years.includes(year)
      ? index.years
      : [...index.years, year].sort((a, b) => a - b);
    await browser.storage.local.set({
      [STATS_INDEX_KEY]: { version: STATS_VERSION, years },
      [volumeKey]: next,
    });
  });
}

/** Stats are best-effort; a failed write must never block opening a link. */
export async function recordOpensSafely(linkIds: string[], at = nowMs()): Promise<void> {
  try {
    await recordOpens(linkIds, at);
  } catch {
    // The link has already been opened; losing one stats record is preferable to failing it.
  }
}

export async function clearStats(): Promise<void> {
  await runStatsQueue(async () => {
    const index = await readIndex();
    await browser.storage.local.remove([STATS_INDEX_KEY, ...index.years.map(statsVolumeKey)]);
  });
}
