import type { Saved, Store } from './store.ts'

export interface Loaded<T> {
  data: T | null
  savedAt: number | null
  /** Set when the last refresh failed. Saved data may still be present. */
  error: string | null
  loading: boolean
}

export const EMPTY: Loaded<never> = { data: null, savedAt: null, error: null, loading: true }

export const message = (error: unknown): string => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'You are offline.'
  if (error instanceof DOMException && error.name === 'TimeoutError') return 'The request timed out.'
  if (error instanceof TypeError) return 'Could not connect.'
  return error instanceof Error ? error.message : String(error)
}

/** Like loadSaved, but leaves a saved copy alone until it reaches `maxAge`. */
export async function loadAged<T>(
  store: Store, key: string, maxAge: number, fetcher: () => Promise<T>, emit: (state: Loaded<T>) => void,
): Promise<void> {
  const saved = await store.get<T>(key).catch(() => null)
  if (saved && Date.now() - saved.savedAt < maxAge) emit({ data: saved.value, savedAt: saved.savedAt, error: null, loading: false })
  else await loadSaved(store, key, fetcher, emit)
}

/** Shows the saved copy at once, then replaces it with a fresh one. A failed refresh keeps the saved copy. */
export async function loadSaved<T>(
  store: Store, key: string, fetcher: (saved: Saved<T> | null) => Promise<T>, emit: (state: Loaded<T>) => void,
): Promise<void> {
  const saved = await store.get<T>(key).catch(() => null)
  emit({ data: saved?.value ?? null, savedAt: saved?.savedAt ?? null, error: null, loading: true })
  try {
    const value = await fetcher(saved)
    const savedAt = Date.now()
    // A full or blocked phone store shouldn't hide data that just arrived.
    await store.set(key, value, savedAt).catch(() => undefined)
    emit({ data: value, savedAt, error: null, loading: false })
  } catch (error) {
    emit({ data: saved?.value ?? null, savedAt: saved?.savedAt ?? null, error: message(error), loading: false })
  }
}
