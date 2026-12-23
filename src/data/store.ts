import { openDB, type IDBPDatabase } from 'idb'

/** One saved copy of anything downloaded, with the time it was fetched. */
export interface Saved<T> { value: T; savedAt: number }

export interface Store {
  get<T>(key: string): Promise<Saved<T> | null>
  set<T>(key: string, value: T, savedAt?: number): Promise<void>
  remove(prefix: string): Promise<void>
}

/** Other apps share this site's address, so the name must stay specific to this one. */
export const DB_NAME = 'fantasy-gm-v1'

export function createStore(name = DB_NAME): Store {
  let db: Promise<IDBPDatabase> | null = null
  const open = () => (db ??= openDB(name, 1, { upgrade: (d) => void d.createObjectStore('saved') }))
  return {
    async get<T>(key: string) {
      return ((await (await open()).get('saved', key)) as Saved<T> | undefined) ?? null
    },
    async set(key, value, savedAt = Date.now()) {
      await (await open()).put('saved', { value, savedAt }, key)
    },
    async remove(prefix) {
      const d = await open()
      const keys = (await d.getAllKeys('saved')).filter((k) => String(k).startsWith(prefix))
      await Promise.all(keys.map((k) => d.delete('saved', k)))
    },
  }
}
