import { useState } from 'react'
import { MODES, type Mode } from './Start'

/** A button that opens the three modes, so you never tap past the one you want. */
export function ModeMenu({ mode, className, children, onPick }: { mode: Mode; className: string; children: React.ReactNode; onPick: (mode: Mode) => void }) {
  const [at, setAt] = useState<{ top: number; right: number }>()
  return (
    <>
      <button
        className={className}
        title="Switch mode"
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          setAt(at ? undefined : { top: box.bottom + 6, right: Math.max(8, window.innerWidth - box.right) })
        }}
      >
        {children}
      </button>
      {at && (
        <>
          <div className="fixed inset-0 z-20" onPointerDown={() => setAt(undefined)} />
          <div role="menu" className="fixed z-20 w-64 max-w-[92vw] rounded-2xl border border-black/10 bg-white p-1.5 text-left shadow-xl" style={at}>
            {MODES.map((m) => (
              <button
                key={m.id}
                role="menuitemradio"
                aria-checked={m.id === mode}
                className={`block w-full rounded-xl px-3 py-2 text-left ${m.id === mode ? 'bg-neutral-900 text-white' : 'text-neutral-800 hover:bg-neutral-100'}`}
                onClick={() => {
                  setAt(undefined)
                  onPick(m.id)
                }}
              >
                <span className="block text-sm font-semibold">{m.name}</span>
                <span className="block text-xs opacity-70">{m.about}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </>
  )
}
