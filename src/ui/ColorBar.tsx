import { useState } from 'react'
import { PALETTES } from './palettes'
import { useScrollFade } from './useScrollFade'

type Tab = 'Favorites' | 'Recent' | keyof typeof PALETTES
const TABS: Tab[] = ['Favorites', 'Recent', ...(Object.keys(PALETTES) as (keyof typeof PALETTES)[])]

interface Props {
  easy: boolean
  color: string
  recent: string[]
  favorites: string[]
  onPick: (color: string) => void
  onToggleFavorite: () => void
}

export function ColorBar({ easy, color, recent, favorites, onPick, onToggleFavorite }: Props) {
  const [tab, setTab] = useState<Tab>('Basics')
  const colors = tab === 'Favorites' ? favorites : tab === 'Recent' ? recent : PALETTES[tab]
  const saved = favorites.includes(color)
  const tabFade = useScrollFade()
  const swatchFade = useScrollFade()
  const size = easy ? 'h-11 w-11' : 'h-9 w-9'

  return (
    <div>
      <div ref={tabFade} role="tablist" className="flex gap-1 overflow-x-auto px-2 side:flex-wrap side:overflow-visible">
        {TABS.map((name) => (
          <button
            key={name}
            role="tab"
            aria-selected={tab === name}
            className={`h-8 shrink-0 rounded-full px-3 text-[0.8125rem] ${tab === name ? 'bg-neutral-900 text-white' : 'text-neutral-600'}`}
            onClick={() => setTab(name)}
          >
            {name === 'Favorites' ? 'Favourites' : name}
          </button>
        ))}
      </div>
      <div ref={swatchFade} className="flex h-14 items-center gap-2.5 overflow-x-auto px-3 side:h-auto side:flex-wrap side:overflow-visible side:pt-3">
        {!easy && (
          <label className="relative h-9 w-9 shrink-0 rounded-full bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]">
            <input type="color" aria-label="Custom colour" value={color} onChange={(e) => onPick(e.target.value)} className="absolute inset-0 opacity-0" />
          </label>
        )}
        <button aria-label={saved ? 'Remove from favourites' : 'Add to favourites'} className="h-9 w-9 shrink-0 text-2xl leading-none text-amber-500" onClick={onToggleFavorite}>
          {saved ? '★' : '☆'}
        </button>
        {colors.map((c) => (
          <button
            key={c}
            aria-label={c}
            aria-pressed={c === color}
            className={`${size} shrink-0 rounded-full border border-black/10 ${c === color ? 'ring-2 ring-neutral-900 ring-offset-2' : ''}`}
            style={{ background: c }}
            onClick={() => onPick(c)}
          />
        ))}
        {!colors.length && <p className="shrink-0 text-sm text-neutral-500">{tab === 'Recent' ? 'Colours you paint with show up here' : 'Tap ☆ to save a colour'}</p>}
      </div>
    </div>
  )
}
