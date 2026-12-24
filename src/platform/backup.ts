import {
  backupIntervalMs,
  createSnapshot,
  isIntervalDue,
  parseBackupState,
  pruneSnapshots,
  restoreSnapshot,
  summarizeSnapshots,
  type BackupSnapshot,
  type BackupState,
  type BackupSummary,
  type SnapshotReason,
} from "../core/backup";
import { serializeLibrary } from "../core/export";
import { DataError, SCHEMA_VERSION, nowMs, type Library } from "../core/model";
import { BACKUP_KEY, browser } from "./browser";
import { readSettings } from "./settings";

export const BACKUP_ALARM_NAME = "tabdrawer.backup-interval";
const BACKUP_RETRY_MS = 60 * 60 * 1000;

let snapshotFailureCount = 0;

/** Total failed snapshot attempts in this background context. */
export function snapshotFailures(): number {
  return snapshotFailureCount;
}

export async function readBackupState(): Promise<BackupState> {
  const stored = await browser.storage.local.get(BACKUP_KEY);
  return parseBackupState(stored[BACKUP_KEY]);
}

async function writeBackupState(state: BackupState): Promise<void> {
  await browser.storage.local.set({ [BACKUP_KEY]: state });
}

export async function listSnapshots(): Promise<BackupSummary[]> {
  return summarizeSnapshots(await readBackupState());
}

export async function captureSnapshot(
  lib: Library,
  reason: SnapshotReason,
  at = nowMs(),
): Promise<BackupSnapshot> {
  const snapshot = createSnapshot(lib, reason, at);
  await persistSnapshot(snapshot);
  return snapshot;
}

/** Builds a snapshot in memory without touching backup storage yet. */
export function prepareSnapshot(
  lib: Library,
  reason: SnapshotReason,
  at = nowMs(),
): BackupSnapshot {
  return createSnapshot(lib, reason, at);
}

async function persistSnapshot(snapshot: BackupSnapshot): Promise<void> {
  const state = await readBackupState();
  const snapshots = pruneSnapshots([snapshot, ...state.snapshots]);
  const lastIntervalAt =
    snapshot.reason === "interval"
      ? Math.max(state.lastIntervalAt ?? 0, snapshot.at_ms)
      : state.lastIntervalAt;
  await writeBackupState({
    snapshots,
    ...(lastIntervalAt && lastIntervalAt > 0 ? { lastIntervalAt } : {}),
  });
}

/** Persists a prepared snapshot after the protected write succeeded. */
export async function persistSnapshotSafely(snapshot: BackupSnapshot): Promise<void> {
  try {
    await persistSnapshot(snapshot);
  } catch {
    snapshotFailureCount += 1;
  }
}

/** Backups are a safety net, never a precondition for the operation itself. */
export async function captureSnapshotSafely(lib: Library, reason: SnapshotReason): Promise<void> {
  try {
    await captureSnapshot(lib, reason);
  } catch {
    // A failed snapshot must not block the write it was meant to protect.
    snapshotFailureCount += 1;
  }
}

/**
 * Lightweight due check without reading or serializing the library. Returns
 * false on storage errors so callers can degrade to the next trigger.
 */
export async function intervalBackupDue(): Promise<boolean> {
  const settings = await readSettings();
  if (settings.backupInterval === "off") return false;
  const state = await readBackupState();
  return isIntervalDue(settings.backupInterval, state.lastIntervalAt ?? 0);
}

/**
 * Keeps one one-shot alarm at the next interval due time so the background
 * wakes up even when the browser is idle or the library is never modified.
 * Event-driven checks (startup/settings/writes) still run as a fallback.
 */
export async function syncBackupAlarm(): Promise<void> {
  try {
    const settings = await readSettings();
    const span = backupIntervalMs(settings.backupInterval);
    if (span === null) {
      await browser.alarms.clear(BACKUP_ALARM_NAME);
      return;
    }
    const state = await readBackupState();
    const now = nowMs();
    const lastAt = state.lastIntervalAt ?? 0;
    const when = lastAt > 0 && lastAt + span > now ? lastAt + span : now + BACKUP_RETRY_MS;
    await browser.alarms.clear(BACKUP_ALARM_NAME);
    await browser.alarms.create(BACKUP_ALARM_NAME, { when });
  } catch {
    // Scheduling is best effort; startup/settings/read checks still catch up.
  }
}

/** Lazy interval backup: writes/reads/settings/startup/alarm all check here. */
export async function maybeIntervalSnapshot(lib: Library): Promise<void> {
  try {
    if (!(await intervalBackupDue())) return;
    await captureSnapshot(lib, "interval");
  } catch {
    // Best effort, same as captureSnapshotSafely.
    snapshotFailureCount += 1;
  }
}

export async function readSnapshot(id: string): Promise<BackupSnapshot> {
  const state = await readBackupState();
  const snapshot = state.snapshots.find((item) => item.id === id);
  if (!snapshot) throw new DataError("E_TARGET_GONE");
  return snapshot;
}

/**
 * Apply a saved snapshot after recording the pre-restore state. Resolve the
 * target first so the rolling history cannot prune it before it is applied.
 */
export async function restoreBackupSnapshot(lib: Library, id: string): Promise<void> {
  const snapshot = await readSnapshot(id);
  await captureSnapshotSafely(lib, "before-restore");
  await maybeIntervalSnapshot(lib);
  restoreSnapshot(lib, snapshot);
}

export async function deleteSnapshot(id: string): Promise<void> {
  const state = await readBackupState();
  const snapshots = state.snapshots.filter((item) => item.id !== id);
  await writeBackupState({ ...state, snapshots });
}

/** Serializes a snapshot with the standard export format (no trash/quarantine). */
export async function exportSnapshotText(id: string): Promise<{ text: string; at_ms: number }> {
  const state = await readBackupState();
  const snapshot = state.snapshots.find((item) => item.id === id);
  if (!snapshot) throw new DataError("E_TARGET_GONE");
  const text = serializeLibrary(
    {
      app: "TabDrawer",
      schemaVersion: SCHEMA_VERSION,
      categories: snapshot.categories,
      stashes: snapshot.stashes,
      trash: [],
    },
    snapshot.at_ms,
  );
  return { text, at_ms: snapshot.at_ms };
}
