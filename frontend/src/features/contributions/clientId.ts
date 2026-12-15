const KEY = 'rainroute.clientId'
/** Session identity, no account. Same key and shape the reporting flow uses (>=16 random chars). */
export function getClientId(): string {
  try {
    const v = localStorage.getItem(KEY)
    if (v && v.length >= 16) return v
    const id = (crypto.randomUUID?.() ?? Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('')).replace(/-/g, '')
    localStorage.setItem(KEY, id)
    return id
  } catch { return 'anon' + Math.random().toString(16).slice(2).padEnd(16, '0') }
}
