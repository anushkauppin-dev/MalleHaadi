import { useRef, useSyncExternalStore } from 'react'

export interface Store<T> { get: () => T; set: (p: Partial<T> | ((s: T) => Partial<T>)) => void; subscribe: (f: (s: T, prev: T) => void) => () => void }

/** Minimal external store: the map engine (outside React) and the panels (inside React) share it. */
export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial
  const subs = new Set<(s: T, prev: T) => void>()
  return {
    get: () => state,
    set: (p) => {
      const patch = typeof p === 'function' ? p(state) : p
      const prev = state
      if ((Object.keys(patch) as (keyof T)[]).every((k) => Object.is(patch[k], prev[k]))) return
      state = { ...prev, ...patch }
      subs.forEach((f) => f(state, prev))
    },
    subscribe: (f) => { subs.add(f); return () => { subs.delete(f) } },
  }
}

const shallow = (a: unknown, b: unknown) => {
  if (Object.is(a, b)) return true
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  return a.every((v, i) => Object.is(v, b[i]))
}
/** Select a slice. Return a tuple to read several values without re-rendering on unrelated changes. */
export function useStore<T extends object, R>(store: Store<T>, sel: (s: T) => R): R {
  const last = useRef<{ v: R } | null>(null)
  const snap = () => { const v = sel(store.get()); if (last.current && shallow(last.current.v, v)) return last.current.v; last.current = { v }; return v }
  return useSyncExternalStore(store.subscribe, snap)
}
