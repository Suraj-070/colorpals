import { useState, type ReactNode } from 'react'

export interface MenuItem {
  label: string
  icon: ReactNode
  onClick: () => void
}

/** The less used actions, so Clear is never next to Save. */
export function MoreMenu({ items, className, children }: { items: MenuItem[]; className: string; children: ReactNode }) {
  const [at, setAt] = useState<{ top: number; left: number }>()
  return (
    <>
      <button
        className={className}
        title="More"
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          setAt(at ? undefined : { top: box.bottom + 6, left: Math.min(box.left, window.innerWidth - 216) })
        }}
      >
        {children}
      </button>
      {at && (
        <>
          <div className="fixed inset-0 z-20" onPointerDown={() => setAt(undefined)} />
          <div role="menu" className="pop fixed z-20 w-52 rounded-2xl border border-neutral-200 bg-white p-1.5 shadow-xl" style={at}>
            {items.map((item) => (
              <button
                key={item.label}
                role="menuitem"
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-neutral-800 hover:bg-neutral-100"
                onClick={() => {
                  setAt(undefined)
                  item.onClick()
                }}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  )
}
