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
    <span aria-hidden className={`${round} font-semibold text-white`} style={{ background: account ? COLORS[pick % COLORS.length] : '#9f9db5' }}>
      {account ? (account.name || account.id)[0].toUpperCase() : (
        <svg viewBox="0 0 24 24" className="h-1/2 w-1/2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 21c0-4 4-6 8-6s8 2 8 6" />
        </svg>
      )}
    </span>
  )
}
