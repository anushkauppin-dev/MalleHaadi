const IST = 'Asia/Kolkata'
const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-IN', { timeZone: IST, hour12: false, ...o })
const HM = f({ hour: '2-digit', minute: '2-digit' }), DHM = f({ weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }), DMY = f({ day: 'numeric', month: 'short', year: 'numeric' }), WD = f({ weekday: 'short' })
/** Every time in the map UI is Bengaluru time, whatever the device is set to. */
const at = (iso: string) => new Date(/Z$|[+-]\d\d:?\d\d$/.test(iso) ? iso : iso + 'Z')
export const hm = (iso: string) => HM.format(at(iso))
export const dayTime = (iso: string) => DHM.format(at(iso))
export const dateOnly = (iso: string) => DMY.format(at(iso))
export const weekday = (iso: string) => WD.format(at(iso))
export const hourSpan = (iso: string) => `${dayTime(iso)} to ${HM.format(new Date(at(iso).getTime() + 3600_000))}`
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'time unknown'
  const m = Math.max(0, Math.round((now - at(iso).getTime()) / 60000))
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`
}
export const words = (s: string | null | undefined) => (s ?? '').replace(/_/g, ' ')
export const sentence = (s: string | null | undefined) => { const w = words(s).toLowerCase(); return w.charAt(0).toUpperCase() + w.slice(1) }
