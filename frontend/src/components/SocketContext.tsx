import { createContext, useCallback, useContext, useMemo, useRef } from 'react'
import type { ReactNode } from 'react'
import { useReportsSocket } from '../hooks/useReportsSocket'
import type { SocketStatus } from '../hooks/useReportsSocket'
import type { WsEnvelope } from '../types'

interface Ctx {
  status: SocketStatus
  /** Subscribe to /ws/reports events (and reconnects). Returns unsubscribe. */
  subscribe: (onEvent: (e: WsEnvelope) => void, onReconnect?: () => void) => () => void
}
const SocketCtx = createContext<Ctx>({ status: 'connecting', subscribe: () => () => {} })
export const useReportsFeed = () => useContext(SocketCtx)

/** One shared /ws/reports connection for the whole app shell. */
export function SocketProvider({ children }: { children: ReactNode }) {
  const evs = useRef(new Set<(e: WsEnvelope) => void>())
  const rcs = useRef(new Set<() => void>())
  const status = useReportsSocket(
    useCallback((e: WsEnvelope) => evs.current.forEach((f) => f(e)), []),
    useCallback(() => rcs.current.forEach((f) => f()), []),
  )
  const subscribe = useCallback((onEvent: (e: WsEnvelope) => void, onReconnect?: () => void) => {
    evs.current.add(onEvent)
    if (onReconnect) rcs.current.add(onReconnect)
    return () => { evs.current.delete(onEvent); if (onReconnect) rcs.current.delete(onReconnect) }
  }, [])
  const value = useMemo(() => ({ status, subscribe }), [status, subscribe])
  return <SocketCtx.Provider value={value}>{children}</SocketCtx.Provider>
}
