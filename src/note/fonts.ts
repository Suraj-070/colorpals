// Handwriting fonts for typed text. Bundled with the app, so they work offline.
import '@fontsource/caveat/latin-400.css'
import '@fontsource/patrick-hand/latin-400.css'
import '@fontsource/kalam/latin-400.css'
import '@fontsource/indie-flower/latin-400.css'
import '@fontsource/shadows-into-light/latin-400.css'
import '@fontsource/dancing-script/latin-400.css'
import '@fontsource/homemade-apple/latin-400.css'
import '@fontsource/gochi-hand/latin-400.css'
import '@fontsource/architects-daughter/latin-400.css'
import '@fontsource/sacramento/latin-400.css'

const PLAIN = 'system-ui, -apple-system, sans-serif'

// id is what gets saved with the writing.
export const FONTS = [
  { id: 'plain', name: 'Plain', family: PLAIN },
  { id: 'caveat', name: 'Caveat', family: 'Caveat' },
  { id: 'patrick', name: 'Patrick', family: 'Patrick Hand' },
  { id: 'kalam', name: 'Kalam', family: 'Kalam' },
  { id: 'indie', name: 'Indie', family: 'Indie Flower' },
  { id: 'shadows', name: 'Shadows', family: 'Shadows Into Light' },
  { id: 'architect', name: 'Architect', family: 'Architects Daughter' },
  { id: 'gochi', name: 'Gochi', family: 'Gochi Hand' },
  { id: 'dancing', name: 'Dancing', family: 'Dancing Script' },
  { id: 'apple', name: 'Apple', family: 'Homemade Apple' },
  { id: 'sacramento', name: 'Sacramento', family: 'Sacramento' },
]

export const familyOf = (id?: string) => {
  const font = FONTS.find((f) => f.id === id)
  return !font || font.id === 'plain' ? PLAIN : `'${font.family}', ${PLAIN}`
}

/** Canvas text only uses a font that has finished loading. */
export const loadFonts = () => Promise.allSettled(FONTS.slice(1).map((f) => document.fonts.load(`24px '${f.family}'`)))
