import {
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
  const state = await readBackupState();
  const snapshot = createSnapshot(lib, reason, at);
  const snapshots = pruneSnapshots([snapshot, ...state.snapshots]);
  const lastIntervalAt =
    reason === "interval"
      ? Math.max(state.lastIntervalAt ?? 0, snapshot.at_ms)
      : state.lastIntervalAt;
  await writeBackupState({
    snapshots,
    ...(lastIntervalAt && lastIntervalAt > 0 ? { lastIntervalAt } : {}),
  });
  return snapshot;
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
 * Lazy interval backup: checked on writes, so no `alarms` permission and no
 * timer that a suspended service worker would drop.
 */
export async function maybeIntervalSnapshot(lib: Library): Promise<void> {
  try {
    const settings = await readSettings();
    if (settings.backupInterval === "off") return;
    const state = await readBackupState();
    if (!isIntervalDue(settings.backupInterval, state.lastIntervalAt ?? 0)) return;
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
