// The admin portal's routes, and the colouring pages an admin has added or changed.
import express from 'express'

const LEVELS = ['Easy', 'Medium', 'Hard']
const MAX_PAGES = 200
const MAX_IMAGE = 1.5 * 1024 * 1024
const PNG = Buffer.from('89504e470d0a1a0a', 'hex')
const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const side = (v) => Number.isInteger(v) && v > 0 && v <= 1400

export function openAdmin(env, accounts, live) {
  const router = express.Router()
  const { db } = accounts
  router.use(['/pages', '/admin'], (req, res, next) => {
    if (env.CLIENT_ORIGIN) {
      res.set('Access-Control-Allow-Origin', env.CLIENT_ORIGIN)
      res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
      res.set('Access-Control-Allow-Methods', 'GET, POST, DELETE')
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204)
    if (accounts.unavailable) return res.status(503).json({ error: 'The database is unavailable right now.' })
    next()
  })

  // Anyone can read the pages.
  router.get('/pages', async (_req, res) => res.json({ pages: await db.listPages() }))
  router.get('/pages/:id/image', async (req, res) => {
    const image = await db.pageImage(req.params.id)
    if (!image) return res.sendStatus(404)
    res.set('Cache-Control', 'public, max-age=31536000, immutable').type('png').send(image)
  })

  // Everything under /admin is checked here, on the server.
  router.use('/admin', async (req, res, next) => {
    req.admin = await accounts.admin(req)
    if (!req.admin) return res.status(403).json({ error: 'This account is not an admin. Sign in with the admin Google account.' })
    next()
  })
  router.use('/admin', express.json({ limit: '3mb' }))

  router.get('/admin/overview', async (_req, res) => {
    const open = live.rooms()
    res.json({
      ...(await db.countUsers(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000))),
      rooms: open.length,
      painting: open.reduce((sum, r) => sum + r.people.length, 0),
      system: {
        'Database (MongoDB)': !!env.MONGODB_URI,
        'Photo storage (R2)': !!(env.R2_ACCOUNT_ID && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET),
        'Google sign-in': !!env.GOOGLE_CLIENT_ID,
      },
    })
  })

  router.get('/admin/users', async (req, res) => res.json({ users: await db.listUsers(text(req.query.q, 100).toLowerCase()) }))
  router.post('/admin/users/signout', async (req, res) => {
    await db.dropSessions(text(req.body?.id, 254))
    res.json({})
  })
  router.delete('/admin/users', async (req, res) => {
    const id = text(req.body?.id, 254)
    if (id === req.admin) return res.status(400).json({ error: 'You cannot delete yourself here.' })
    await db.removeUser(id)
    res.json({})
  })

  router.get('/admin/rooms', (_req, res) => res.json({ rooms: live.rooms() }))
  router.post('/admin/rooms/lock', (req, res) => {
    live.lock(text(req.body?.id, 40), !!req.body?.locked)
    res.json({})
  })
  router.delete('/admin/rooms', (req, res) => {
    live.close(text(req.body?.id, 40))
    res.json({})
  })

  // Saves a new page, or changes to any page.
  router.post('/admin/pages', async (req, res) => {
    const { id, title, category, level, hidden, image, width, height } = req.body ?? {}
    const fields = { title: text(title, 40), category: text(category, 30), level, hidden: !!hidden }
    if (!/^[a-z0-9-]{1,40}$/.test(id) || !fields.title || !fields.category || !LEVELS.includes(level))
      return res.status(400).json({ error: 'Give the page a title, a category and a difficulty.' })
    let picture
    if (image !== undefined) {
      picture = Buffer.from(String(image), 'base64')
      if (picture.length > MAX_IMAGE || !picture.subarray(0, 8).equals(PNG) || !side(width) || !side(height))
        return res.status(400).json({ error: 'That picture is too large or not a PNG.' })
      Object.assign(fields, { added: true, width, height })
    }
    const pages = await db.listPages()
    if (pages.length >= MAX_PAGES && !pages.some((p) => p.id === id)) return res.status(409).json({ error: 'Page limit reached.' })
    await db.savePage(id, fields, picture)
    res.json({})
  })
  // Removes an added page, or puts a built-in one back to how it was.
  router.delete('/admin/pages', async (req, res) => {
    await db.removePage(text(req.body?.id, 40))
    res.json({})
  })

  router.use((error, _req, res, _next) => {
    if (error.status !== 400 && error.status !== 413) console.warn('Admin request failed:', error.message)
    res.status(error.status ?? 500).json({ error: error.status === 413 ? 'That picture is too large.' : 'Something went wrong. Try again.' })
  })
  return router
}
