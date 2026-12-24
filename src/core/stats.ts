export const STATS_VERSION = 1;

/** Upper bound on timestamps retained per link per year (newest are kept). */
export const MAX_OPEN_TIMESTAMPS_PER_LINK = 5000;

export type StatsPeriod = "week" | "month" | "year";

export interface StatsIndex {
  version: number;
  years: number[];
}

export interface StatsVolume {
  version: number;
  year: number;
  links: Record<string, number[]>;
}

/** Year-keyed stats volumes; callers treat missing years as empty. */
export type StatsVolumes = Record<string, StatsVolume>;

/** All-time opening totals for one link, read from every yearly volume. */
export interface OpenRanking {
  id: string;
  count: number;
  lastOpenedAt: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function parseStatsIndex(raw: unknown): StatsIndex {
  if (!isRecord(raw) || !Array.isArray(raw.years)) {
    return { version: STATS_VERSION, years: [] };
  }
  const years = [
    ...new Set(
      raw.years.filter(
        (year): year is number =>
          typeof year === "number" && Number.isInteger(year) && year >= 1970 && year <= 9999,
      ),
    ),
  ].sort((a, b) => a - b);
  return { version: STATS_VERSION, years };
}

export function parseStatsVolume(raw: unknown, year: number): StatsVolume {
  const links: Record<string, number[]> = {};
  if (isRecord(raw) && isRecord(raw.links)) {
    for (const [linkId, value] of Object.entries(raw.links)) {
      if (!Array.isArray(value)) continue;
      const timestamps = value
        .filter((at): at is number => typeof at === "number" && Number.isFinite(at))
        .sort((a, b) => a - b)
        .slice(-MAX_OPEN_TIMESTAMPS_PER_LINK);
      if (timestamps.length > 0) links[linkId] = timestamps;
    }
  }
  return { version: STATS_VERSION, year, links };
}

/** Returns a new volume with one timestamp appended to every requested link. */
export function addOpenTimes(volume: StatsVolume, linkIds: string[], at: number): StatsVolume {
  const links: Record<string, number[]> = { ...volume.links };
  for (const linkId of new Set(linkIds)) {
    links[linkId] = [...(links[linkId] ?? []), at]
      .sort((a, b) => a - b)
      .slice(-MAX_OPEN_TIMESTAMPS_PER_LINK);
  }
  return { version: STATS_VERSION, year: volume.year, links };
}

export function statsYear(at: number): number {
  return new Date(at).getFullYear();
}

export function startOfWeek(now: number): number {
  const date = new Date(now);
  const daysSinceMonday = (date.getDay() + 6) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysSinceMonday).getTime();
}

export function startOfMonth(now: number): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), date.getMonth(), 1).getTime();
}

export function startOfYear(now: number): number {
  const date = new Date(now);
  return new Date(date.getFullYear(), 0, 1).getTime();
}

export function periodStart(period: StatsPeriod, now: number): number {
  if (period === "week") return startOfWeek(now);
  if (period === "month") return startOfMonth(now);
  return startOfYear(now);
}

export function countOpens(
  timestamps: number[],
  from: number,
  to = Number.POSITIVE_INFINITY,
): number {
  let count = 0;
  for (const at of timestamps) {
    if (at >= from && at <= to) count += 1;
  }
  return count;
}

/** All recorded open timestamps across every yearly volume, newest first. */
export function timestampsFor(volumes: StatsVolumes, linkId: string): number[] {
  const timestamps: number[] = [];
  for (const volume of Object.values(volumes)) {
    const list = volume.links[linkId];
    if (list) timestamps.push(...list);
  }
  return timestamps.sort((a, b) => b - a);
}

/**
 * Combine every yearly volume into one ranking: most opens first, then the
 * most recently opened link. Links with no recorded opens are omitted.
 */
export function rankOpenCounts(volumes: StatsVolumes): OpenRanking[] {
  const rows = new Map<string, OpenRanking>();
  for (const volume of Object.values(volumes)) {
    for (const [id, timestamps] of Object.entries(volume.links)) {
      if (timestamps.length === 0) continue;
      const row = rows.get(id) ?? { id, count: 0, lastOpenedAt: 0 };
      row.count += timestamps.length;
      for (const at of timestamps) row.lastOpenedAt = Math.max(row.lastOpenedAt, at);
      rows.set(id, row);
    }
  }
  return [...rows.values()]
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count || b.lastOpenedAt - a.lastOpenedAt);
}
