/**
 * In-memory copy of the last loaded screen data. Module variable only: never
 * localStorage or sessionStorage. Cleared on logout, 401/403 and every write.
 */
type Entry<T> = { value: T; at: number };
const entries = new Map<string, Entry<unknown>>();
let generation = 0;
let lastUserId: string | null = null;
export const readCacheKey = (
  userId: string,
  screen: string,
  id: string | undefined,
  query: unknown,
) => JSON.stringify([userId, screen, id ?? "", query]);
export const knownUserId = () => lastUserId;
export const cacheGeneration = () => generation;
export function readCacheGet<T>(key: string) {
  return entries.get(key) as Entry<T> | undefined;
}
/** Stores only if no clear happened since the read began, so a stale read never survives a write. */
export function readCacheSet<T>(
  key: string,
  userId: string,
  value: T,
  startedAt: number,
) {
  if (startedAt !== generation) return;
  lastUserId = userId;
  entries.set(key, { value, at: Date.now() });
}
export function clearReadCache() {
  generation += 1;
  lastUserId = null;
  entries.clear();
}
