import { useCallback, useEffect, useRef, useState } from 'react'
import { isAbort } from '../services/api'

export interface AsyncState<T> { data: T | null; error: string | null; loading: boolean; /** key the data belongs to */ dataKey: string | null; reload: () => void }
/** Runs `fn` when `key` changes, aborting the previous call. null key = idle. Old data stays visible while reloading. */
export function useAsync<T>(key: string | null, fn: (signal: AbortSignal) => Promise<T>): AsyncState<T> {
  const [s, set] = useState<{ data: T | null; error: string | null; loading: boolean; dataKey: string | null }>({ data: null, error: null, loading: key !== null, dataKey: null })
  const [n, setN] = useState(0)
  const ref = useRef(fn); ref.current = fn
  useEffect(() => {
    if (key === null) { set({ data: null, error: null, loading: false, dataKey: null }); return }
    const ctl = new AbortController()
    set((x) => ({ ...x, loading: true }))
    ref.current(ctl.signal).then((data) => set({ data, error: null, loading: false, dataKey: key }))
      .catch((e: unknown) => { if (!isAbort(e) && !ctl.signal.aborted) set((x) => ({ ...x, error: e instanceof Error ? e.message : 'Something went wrong', loading: false })) })
    return () => ctl.abort()
  }, [key, n])
  return { ...s, reload: useCallback(() => setN((x) => x + 1), []) }
}
