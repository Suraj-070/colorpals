// Makes the home page pictures once, with Cloudflare Workers AI. Run: node --env-file=.env scripts/make-pages.mjs
// Pictures already made are kept; delete one from public/pages to get a new version of it.
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'

const account = process.env.CF_ACCOUNT_ID ?? process.env.R2_ACCOUNT_ID
const token = process.env.CF_AI_TOKEN
if (!account || !token) {
  console.error('Add CF_AI_TOKEN (and CF_ACCOUNT_ID if R2_ACCOUNT_ID is not set) to .env')
  process.exit(1)
}

// [title, category, level, what to draw]
const PICTURES = [
  ['Garden Cat', 'Animals', 'Medium', 'a cat sitting in a flower garden with butterflies'],
  ['Night Owl', 'Animals', 'Hard', 'an owl with detailed feathers on a branch under a crescent moon'],
  ['Sea Turtle', 'Animals', 'Hard', 'a sea turtle with a patterned shell swimming among corals and fish'],
  ['Fox Nap', 'Animals', 'Medium', 'a fox curled up asleep among autumn leaves and mushrooms'],
  ['Elephant', 'Animals', 'Medium', 'a baby elephant splashing water in a jungle'],
  ['Butterfly', 'Animals', 'Easy', 'one large butterfly with simple wing shapes'],
  ['Sunflowers', 'Nature', 'Medium', 'three large sunflowers with leaves and a bee'],
  ['Mountain Lake', 'Nature', 'Medium', 'a mountain lake with pine trees, clouds and a canoe'],
  ['Succulents', 'Nature', 'Hard', 'a collection of succulents in patterned pots'],
  ['Mushroom Forest', 'Nature', 'Hard', 'a forest of tall mushrooms with ferns and snails'],
  ['Cosy Cottage', 'Places', 'Medium', 'a cosy cottage with a garden path, fence and flowers'],
  ['Street Cafe', 'Places', 'Hard', 'a street cafe with tables, plants and large windows'],
  ['Lighthouse', 'Places', 'Easy', 'a lighthouse on rocks with simple waves and a sun'],
  ['Balloon Ride', 'Places', 'Medium', 'hot air balloons over rolling hills'],
  ['Mandala', 'Patterns', 'Hard', 'a symmetrical floral mandala'],
  ['Paisley', 'Patterns', 'Hard', 'large paisley shapes and leaves filling the page'],
]
const STYLE = 'coloring book page, black line art on pure white background, thick clean closed outlines, large areas to color, no shading, no gray, no solid black areas, no text, no border: '

const url = `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/@cf/black-forest-labs/flux-1-schnell`
await mkdir('public/pages', { recursive: true })
const made = []
for (const [title, category, level, subject] of PICTURES) {
  const name = title.toLowerCase().replaceAll(' ', '-')
  const file = `public/pages/${name}.jpg`
  if (!existsSync(file)) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: STYLE + subject, steps: 8 }),
      signal: AbortSignal.timeout(120000),
    }).catch((error) => ({ ok: false, status: error.name }))
    const image = response.ok ? (await response.json()).result?.image : null
    if (!image) {
      console.error(`${title}: failed (${response.status})`)
      if ([401, 403, 429].includes(response.status)) break // wrong token, or today's free limit is used up
      continue
    }
    await writeFile(file, Buffer.from(image, 'base64'))
    console.log(`${title}: made`)
  }
  made.push({ id: `ai-${name}`, title, category, level, image: `/pages/${name}.jpg` })
}
// Keep earlier pictures listed even if this run stopped early.
for (const [title, category, level] of PICTURES) {
  const name = title.toLowerCase().replaceAll(' ', '-')
  if (existsSync(`public/pages/${name}.jpg`) && !made.some((p) => p.id === `ai-${name}`)) {
    made.push({ id: `ai-${name}`, title, category, level, image: `/pages/${name}.jpg` })
  }
}
await writeFile('src/pages/generated.json', `${JSON.stringify(made, null, 2)}\n`)
console.log(`${made.length} of ${PICTURES.length} pictures on the home page`)
