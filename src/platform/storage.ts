import { DataError, createLibrary, parseLibrary, type Library } from "../core/model";
import { purgeTrash } from "../core/library";
import { browser, STORAGE_KEY } from "./browser";

let queue: Promise<unknown> = Promise.resolve();

export async function readLibrary(): Promise<Library> {
  const stored = await browser.storage.local.get(STORAGE_KEY);
  const raw = stored[STORAGE_KEY];
  if (raw === undefined) return createLibrary();

  try {
    return parseLibrary(raw);
  } catch (error) {
    if (error instanceof DataError) throw error;
    throw new DataError("E_STORAGE_READ");
  }
}

export async function writeLibrary(lib: Library): Promise<void> {
  await browser.storage.local.set({ [STORAGE_KEY]: lib });
}

export function mutateLibrary<T>(fn: (lib: Library) => T | Promise<T>): Promise<T> {
  const task = queue.then(async () => {
    const lib = await readLibrary();
    purgeTrash(lib);
    const result = await fn(lib);
    await writeLibrary(lib);
    return result;
  });
  queue = task.then(
    () => undefined,
    () => undefined,
  );
  return task;
}
