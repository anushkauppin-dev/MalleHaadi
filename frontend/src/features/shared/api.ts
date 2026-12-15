export const API_ORIGIN: string = (import.meta.env.VITE_API_URL as string | undefined) || 'http://localhost:8000'
export const API = API_ORIGIN + '/api/v1'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

function detailOf(body: unknown): string | null {
  if (body && typeof body === 'object' && 'detail' in body) {
    const d = (body as { detail: unknown }).detail
    if (typeof d === 'string') return d
    if (Array.isArray(d)) return d.map((x) => (x && typeof x === 'object' && 'msg' in x ? String((x as { msg: unknown }).msg) : String(x))).join('; ')
  }
  return null
}

async function handle<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let msg = `Request failed (HTTP ${res.status})`
    try { const d = detailOf(await res.json()); if (d) msg = d } catch { /* non-json */ }
    throw new ApiError(res.status, msg)
  }
  return (await res.json()) as T
}

export async function getJson<T>(path: string, params?: Record<string, string | number | boolean | null | undefined>, signal?: AbortSignal): Promise<T> {
  const q = new URLSearchParams()
  if (params) for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') q.set(k, String(v))
  const qs = q.toString()
  let res: Response
  try { res = await fetch(`${API}${path}${qs ? '?' + qs : ''}`, { signal }) }
  catch (e) { if ((e as Error).name === 'AbortError') throw e; throw new ApiError(0, 'Cannot reach the MalleHaadi server. Check that the backend is running.') }
  return handle<T>(res)
}

export async function postJson<T>(path: string, body?: FormData): Promise<T> {
  let res: Response
  try { res = await fetch(`${API}${path}`, { method: 'POST', body }) }
  catch { throw new ApiError(0, 'Cannot reach the MalleHaadi server. Check your connection and try again.') }
  return handle<T>(res)
}

export function imageUrl(u: string | null | undefined): string | null {
  if (!u) return null
  return /^https?:/.test(u) ? u : API_ORIGIN + u
}

/** multipart POST with real upload progress (0..1). Resolves only on a real HTTP response. */
export function postFormProgress<T>(path: string, body: FormData, onProgress: (frac: number, done: boolean) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const x = new XMLHttpRequest()
    x.open('POST', `${API}${path}`)
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total, false) }
    x.upload.onload = () => onProgress(1, true)
    x.onerror = () => reject(new ApiError(0, 'Cannot reach the MalleHaadi server. Check your connection and try again.'))
    x.ontimeout = () => reject(new ApiError(0, 'The upload timed out. Check your connection and try again.'))
    x.onabort = () => reject(new ApiError(0, 'The upload was cancelled.'))
    x.onload = () => {
      let json: unknown = null
      try { json = JSON.parse(x.responseText) } catch { /* non-json */ }
      if (x.status >= 200 && x.status < 300) resolve(json as T)
      else reject(new ApiError(x.status, detailOf(json) ?? `Request failed (HTTP ${x.status})`))
    }
    x.timeout = 60000
    x.send(body)
  })
}
