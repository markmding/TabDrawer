import type { BackupInterval, BackupSummary } from "../core/backup";
import type { Library, TrashEntry } from "../core/model";
import type { OneTabGroup } from "../core/onetab";

export type LanguageSetting = "auto" | "zh_CN" | "en";
export type ThemeSetting = "system" | "light" | "dark";
export type CaptureScope = "all" | "current";

export interface Settings {
  closeAfterCapture: boolean;
  captureAsBatch: boolean;
  language: LanguageSetting;
  theme: ThemeSetting;
  backupInterval: BackupInterval;
  leftClickAction: CaptureScope;
  menuCaptureAll: boolean;
  menuCaptureCurrent: boolean;
}

export type Req =
  | { type: "library:get" }
  | { type: "capture" }
  | { type: "trash:list" }
  | { type: "trash:restore"; id: string }
  | { type: "trash:empty" }
  | { type: "page:delete"; id: string }
  | {
      type: "page:move";
      id: string;
      target: { kind: "group" | "category"; id: string };
      index?: number;
    }
  | { type: "pages:delete"; ids: string[] }
  | {
      type: "pages:move";
      ids: string[];
      target: { kind: "group" | "category"; id: string };
    }
  | { type: "group:delete"; id: string }
  | { type: "group:restore"; id: string }
  | { type: "group:move"; id: string; targetCategoryId: string; index?: number }
  | { type: "group:rename"; id: string; name: string }
  | { type: "category:create"; name: string; parentId: string | null }
  | { type: "category:rename"; id: string; name: string }
  | { type: "category:delete"; id: string }
  | {
      type: "category:move";
      id: string;
      target: { kind: "root" } | { kind: "category"; id: string };
      index?: number;
    }
  | { type: "import:json"; text: string }
  | { type: "import:onetab"; groups: OneTabGroup[]; skipped?: number }
  | { type: "backup:list" }
  | { type: "backup:create" }
  | { type: "backup:restore"; id: string }
  | { type: "settings:get" }
  | { type: "settings:set"; settings: Settings };

export type Res<T> = { ok: true; data: T } | { ok: false; code: string; message?: string };

export interface CaptureResult {
  captured: number;
  skipped: number;
}

export type LibraryPayload = Library;
export type TrashPayload = TrashEntry[];
export type BackupPayload = BackupSummary[];
