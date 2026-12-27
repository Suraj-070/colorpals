import { DRAWN } from './drawn'
import generated from './generated.json'

export const PAGE_W = 1000
export const PAGE_H = 1400
export const LINE = 8

/** What the canvas needs; an uploaded photo is one with no lines. */
export interface Sheet {
  id: string
  paths: string[]
  width?: number
  height?: number
  photo?: Blob
  outline?: Blob // line art made from a photo
  image?: string // a generated line drawing, black on white
  paint?: Blob // painted before a room was opened, under the room's strokes
  paintBack?: Blob // and on the layer behind
}

export interface Page extends Sheet {
  title: string
  category: string // admins can add their own
  level: 'Easy' | 'Medium' | 'Hard'
}

const circle = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
const around = (n: number, make: (x: (r: number, turn?: number) => string) => string) =>
  Array.from({ length: n }, (_, i) =>
    make((r, turn = 0) => {
      const a = ((i + turn) / n) * Math.PI * 2
      return `${Math.round(500 + r * Math.cos(a))} ${Math.round(700 + r * Math.sin(a))}`
    }),
  )

// Made by scripts/make-pages.mjs.
const GENERATED = (generated as Omit<Page, 'paths'>[]).map((p): Page => ({ ...p, paths: [], width: PAGE_H, height: PAGE_H }))

const BUILT_IN: Page[] = [
  ...DRAWN,
  {
    id: 'shapes', title: 'Shapes', category: 'Shapes', level: 'Easy',
    paths: [
      circle(500, 420, 300), circle(500, 420, 140), circle(340, 960, 220), circle(650, 960, 220),
      'M500 1190L540 1290L650 1295L565 1360L595 1390L500 1340L405 1390L435 1360L350 1295L460 1290Z',
    ],
  },
  {
    id: 'house', title: 'House', category: 'Places', level: 'Easy',
    // The gaps in these lines are deliberate: fill must not leak through them.
    paths: [
      'M200 650H800V1200H505M499 1200H200V650',
      'M150 650L497 300M503 300L850 650H150',
      'M430 1200V950H570V1200',
      'M270 760H400V890H270ZM600 760H730V890H600Z',
      circle(820, 200, 100),
    ],
  },
  {
    id: 'fish', title: 'Fish', category: 'Animals', level: 'Easy',
    paths: [
      'M180 700C300 420 650 420 780 700C650 980 300 980 180 700Z',
      'M780 700L920 540V860Z',
      circle(330, 640, 40),
      'M430 530C500 620 500 780 430 870M560 520C640 620 640 780 560 880',
      circle(160, 420, 35), circle(230, 300, 50), circle(150, 170, 65),
    ],
  },
  {
    id: 'flower', title: 'Flower', category: 'Nature', level: 'Medium',
    paths: [
      ...around(8, (p) => `M${p(110)}C${p(420, -0.55)} ${p(420, 0.55)} ${p(110)}`),
      circle(500, 700, 110),
      'M470 1010V1350H530V1010',
      'M470 1200C350 1090 230 1130 190 1200C280 1290 400 1270 470 1200M530 1200C650 1090 770 1130 810 1200C720 1290 600 1270 530 1200',
    ],
  },
  {
    id: 'rocket', title: 'Rocket', category: 'Places', level: 'Medium',
    paths: [
      'M500 150C680 330 700 600 640 950H360C300 600 320 330 500 150Z',
      'M385 330H615', circle(500, 520, 100), circle(500, 520, 60),
      'M350 700L200 1050L360 950M650 700L800 1050L640 950',
      'M400 950V1020H600V950', 'M420 1020C380 1150 470 1180 500 1330C530 1180 620 1150 580 1020',
    ],
  },
  {
    id: 'mandala', title: 'Mandala', category: 'Patterns', level: 'Hard',
    paths: [
      circle(500, 700, 80), circle(500, 700, 200), circle(500, 700, 340), circle(500, 700, 470),
      ...around(12, (p) => `M${p(80)}Q${p(170, 0.9)} ${p(200, 0.5)}Q${p(170, 0.1)} ${p(80)}`),
      ...around(16, (p) => `M${p(200)}L${p(340, 0.5)}L${p(200, 1)}`),
      ...around(16, (p) => `M${p(340)}Q${p(500, 0.5)} ${p(340, 1)}`),
    ],
  },
]

/** What an admin changed about a built-in page, or a page they added. */
export interface Change {
  id: string
  title: string
  category: string
  level: Page['level']
  hidden?: boolean
  added?: boolean
  width?: number
  height?: number
  version?: number
}

const ORIGINAL = [...GENERATED, ...BUILT_IN]
// The home page shows the generated pictures once there are any.
const SHOWN = GENERATED.length ? GENERATED : BUILT_IN
const API = `${import.meta.env.VITE_SERVER_URL ?? ''}/api`
const KEY = 'colorpals.pages'

// Both lists are changed in place, so everything holding them sees the changes.
export const HOME_PAGES: Page[] = [...SHOWN]
// Everything that can be opened, so older paintings and hidden pages stay reachable.
export const PAGES: Page[] = [...ORIGINAL]
export let changes: Change[] = []

export const findPage = (id: string) => PAGES.find((p) => p.id === id)

const listeners = new Set<() => void>()
let version = 0
export const watchPages = (changed: () => void) => {
  listeners.add(changed)
  return () => void listeners.delete(changed)
}
export const pagesVersion = () => version

function apply(next: Change[]) {
  changes = next
  const byId = new Map(next.map((c) => [c.id, c]))
  const change = (p: Page): Page => {
    const c = byId.get(p.id)
    return c ? { ...p, title: c.title, category: c.category, level: c.level } : p
  }
  const added = next
    .filter((c) => c.added)
    .map((c): Page => ({ id: c.id, title: c.title, category: c.category, level: c.level, paths: [], width: c.width, height: c.height, image: `${API}/pages/${c.id}/image?v=${c.version}` }))
  PAGES.splice(0, PAGES.length, ...ORIGINAL.map(change), ...added)
  HOME_PAGES.splice(0, HOME_PAGES.length, ...[...SHOWN.map(change), ...added].filter((p) => !byId.get(p.id)?.hidden))
  version++
  listeners.forEach((l) => l())
}

// The last list seen, so added pages open straight away and offline.
try {
  apply(JSON.parse(localStorage.getItem(KEY) ?? '[]'))
} catch {
  // nothing saved yet
}

export async function refreshPages() {
  try {
    const response = await fetch(`${API}/pages`, { signal: AbortSignal.timeout(15000) })
    if (!response.ok) return
    const { pages } = await response.json()
    apply(pages)
    localStorage.setItem(KEY, JSON.stringify(pages))
  } catch {
    // offline, or no server: keep what there is
  }
}
export const pagesReady = refreshPages()
