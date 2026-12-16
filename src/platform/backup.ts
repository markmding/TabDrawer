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
import { DataError, nowMs, type Library } from "../core/model";
import { BACKUP_KEY, browser } from "./browser";
import { readSettings } from "./settings";

/**
 * Last snapshot time, cached for the life of the background context.
 * Hydrated on first use so a service-worker restart costs one backup read.
 */
let cachedLastAt: number | null = null;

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
  await writeBackupState({ snapshots });
  cachedLastAt = at;
  return snapshot;
}

/** Backups are a safety net, never a precondition for the operation itself. */
export async function captureSnapshotSafely(lib: Library, reason: SnapshotReason): Promise<void> {
  try {
    await captureSnapshot(lib, reason);
  } catch {
    // A failed snapshot must not block the write it was meant to protect.
  }
}

async function lastSnapshotAt(): Promise<number> {
  if (cachedLastAt !== null) return cachedLastAt;
  const state = await readBackupState();
  cachedLastAt = state.snapshots[0]?.at_ms ?? 0;
  return cachedLastAt;
}

/**
 * Lazy interval backup: checked on writes, so no `alarms` permission and no
 * timer that a suspended service worker would drop.
 */
export async function maybeIntervalSnapshot(lib: Library): Promise<void> {
  try {
    const settings = await readSettings();
    if (settings.backupInterval === "off") return;
    if (!isIntervalDue(settings.backupInterval, await lastSnapshotAt())) return;
    await captureSnapshot(lib, "interval");
  } catch {
    // Best effort, same as captureSnapshotSafely.
  }
}

export async function restoreFromSnapshot(lib: Library, id: string): Promise<void> {
  const state = await readBackupState();
  const snapshot = state.snapshots.find((item) => item.id === id);
  if (!snapshot) throw new DataError("E_TARGET_GONE");
  restoreSnapshot(lib, snapshot);
}
