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
}

export interface Page extends Sheet {
  title: string
  category: 'Shapes' | 'Places' | 'Nature' | 'Animals' | 'Patterns'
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

// The home page shows the generated pictures once there are any.
export const HOME_PAGES = GENERATED.length ? GENERATED : BUILT_IN
// Everything that can be opened, so older paintings stay reachable.
export const PAGES = [...GENERATED, ...BUILT_IN]

export const findPage = (id: string) => PAGES.find((p) => p.id === id)
