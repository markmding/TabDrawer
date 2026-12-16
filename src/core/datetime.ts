function pad(value: number): string {
  return String(value).padStart(2, "0");
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** `YYYY-MM-DD HH:mm` in local time; used for stash batch names. */
export function stampDateTime(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/** `M-D HH:mm` in local time; used for import names and suffixes. */
export function stampShort(at: number): string {
  const date = new Date(at);
  return `${date.getMonth() + 1}-${date.getDate()} ${pad(date.getHours())}:${pad(
    date.getMinutes(),
  )}`;
}

/**
 * `YYYYMMDD-HHmm` in local time; used for export file names.
 * Deliberately local, not UTC: the name should match the time the user sees.
 */
export function stampFile(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours(),
  )}${pad(date.getMinutes())}`;
}

/** `YYYY-MM-DD HH:mm` in local time; compact display for older entries. */
export function formatDateMinute(at: number): string {
  return stampDateTime(at);
}

/** `YYYY-MM-DD HH:mm:ss` in local time; full precision for tooltips. */
export function formatDateTime(at: number): string {
  const date = new Date(at);
  return `${formatDateMinute(at)}:${pad(date.getSeconds())}`;
}

export type RelativeBucket =
  | { kind: "just-now" }
  | { kind: "minutes"; value: number }
  | { kind: "hours"; value: number }
  | { kind: "yesterday" }
  | { kind: "days"; value: number }
  | { kind: "absolute" };

function startOfLocalDay(at: number): number {
  const date = new Date(at);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Whole calendar days from `at` to `now`; negative when `at` is in the future. */
export function calendarDaysBetween(at: number, now: number): number {
  return Math.round((startOfLocalDay(now) - startOfLocalDay(at)) / DAY_MS);
}

/**
 * Buckets a timestamp for display: sub-hour stays relative, same calendar day is
 * "hours ago", the last week is relative days, anything older is absolute.
 * Calendar-based on purpose: 23:50 yesterday is "yesterday", not "1 day ago".
 */
export function relativeBucket(at: number, now = Date.now()): RelativeBucket {
  const diff = now - at;
  if (diff < MINUTE_MS) return { kind: "just-now" };
  if (diff < HOUR_MS) return { kind: "minutes", value: Math.floor(diff / MINUTE_MS) };

  const days = calendarDaysBetween(at, now);
  if (days <= 0) return { kind: "hours", value: Math.max(1, Math.floor(diff / HOUR_MS)) };
  if (days === 1) return { kind: "yesterday" };
  if (days < 7) return { kind: "days", value: days };
  return { kind: "absolute" };
}
