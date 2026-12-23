import {
  SCHEMA_VERSION,
  STORED_PARSE_LIMITS,
  SYSTEM_CATEGORY_ID,
  createCategory,
  newId,
  nowMs,
  parseCategoryTree,
  parseLibrary,
  parseStashes,
  type Category,
  type Library,
  type QuarantineEntry,
  type Stash,
} from "./model";

export const MAX_BACKUPS = 5;
export const MAX_BACKUP_BYTES = 8 * 1024 * 1024;

export type BackupInterval = "off" | "daily" | "weekly" | "monthly";

export type SnapshotReason =
  | "interval"
  | "before-delete"
  | "before-empty-trash"
  | "before-import"
  | "before-restore"
  | "manual";

export interface SnapshotCounts {
  categories: number;
  stashes: number;
  links: number;
}

export interface BackupSnapshot {
  id: string;
  at_ms: number;
  reason: SnapshotReason;
  /** Library shape version at capture time, so a future migration can tell. */
  schema_version: number;
  /** Serialized payload size; drives the rolling byte cap. */
  bytes: number;
  counts: SnapshotCounts;
  /** Content only: trash is excluded by design. */
  categories: Category[];
  /** Stash records referenced by `categories[].links[].stash_id`. */
  stashes: Stash[];
  quarantine?: QuarantineEntry[];
}

export interface BackupState {
  snapshots: BackupSnapshot[];
  /**
   * Timestamp of the newest successful interval snapshot. It lives outside the
   * rolling pool so pruning or deleting snapshots cannot move the schedule.
   * Older states without this field are seeded from their surviving interval
   * snapshots by parseBackupState().
   */
  lastIntervalAt?: number;
}

export interface BackupSummary {
  id: string;
  at_ms: number;
  reason: SnapshotReason;
  counts: SnapshotCounts;
  bytes: number;
}

const INTERVALS: Record<Exclude<BackupInterval, "off">, number> = {
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
  monthly: 30 * 24 * 60 * 60 * 1000,
};

export function backupIntervalMs(interval: BackupInterval): number | null {
  return interval === "off" ? null : INTERVALS[interval];
}

const encoder = new TextEncoder();

/** Serialized payload size, used for the rolling byte cap. */
export function payloadBytes(
  categories: Category[],
  stashes: Stash[] = [],
  quarantine?: QuarantineEntry[],
): number {
  return encoder.encode(JSON.stringify({ categories, stashes, quarantine })).length;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

const REASONS: SnapshotReason[] = [
  "interval",
  "before-delete",
  "before-empty-trash",
  "before-import",
  "before-restore",
  "manual",
];

function isReason(value: string): value is SnapshotReason {
  return (REASONS as string[]).includes(value);
}

export function countNodes(categories: Category[], stashes: Stash[] = []): SnapshotCounts {
  let categoryCount = 0;
  let links = 0;

  const walk = (list: Category[]): void => {
    for (const category of list) {
      categoryCount += 1;
      links += category.links.length;
      walk(category.categories);
    }
  };

  walk(categories);
  return { categories: categoryCount, stashes: stashes.length, links };
}

export function createSnapshot(lib: Library, reason: SnapshotReason, at = nowMs()): BackupSnapshot {
  // Deep copy: later edits to the live library must not mutate the snapshot.
  const categories = structuredClone(lib.categories);
  const stashes = structuredClone(lib.stashes);
  const quarantine =
    lib.quarantine && lib.quarantine.length > 0 ? structuredClone(lib.quarantine) : undefined;

  return {
    id: newId(),
    at_ms: at,
    reason,
    schema_version: SCHEMA_VERSION,
    bytes: payloadBytes(categories, stashes, quarantine),
    counts: countNodes(categories, stashes),
    categories,
    stashes,
    ...(quarantine ? { quarantine } : {}),
  };
}

/**
 * Newest first, at most MAX_BACKUPS entries and MAX_BACKUP_BYTES in total.
 * Image: always keep the newest snapshot even when it alone exceeds the cap,
 * because "no backup at all" is worse than "one oversized backup".
 */
export function pruneSnapshots(snapshots: BackupSnapshot[]): BackupSnapshot[] {
  const ordered = [...snapshots].sort((a, b) => b.at_ms - a.at_ms);
  const kept: BackupSnapshot[] = [];
  let total = 0;

  for (const snapshot of ordered) {
    if (kept.length >= MAX_BACKUPS) break;
    if (kept.length > 0 && total + snapshot.bytes > MAX_BACKUP_BYTES) break;
    kept.push(snapshot);
    total += snapshot.bytes;
  }
  if (kept.length === 0 && ordered.length > 0) kept.push(ordered[0]!);
  return kept;
}

/**
 * Interval check is differential, not calendar-based: a clock that jumps
 * backwards only delays the next snapshot instead of firing a burst.
 */
export function isIntervalDue(interval: BackupInterval, lastAt: number, at = nowMs()): boolean {
  const span = backupIntervalMs(interval);
  if (span === null) return false;
  if (lastAt <= 0) return true;
  return at - lastAt >= span;
}

export function parseBackupState(raw: unknown): BackupState {
  if (!isRecord(raw) || !Array.isArray(raw.snapshots)) return { snapshots: [] };

  const snapshots: BackupSnapshot[] = [];
  let lastIntervalAt = Math.max(0, num(raw.lastIntervalAt));
  for (const item of raw.snapshots) {
    // A corrupt snapshot is disposable: drop it instead of failing the list.
    if (!isRecord(item) || !Array.isArray(item.categories)) continue;

    try {
      const schemaVersion = num(item.schema_version, SCHEMA_VERSION);
      const quarantine = Array.isArray(item.quarantine)
        ? (item.quarantine as QuarantineEntry[])
        : undefined;
      const reason = str(item.reason);

      let categories: Category[];
      let stashes: Stash[];
      let extraQuarantine: QuarantineEntry[] = [];

      if (schemaVersion >= 4) {
        const report = parseCategoryTree(item.categories, STORED_PARSE_LIMITS);
        categories = report.categories;
        extraQuarantine = report.quarantine;
        stashes = parseStashes(item.stashes, STORED_PARSE_LIMITS);
      } else {
        // A snapshot captured before v4 nested groups inside categories.
        const legacy = parseLibrary(
          {
            app: "TabDrawer",
            schemaVersion,
            categories: item.categories,
          },
          STORED_PARSE_LIMITS,
        );
        categories = legacy.categories;
        stashes = legacy.stashes;
        extraQuarantine = legacy.quarantine ?? [];
      }

      const merged = [...(quarantine ?? []), ...extraQuarantine];

      const snapshot: BackupSnapshot = {
        id: str(item.id) || newId(),
        at_ms: num(item.at_ms),
        reason: isReason(reason) ? reason : "manual",
        schema_version: SCHEMA_VERSION,
        bytes: num(item.bytes, payloadBytes(categories, stashes, quarantine)),
        counts: countNodes(categories, stashes),
        categories,
        stashes,
        ...(merged.length > 0 ? { quarantine: merged } : {}),
      };
      snapshots.push(snapshot);
      if (snapshot.reason === "interval" && snapshot.at_ms > lastIntervalAt) {
        lastIntervalAt = snapshot.at_ms;
      }
    } catch {
      // A malformed or unreadable snapshot must not hide the surviving ones.
      continue;
    }
  }

  return {
    snapshots: pruneSnapshots(snapshots),
    ...(lastIntervalAt > 0 ? { lastIntervalAt } : {}),
  };
}

export function summarizeSnapshots(state: BackupState): BackupSummary[] {
  return state.snapshots.map(({ id, at_ms, reason, counts, bytes }) => ({
    id,
    at_ms,
    reason,
    counts,
    bytes,
  }));
}

/**
 * Replace the category tree with the snapshot's, keeping the live trash and
 * quarantine. Re-parsing protects against a corrupted backup payload leaking
 * unexpected shapes into the library.
 */
export function restoreSnapshot(lib: Library, snapshot: BackupSnapshot): void {
  const report = parseCategoryTree(snapshot.categories, STORED_PARSE_LIMITS);
  lib.categories = report.categories;
  lib.stashes = parseStashes(snapshot.stashes, STORED_PARSE_LIMITS);
  if (report.quarantine.length > 0) {
    lib.quarantine = [...(lib.quarantine ?? []), ...report.quarantine];
  }
  if (!lib.categories.some((category) => category.is_system)) {
    lib.categories.unshift(createCategory("", { id: SYSTEM_CATEGORY_ID, is_system: true }));
  }
}
