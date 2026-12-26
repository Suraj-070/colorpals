import { useSyncExternalStore } from 'react'

interface InstallEvent extends Event {
  prompt(): Promise<unknown>
}

// Chrome offers this once, often before any screen is up, so it is caught here.
let offer: InstallEvent | null = null
const listeners = new Set<() => void>()
const set = (next: InstallEvent | null) => {
  offer = next
  listeners.forEach((l) => l())
}
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  set(e as InstallEvent)
})
addEventListener('appinstalled', () => set(null))
const watch = (changed: () => void) => {
  listeners.add(changed)
  return () => void listeners.delete(changed)
}

const installed = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
// iPads say they are Macs, but Macs have no touch screen.
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1)

export function InstallCard() {
  const event = useSyncExternalStore(watch, () => offer)
  if (installed() || (!event && !apple)) return null
  return (
    <section className="flex items-center gap-3 rounded-3xl bg-white p-4 shadow-sm">
      <img src="/apple-touch-icon.png" alt="" className="h-12 w-12 rounded-xl" />
      <div className="min-w-0 flex-1">
        <h2 className="font-semibold">Get the app</h2>
        <p className="text-sm text-neutral-500">{event ? 'Full screen, from your home screen.' : 'Tap Share, then Add to Home Screen.'}</p>
      </div>
      {event && (
        <button
          className="h-10 shrink-0 rounded-full bg-neutral-900 px-5 text-sm font-semibold text-white"
          onClick={async () => {
            await event.prompt()
            set(null)
          }}
        >
          Install
        </button>
      )}
    </section>
  )
}
