import { useEffect, useRef, useState } from 'react'
import { googleClientId } from '../account/api'

interface Gsi {
  initialize: (options: { client_id: string; callback: (reply: { credential: string }) => void }) => void
  renderButton: (parent: HTMLElement, options: Record<string, string | number>) => void
}
declare global {
  interface Window {
    google?: { accounts: { id: Gsi } }
  }
}

let loading: Promise<void> | undefined
const loadGoogle = () =>
  (loading ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.onload = () => resolve()
    script.onerror = () => {
      loading = undefined // try again next time
      script.remove()
      reject(new Error('Google did not load'))
    }
    document.head.append(script)
  }))

/** Google's own "Continue with Google" button. Shows nothing if it is not set up. */
export function GoogleButton({ onCredential, divider }: { onCredential: (credential: string) => void; divider?: boolean }) {
  const holder = useRef<HTMLDivElement>(null)
  const latest = useRef(onCredential)
  latest.current = onCredential
  const [clientId, setClientId] = useState('')

  useEffect(() => {
    let stale = false
    googleClientId().then(async (id) => {
      if (!id) return
      await loadGoogle()
      if (stale) return
      setClientId(id)
    }).catch((error) => console.warn(error.message))
    return () => {
      stale = true
    }
  }, [])

  useEffect(() => {
    const gsi = window.google?.accounts.id
    if (!clientId || !gsi || !holder.current) return
    gsi.initialize({ client_id: clientId, callback: (reply) => latest.current(reply.credential) })
    gsi.renderButton(holder.current, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: Math.min(400, holder.current.clientWidth) })
  }, [clientId])

  if (!clientId) return null
  return (
    <>
      {divider && <p className="text-center text-xs text-neutral-400">or</p>}
      <div ref={holder} className="flex min-h-11 w-full justify-center" />
    </>
  )
}
