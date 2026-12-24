import type { BackupInterval, BackupSummary } from "../core/backup";
import type { Library, TrashEntry } from "../core/model";
import type { OneTabStash } from "../core/onetab";

export const LANGUAGE_SETTINGS = [
  "auto",
  "zh_CN",
  "en",
  "ja",
  "ko",
  "es",
  "fr",
  "de",
  "pt_BR",
  "ru",
] as const;
export type LanguageSetting = (typeof LANGUAGE_SETTINGS)[number];
export type ThemeSetting = "system" | "light" | "dark";
export type StashScope = "all" | "current";

export interface Settings {
  /** Bumped when a default changes and existing installs must pick it up. */
  settingsVersion?: number;
  closeAfterStash: boolean;
  /** 收纳时自动创建集合（旧字段名 captureAsBatch 由 normalizeSettings 兼容）。 */
  autoStash: boolean;
  language: LanguageSetting;
  theme: ThemeSetting;
  backupInterval: BackupInterval;
  leftClickAction: StashScope;
  menuStashAll: boolean;
  menuStashCurrent: boolean;
  /** Show the Starred virtual category block on the all-categories page. */
  showStarred: boolean;
  /** Show the virtual TOP10 links block on the all-categories page. */
  showTop10: boolean;
  /** Show the computed duplicate-URLs virtual category. */
  detectDuplicates: boolean;
}

export type Req =
  | { type: "library:get" }
  | { type: "state:version" }
  | { type: "link:open"; id: string }
  | { type: "stats:get" }
  | { type: "stats:clear" }
  | { type: "stash" }
  | { type: "trash:list" }
  | { type: "trash:restore"; id: string }
  | { type: "trash:empty" }
  | { type: "link:delete"; id: string }
  | {
      type: "link:move";
      id: string;
      target: { kind: "category"; id: string };
      index?: number;
    }
  | { type: "link:stash"; id: string; stashId: string | null }
  | { type: "link:moveInStash"; id: string; categoryId: string; stashId: string; index?: number }
  | { type: "link:star"; id: string; starred: boolean }
  | {
      type: "link:update";
      id: string;
      patch: {
        title?: string;
        url?: string;
        notes?: string;
        icon?: string | null;
        favicon_url?: string;
      };
    }
  | { type: "links:delete"; ids: string[] }
  | {
      type: "links:stash";
      ids: string[];
      stashId: string | null;
      categoryId?: string;
    }
  | { type: "links:refresh-icons"; ids: string[] }
  | { type: "duplicates:cleanup" }
  | {
      type: "links:move";
      ids: string[];
      target: { kind: "category"; id: string };
    }
  | { type: "stash:delete"; id: string }
  | { type: "stash:open"; id: string }
  | { type: "stash:move"; id: string; targetCategoryId: string }
  | { type: "stash:rename"; id: string; name: string }
  | { type: "stash:unstash"; id: string }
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
  | { type: "import:onetab"; stashes: OneTabStash[]; skipped?: number }
  | { type: "import:onetab-text"; text: string }
  | { type: "import:bookmarks"; categories: unknown[]; skipped?: number }
  | { type: "backup:list" }
  | { type: "backup:create" }
  | { type: "backup:restore"; id: string }
  | { type: "backup:export"; id: string }
  | { type: "backup:delete"; id: string }
  | { type: "quarantine:clear" }
  | { type: "settings:get" }
  | { type: "settings:set"; settings: Settings };

export type Res<T> =
  | { ok: true; data: T; warning?: string; revision?: number }
  | { ok: false; code: string; message?: string };

export interface StashResult {
  stashed: number;
  skipped: number;
}

export type LibraryPayload = Library;
export type TrashPayload = TrashEntry[];
export type BackupPayload = BackupSummary[];
