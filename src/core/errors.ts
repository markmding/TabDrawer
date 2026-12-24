/**
 * Every error code the background may return to a page.
 *
 * Kept in one place so the locale catalogs can be checked against it: each code
 * needs an `error<CODE>` message in every language (see tests/unit/i18n.test.ts).
 */
export const ERROR_CODES = [
  "E_STORAGE_READ",
  "E_STORAGE_WRITE",
  "E_SCHEMA_NEWER",
  "E_BAD_FILE",
  "E_FILE_TOO_LARGE",
  "E_IMPORT_EMPTY",
  "E_IMPORT_TOO_DEEP",
  "E_IMPORT_FLAT",
  "E_LIBRARY_FULL",
  "E_NO_TABS",
  "E_MOVE_INVALID",
  "E_CYCLE",
  "E_TARGET_GONE",
  "E_UNKNOWN",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];
