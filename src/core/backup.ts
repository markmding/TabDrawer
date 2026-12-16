import {
  MAX_IMPORT_DEPTH,
  MAX_IMPORT_NODES,
  SCHEMA_VERSION,
  SYSTEM_CATEGORY_ID,
  createCategory,
  newId,
  nowMs,
  parseCategoryTree,
  type Category,
  type Library,
  type QuarantineEntry,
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
  groups: number;
  pages: number;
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
  quarantine?: QuarantineEntry[];
}

export interface BackupState {
  snapshots: BackupSnapshot[];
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
export function payloadBytes(categories: Category[], quarantine?: QuarantineEntry[]): number {
  return encoder.encode(JSON.stringify({ categories, quarantine })).length;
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

export function countNodes(categories: Category[]): SnapshotCounts {
  let categoryCount = 0;
  let groups = 0;
  let pages = 0;

  const walk = (list: Category[]): void => {
    for (const category of list) {
      categoryCount += 1;
      groups += category.groups.length;
      pages += category.pages.length;
      for (const group of category.groups) pages += group.pages.length;
      walk(category.categories);
    }
  };

  walk(categories);
  return { categories: categoryCount, groups, pages };
}

export function createSnapshot(lib: Library, reason: SnapshotReason, at = nowMs()): BackupSnapshot {
  // Deep copy: later edits to the live library must not mutate the snapshot.
  const categories = structuredClone(lib.categories);
  const quarantine =
    lib.quarantine && lib.quarantine.length > 0 ? structuredClone(lib.quarantine) : undefined;

  return {
    id: newId(),
    at_ms: at,
    reason,
    schema_version: SCHEMA_VERSION,
    bytes: payloadBytes(categories, quarantine),
    counts: countNodes(categories),
    categories,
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
  for (const item of raw.snapshots) {
    // A corrupt snapshot is disposable: drop it instead of failing the list.
    if (!isRecord(item) || !Array.isArray(item.categories)) continue;
    const categories = item.categories as Category[];
    const quarantine = Array.isArray(item.quarantine)
      ? (item.quarantine as QuarantineEntry[])
      : undefined;
    const reason = str(item.reason);

    snapshots.push({
      id: str(item.id) || newId(),
      at_ms: num(item.at_ms),
      reason: isReason(reason) ? reason : "manual",
      schema_version: num(item.schema_version, SCHEMA_VERSION),
      bytes: num(item.bytes, payloadBytes(categories, quarantine)),
      counts: countNodes(categories),
      categories,
      ...(quarantine ? { quarantine } : {}),
    });
  }

  return { snapshots: pruneSnapshots(snapshots) };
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
  const report = parseCategoryTree(snapshot.categories, {
    maxDepth: MAX_IMPORT_DEPTH,
    maxNodes: MAX_IMPORT_NODES,
  });
  lib.categories = report.categories;
  if (report.quarantine.length > 0) {
    lib.quarantine = [...(lib.quarantine ?? []), ...report.quarantine];
  }
  if (!lib.categories.some((category) => category.is_system)) {
    lib.categories.unshift(createCategory("", { id: SYSTEM_CATEGORY_ID, is_system: true }));
  }
}
