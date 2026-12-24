import type { SnapshotReason } from "../core/backup";
import {
  DataError,
  STORED_PARSE_LIMITS,
  createLibrary,
  parseLibrary,
  type Library,
} from "../core/model";
import { purgeTrash } from "../core/library";
import { exportUsage, exceedsLibraryCapacity } from "../core/export";
import { maybeIntervalSnapshot, persistSnapshotSafely, prepareSnapshot } from "./backup";
import { browser, STORAGE_KEY } from "./browser";
import { nextRevision, REVISIONS_KEY } from "./revisions";

let queue: Promise<unknown> = Promise.resolve();

/** Runs a task after every previously queued read-modify-write completes. */
export function runInQueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function readLibrary(): Promise<Library> {
  const stored = await browser.storage.local.get(STORAGE_KEY);
  const raw = stored[STORAGE_KEY];
  if (raw === undefined) return createLibrary();

  try {
    return parseLibrary(raw, STORED_PARSE_LIMITS);
  } catch (error) {
    if (error instanceof DataError) throw error;
    throw new DataError("E_STORAGE_READ");
  }
}

export async function writeLibrary(lib: Library): Promise<void> {
  try {
    const revision = await nextRevision("library");
    await browser.storage.local.set({ [STORAGE_KEY]: lib, [REVISIONS_KEY]: revision });
  } catch {
    // Map to a stable code so pages show a localized "save failed" message
    // instead of the generic E_UNKNOWN fallback.
    throw new DataError("E_STORAGE_WRITE");
  }
}

export interface MutateOptions {
  /** Safety snapshot recorded before this mutation, if one is required. */
  snapshot?: SnapshotReason;
}

export function mutateLibrary<T>(
  fn: (lib: Library) => T | Promise<T>,
  options: MutateOptions = {},
): Promise<T> {
  return runInQueue(async () => {
    const lib = await readLibrary();
    purgeTrash(lib);
    // Prepare the safety snapshot before the mutation, but only persist it
    // after the write succeeds: failed operations must not consume slots.
    const safetySnapshot = options.snapshot ? prepareSnapshot(lib, options.snapshot) : null;
    // The interval schedule is independent of safety snapshots: a due
    // interval backup is still taken on writes that already record one.
    await maybeIntervalSnapshot(lib);
    const before = exportUsage(lib);
    const result = await fn(lib);
    // Imports and other growth must stay within what a fresh install can read
    // back; existing oversized libraries remain readable and shrinkable.
    if (exceedsLibraryCapacity(exportUsage(lib), before)) {
      throw new DataError("E_LIBRARY_FULL");
    }
    await writeLibrary(lib);
    if (safetySnapshot) await persistSnapshotSafely(safetySnapshot);
    return result;
  });
}
