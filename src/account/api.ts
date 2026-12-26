// The signed-in account, remembered on this device.
const KEY = 'colorpals.account'
const BASE = `${import.meta.env.VITE_SERVER_URL ?? ''}/api`

export interface Account {
  id: string
  token: string
  google?: boolean // no password: confirms with Google
  name?: string // first name, from Google
  picture?: string // Google photo
}

export function savedAccount(): Account | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null')
  } catch {
    return null
  }
}

function remember(account: Account | null) {
  try {
    if (account) localStorage.setItem(KEY, JSON.stringify(account))
    else localStorage.removeItem(KEY)
  } catch {
    // private mode: signed in until the page closes
  }
  dispatchEvent(new Event('account'))
}

/** For useSyncExternalStore: tells avatars when someone signs in or out. */
export function watchAccount(changed: () => void) {
  addEventListener('account', changed)
  return () => removeEventListener('account', changed)
}

class Refused extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

export async function call<T>(path: string, method: string, body?: object, token?: string): Promise<T> {
  let response
  try {
    response = await fetch(BASE + path, {
      method,
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }) },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    })
  } catch {
    throw new Refused('Cannot reach the server.', 0)
  }
  const reply = await response.json().catch(() => null)
  if (!response.ok || !reply) throw new Refused(reply?.error ?? 'Cannot reach the server.', response.status)
  return reply
}

const enter = async (path: string, body: object) => {
  const account = await call<Account>(path, 'POST', body)
  remember(account)
  return account
}
export const signUp = (email: string, password: string) => enter('/signup', { email, password })
export const signIn = (email: string, password: string) => enter('/login', { email, password })
export const signInWithGoogle = (credential: string) => enter('/google', { credential })

/** Empty when the server has no Google client ID. */
export const googleClientId = () =>
  call<{ googleClientId: string }>('/config', 'GET').then((c) => c.googleClientId, () => '')

export async function signOut(account: Account) {
  remember(null)
  await call('/logout', 'POST', undefined, account.token).catch(() => {})
}

export async function deleteAccount(account: Account, proof: { password: string } | { credential: string }) {
  await call('/account', 'DELETE', proof, account.token)
  remember(null)
}

/** False once the server has ended this session. Being offline does not sign you out. */
export async function stillSignedIn(account: Account) {
  try {
    await call('/me', 'GET', undefined, account.token)
    return true
  } catch (error) {
    if ((error as Refused).status !== 401) return true
    remember(null)
    return false
  }
}
