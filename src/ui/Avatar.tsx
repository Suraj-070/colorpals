import { useState, useSyncExternalStore } from 'react'
import { savedAccount, watchAccount } from '../account/api'

const COLORS = ['#e11d48', '#ea580c', '#059669', '#0284c7', '#7c3aed', '#c026d3']

/** Google photo, or the first letter of your name on a colour of its own. */
export function Avatar({ className }: { className: string }) {
  const json = useSyncExternalStore(watchAccount, () => JSON.stringify(savedAccount()))
  const account: ReturnType<typeof savedAccount> = JSON.parse(json)
  const [broken, setBroken] = useState('')
  const round = `flex shrink-0 items-center justify-center overflow-hidden rounded-full ${className}`

  if (account?.picture && account.picture !== broken) {
    return <img src={account.picture} alt="" referrerPolicy="no-referrer" className={`${round} object-cover`} onError={() => setBroken(account.picture!)} />
  }
  // Picked from the email, so it looks random but stays the same each visit.
  const pick = [...(account?.id ?? '')].reduce((sum, c) => sum + c.charCodeAt(0), 0)
  return (
    <span aria-hidden className={`${round} font-semibold text-white`} style={{ background: account ? COLORS[pick % COLORS.length] : '#a3a3a3' }}>
      {account ? (account.name || account.id)[0].toUpperCase() : '👤'}
    </span>
  )
}
