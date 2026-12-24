import { findDuplicateGroups, type DuplicateGroup } from "../../core/duplicates";
import type { Library } from "../../core/model";

// UI library objects are replaced on every refresh and never mutated in place,
// so object identity is a safe cache key for one render pass.
const cache = new WeakMap<Library, DuplicateGroup[]>();

export function cachedDuplicateGroups(lib: Library): DuplicateGroup[] {
  const hit = cache.get(lib);
  if (hit) return hit;
  const groups = findDuplicateGroups(lib);
  cache.set(lib, groups);
  return groups;
}
