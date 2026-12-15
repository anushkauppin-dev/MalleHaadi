const KEY = 'rainroute.clientId'
let memo: string | null = null

function randomId(): string {
  try {
    const a = new Uint8Array(16)
    crypto.getRandomValues(a)
    return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('') + Date.now().toString(36)
  } catch {
    return Array.from({ length: 6 }, () => Math.random().toString(36).slice(2, 8)).join('')
  }
}

/** Anonymous per-browser id (no auth). Stored locally; sent with reports so "My contributions" can filter. */
export function getClientId(): string {
  if (memo) return memo
  try {
    const v = localStorage.getItem(KEY)
    if (v && v.length >= 16) { memo = v; return v }
    const id = randomId()
    localStorage.setItem(KEY, id)
    memo = id
    return id
  } catch {
    memo = memo ?? randomId()
    return memo
  }
}
