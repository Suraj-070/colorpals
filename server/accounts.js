// Sign up, sign in and sign out. Passwords are stored only as salted scrypt hashes.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import express from 'express'
import { OAuth2Client } from 'google-auth-library'
import { MongoClient } from 'mongodb'

const derive = promisify(scrypt)
const SESSION_MS = 90 * 24 * 60 * 60 * 1000
const WINDOW_MS = 15 * 60 * 1000
const MAX_TRIES = 10

const sha = (value) => createHash('sha256').update(value).digest('hex')
const same = (a, b) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)))
const hash = async (password, salt) => (await derive(password, salt, 64)).toString('hex')

// What the admin sees of a user: never the password hash.
const summary = (u) => ({ id: u._id, created: u.created, signIn: u.googleSub ? 'Google' : 'Email' })

function memory() {
  const users = new Map()
  const sessions = new Map()
  const pages = new Map()
  const signOutAll = (id) => {
    for (const [key, s] of sessions) if (s.user === id) sessions.delete(key)
  }
  return {
    listUsers: async (q) => [...users.values()].filter((u) => u._id.includes(q)).reverse().slice(0, 50).map(summary),
    countUsers: async (since) => ({ users: users.size, newUsers: [...users.values()].filter((u) => u.created > since).length }),
    dropSessions: async (id) => signOutAll(id),
    listPages: async () => [...pages].map(([id, { image, ...page }]) => ({ id, ...page })),
    pageImage: async (id) => pages.get(id)?.image,
    savePage: async (id, fields, image) => void pages.set(id, { ...pages.get(id), ...fields, ...(image && { image, version: Date.now() }) }),
    removePage: async (id) => void pages.delete(id),
    findUser: async (id) => users.get(id),
    addUser: async (user) => !users.has(user._id) && !!users.set(user._id, user),
    removeUser: async (id) => {
      users.delete(id)
      for (const [key, s] of sessions) if (s.user === id) sessions.delete(key)
    },
    linkGoogle: async (id, googleSub) => {
      const { salt, hash, ...user } = users.get(id)
      users.set(id, { ...user, googleSub })
      for (const [key, s] of sessions) if (s.user === id) sessions.delete(key)
    },
    findSession: async (key) => (sessions.get(key)?.expires > new Date() ? sessions.get(key) : null),
    addSession: async (key, user, expires) => void sessions.set(key, { user, expires }),
    removeSession: async (key) => void sessions.delete(key),
  }
}

async function mongo(uri) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 })
  await client.connect()
  const db = client.db('colorpals')
  const users = db.collection('users')
  const sessions = db.collection('sessions')
  await sessions.createIndex({ expires: 1 }, { expireAfterSeconds: 0 }) // MongoDB deletes old ones
  const pages = db.collection('pages')
  return {
    listUsers: async (q) => {
      const filter = q ? { _id: { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') } } : {}
      return (await users.find(filter).sort({ created: -1 }).limit(50).toArray()).map(summary)
    },
    countUsers: async (since) => ({ users: await users.countDocuments(), newUsers: await users.countDocuments({ created: { $gt: since } }) }),
    dropSessions: async (id) => void (await sessions.deleteMany({ user: id })),
    listPages: async () => (await pages.find({}, { projection: { image: 0 } }).toArray()).map(({ _id, ...page }) => ({ id: _id, ...page })),
    pageImage: async (id) => (await pages.findOne({ _id: id }))?.image?.buffer,
    savePage: async (id, fields, image) =>
      void (await pages.updateOne({ _id: id }, { $set: { ...fields, ...(image && { image, version: Date.now() }) } }, { upsert: true })),
    removePage: async (id) => void (await pages.deleteOne({ _id: id })),
    findUser: (id) => users.findOne({ _id: id }),
    addUser: (user) => users.insertOne(user).then(() => true, (error) => {
      if (error.code === 11000) return false // taken
      throw error
    }),
    removeUser: async (id) => {
      await sessions.deleteMany({ user: id })
      await users.deleteOne({ _id: id })
    },
    linkGoogle: async (id, googleSub) => {
      await sessions.deleteMany({ user: id })
      await users.updateOne({ _id: id }, { $set: { googleSub }, $unset: { salt: '', hash: '' } })
    },
    findSession: (key) => sessions.findOne({ _id: key, expires: { $gt: new Date() } }),
    addSession: async (key, user, expires) => void (await sessions.insertOne({ _id: key, user, expires })),
    removeSession: async (key) => void (await sessions.deleteOne({ _id: key })),
  }
}

export async function openAccounts(env) {
  let db
  if (env.MONGODB_URI) db = await mongo(env.MONGODB_URI).catch((error) => console.warn(`Accounts cannot reach MongoDB (${error.name})`))
  // Without a database, accounts are switched off rather than lost at the next restart.
  const unavailable = env.MONGODB_URI && !db
  db ??= memory()

  // Slows down password guessing.
  const tries = new Map()
  const blocked = (key) => {
    const found = tries.get(key)
    if (found && found.until < Date.now()) tries.delete(key)
    return (tries.get(key)?.count ?? 0) >= MAX_TRIES
  }
  const failed = (key) => {
    if (tries.size > 10000) tries.clear()
    const found = tries.get(key) ?? { count: 0, until: Date.now() + WINDOW_MS }
    found.count++
    tries.set(key, found)
  }

  // Google sign-in is offered only when a client ID is set.
  const clientId = env.GOOGLE_CLIENT_ID || ''
  const google = new OAuth2Client()
  const fromGoogle = async (credential) => {
    if (!clientId || typeof credential !== 'string') return null
    const ticket = await google.verifyIdToken({ idToken: credential, audience: clientId }).catch(() => null)
    const found = ticket?.getPayload()
    if (!found?.email || !found.email_verified) return null
    const email = found.email.toLowerCase()
    // Google only vouches for who owns an address on Gmail and Workspace.
    return { sub: found.sub, email, owns: email.endsWith('@gmail.com') || !!found.hd, profile: { name: found.given_name, picture: found.picture } }
  }

  const router = express.Router()
  router.use((req, res, next) => {
    if (env.CLIENT_ORIGIN) {
      res.set('Access-Control-Allow-Origin', env.CLIENT_ORIGIN)
      res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization')
      res.set('Access-Control-Allow-Methods', 'GET, POST, DELETE')
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204)
    if (unavailable) return res.status(503).json({ error: 'Accounts are unavailable right now.' })
    next()
  })
  router.use(express.json({ limit: '8kb' }))

  const read = (body) => ({
    id: typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '',
    password: typeof body?.password === 'string' ? body.password : '',
  })
  const signedIn = async (res, id, profile) => {
    const token = randomBytes(32).toString('hex')
    await db.addSession(sha(token), id, new Date(Date.now() + SESSION_MS))
    res.json({ id, token, google: !(await db.findUser(id))?.hash, ...profile })
  }
  const session = async (req) => {
    const token = /^Bearer ([0-9a-f]{64})$/.exec(req.get('authorization') ?? '')?.[1]
    const found = token && (await db.findSession(sha(token)))
    return found ? { key: sha(token), user: found.user } : null
  }

  // Admins are named in ADMIN_EMAILS, and must use Google: email sign-up does not prove who you are.
  const admins = (env.ADMIN_EMAILS || '').toLowerCase().split(',').map((e) => e.trim()).filter(Boolean)
  router.db = db
  router.unavailable = unavailable
  router.admin = async (req) => {
    const found = await session(req)
    if (!found || !admins.includes(found.user)) return null
    const user = await db.findUser(found.user)
    return user?.googleSub && !user.hash ? found.user : null
  }

  router.get('/config', (_req, res) => res.json({ googleClientId: clientId }))

  router.post('/google', async (req, res) => {
    const who = await fromGoogle(req.body?.credential)
    if (!who) return res.status(401).json({ error: 'Google sign-in failed. Try again.' })
    let user = await db.findUser(who.email)
    if (!user) {
      await db.addUser({ _id: who.email, googleSub: who.sub, created: new Date() })
      user = await db.findUser(who.email)
    }
    if (user.googleSub !== who.sub) {
      if (user.googleSub || !who.owns) return res.status(409).json({ error: 'Sign in with your email and password.' })
      // Sign-up does not prove an email is yours, so the old password and sessions go.
      await db.linkGoogle(who.email, who.sub)
    }
    await signedIn(res, who.email, who.profile)
  })

  router.post('/signup', async (req, res) => {
    const { id, password } = read(req.body)
    if (id.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id)) return res.status(400).json({ error: 'Enter a valid email address.' })
    if (password.length < 8 || password.length > 200) return res.status(400).json({ error: 'Password: at least 8 characters' })
    const salt = randomBytes(16).toString('hex')
    const added = await db.addUser({ _id: id, salt, hash: await hash(password, salt), created: new Date() })
    if (!added) return res.status(409).json({ error: 'That email already has an account.' })
    await signedIn(res, id)
  })

  const check = async (req, id, password) => {
    const key = `login:${id}:${req.ip}`
    if (blocked(key)) return 429
    const user = await db.findUser(id)
    // Hashes even for an unknown ID, so timing does not show which IDs exist.
    const given = await hash(password.slice(0, 200), user?.salt ?? 'none')
    if (user?.hash && same(given, user.hash)) {
      tries.delete(key)
      return 200
    }
    failed(key)
    return 401
  }
  const refuse = (res, status) => res.status(status).json({ error: status === 429 ? 'Too many tries. Wait 15 minutes.' : 'Wrong email or password.' })

  router.post('/login', async (req, res) => {
    const { id, password } = read(req.body)
    const status = await check(req, id, password)
    if (status !== 200) return refuse(res, status)
    await signedIn(res, id)
  })
  router.get('/me', async (req, res) => {
    const found = await session(req)
    if (!found) return res.status(401).json({ error: 'Please sign in again.' })
    res.json({ id: found.user })
  })
  router.post('/logout', async (req, res) => {
    const found = await session(req)
    if (found) await db.removeSession(found.key)
    res.json({})
  })
  router.delete('/account', async (req, res) => {
    const found = await session(req)
    if (!found) return res.status(401).json({ error: 'Please sign in again.' })
    // Google accounts have no password: they confirm with Google again.
    const user = await db.findUser(found.user)
    if (!user?.hash) {
      const who = await fromGoogle(req.body?.credential)
      if (who?.sub !== user?.googleSub) return res.status(403).json({ error: 'Confirm with the same Google account.' })
    } else {
      const status = await check(req, found.user, read(req.body).password)
      if (status !== 200) return refuse(res, status === 401 ? 403 : status)
    }
    await db.removeUser(found.user)
    res.json({})
  })

  // Never send error details to the browser.
  router.use((error, _req, res, _next) => {
    if (error.status !== 400 && error.status !== 413) console.warn('Account request failed:', error.message)
    res.status(error.status ?? 500).json({ error: 'Something went wrong. Try again.' })
  })
  return router
}
