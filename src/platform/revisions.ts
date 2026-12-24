import { browser } from "./browser";

/** Persisted counters used by pages to detect missed storage updates cheaply. */
export const REVISIONS_KEY = "tabdrawer.revisions.v1";

export interface Revisions {
  library: number;
  settings: number;
}

const EMPTY_REVISIONS: Revisions = { library: 0, settings: 0 };
let cached: Revisions | null = null;
let loading: Promise<Revisions> | null = null;

function nonNegativeInteger(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

function normalize(raw: unknown): Revisions {
  if (typeof raw !== "object" || raw === null) return { ...EMPTY_REVISIONS };
  const record = raw as Record<string, unknown>;
  return {
    library: nonNegativeInteger(record.library),
    settings: nonNegativeInteger(record.settings),
  };
}

async function load(): Promise<Revisions> {
  try {
    const stored = await browser.storage.local.get(REVISIONS_KEY);
    return normalize(stored[REVISIONS_KEY]);
  } catch {
    return { ...EMPTY_REVISIONS };
  }
}

export async function getRevisions(): Promise<Revisions> {
  if (cached) return cached;
  if (!loading) {
    loading = load().then((value) => {
      if (!cached) cached = value;
      return cached;
    });
  }
  return loading;
}

/**
 * Reserves the next revision for a background write. The caller persists it in
 * the same storage.set call as the data so readers can never see a mismatch.
 */
export async function nextRevision(kind: keyof Revisions): Promise<Revisions> {
  const current = await getRevisions();
  const next = { ...current, [kind]: current[kind] + 1 };
  cached = next;
  return next;
}

/** Counts a change made outside the background writer (e.g. a manual storage edit). */
export async function bumpRevisions(delta: Partial<Revisions>): Promise<Revisions> {
  const current = await getRevisions();
  const next = {
    library: current.library + (delta.library ?? 0),
    settings: current.settings + (delta.settings ?? 0),
  };
  cached = next;
  await browser.storage.local.set({ [REVISIONS_KEY]: next });
  return next;
}
