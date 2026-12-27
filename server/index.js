import { createHash, randomInt } from 'node:crypto'
import { createServer } from 'node:http'
import express from 'express'
import { Server } from 'socket.io'
import { openAccounts } from './accounts.js'
import { openAdmin } from './admin.js'
import { openImages } from './images.js'
import { openStore } from './store.js'

try {
  process.loadEnvFile() // .env in the project folder
} catch {
  // no file: use the real environment
}

const PORT = process.env.PORT || 3001
const MAX_PEOPLE = 6
const MAX_ROOMS = 500
const MAX_STROKES = 5000
const UNDO_WINDOW = 150 // must match ROOM_UNDO_LIMIT in the engine
const MAX_CARRIED = 30 // must match UNDO_LIMIT in the engine
const MAX_PICTURE = 8 * 1024 * 1024 // one room's photo and line art
const MAX_ALL_PICTURES = 200 * 1024 * 1024 // until they move to R2
const EXPIRE_MS = 24 * 60 * 60 * 1000
// A shared notebook is kept much longer than a painting. (Timers cannot go past 24 days.)
const NOTE_EXPIRE_MS = 20 * EXPIRE_MS
const MAX_INKS = 20000
const PAPERS = ['blank', 'ruled', 'twoLine', 'fourLine', 'grid', 'dots', 'journal']
const lifeOf = (room) => (room.pageId === 'notebook' ? NOTE_EXPIRE_MS : EXPIRE_MS)
const TOOLS = ['brush', 'crayon', 'marker', 'pencil', 'eraser', 'fill', 'glitter', 'neon', 'airbrush', 'watercolor', 'pattern', 'gradient', 'sticker', 'shade', 'light', 'metallic', 'holo', 'smudge']
const SHAPES = ['star', 'heart', 'flower', 'moon', 'cloud', 'dot']

const rooms = new Map() // the live copy; the store is its backup

// Short enough to say out loud: no 0/O or 1/I/L.
const CODE = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const newCode = () => {
  let code
  do code = Array.from({ length: 6 }, () => CODE[randomInt(CODE.length)]).join('')
  while (rooms.has(code))
  return code
}

// Stops someone trying code after code until one opens.
const misses = new Map()
setInterval(() => misses.clear(), 10 * 60 * 1000).unref()
const NO_ROOM = 'No room with that code. It may have closed.'
function lookUp(socket, id) {
  const from = String(socket.handshake.headers['x-forwarded-for'] ?? socket.handshake.address).split(',')[0]
  if ((misses.get(from) ?? 0) >= 30) return { error: 'Too many wrong codes. Wait a few minutes.' }
  const room = rooms.get(id)
  if (room) return { room }
  misses.set(from, (misses.get(from) ?? 0) + 1)
  return { error: NO_ROOM }
}
const images = openImages(process.env)
const store = await openStore(process.env.MONGODB_URI, lifeOf, images)

// A photo room is only worth saving once its photo is in R2.
const savable = (room) => room && (!room.picture || room.stored)
const persist = (id) => savable(rooms.get(id)) && store.save(id, rooms.get(id))
const forget = (id) => {
  clearTimeout(rooms.get(id)?.expiry)
  rooms.delete(id)
  store.erase(id)
}
const expire = (id, left) => {
  const room = rooms.get(id)
  const ms = left ?? lifeOf(room)
  clearTimeout(room.expiry)
  room.expiry = setTimeout(forget, ms, id)
}

for (const { _id, strokes, banned, touched, picture: stored, ...saved } of await store.load()) {
  let picture
  if (stored) {
    // Left in the database if it cannot be fetched, to try again next start.
    picture = await images?.get(_id, stored).catch((error) => console.warn('Fetching a photo failed:', error.message))
    if (!picture) continue
  }
  rooms.set(_id, { ...saved, picture, stored, strokes, banned: new Set(banned), order: strokes.at(-1)?.order ?? 0 })
  expire(_id, Math.max(0, touched.getTime() + lifeOf(saved) - Date.now()))
}

const app = express()
app.get('/health', (_req, res) => res.send('ok'))
if (process.env.CLIENT_ORIGIN) app.set('trust proxy', 1) // hosted: the visitor's address comes from the proxy
const accounts = await openAccounts(process.env)
// Before the accounts routes, which only accept very small requests.
app.use('/api', openAdmin(process.env, accounts, {
  rooms: () =>
    [...rooms].map(([id, r]) => ({
      id, pageId: r.pageId, locked: !!r.locked, marks: r.strokes.length, photo: !!r.picture, active: r.active ?? null,
      people: members(id).map((m) => m.name),
    })),
  lock: (id, locked) => {
    const room = rooms.get(id)
    if (!room) return
    room.locked = locked
    persist(id)
    io.to(id).emit('locked', locked)
  },
  close: (id) => {
    if (!rooms.has(id)) return
    const inside = [...(io.sockets.adapter.rooms.get(id) ?? [])]
    forget(id)
    for (const socketId of inside) drop(socketId, 'This room was closed by an admin.')
  },
}))
app.use('/api', accounts)
const http = createServer(app)
const io = new Server(http, {
  cors: { origin: process.env.CLIENT_ORIGIN || false },
  maxHttpBufferSize: 3 * MAX_PICTURE + 1024 * 1024, // a photo and the paint on it
})

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const num = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi

/** Copy only the fields we know, or null if anything is off. */
function clean(s, userId) {
  if (!s || !TOOLS.includes(s.tool) || !/^#[0-9a-f]{6}$/i.test(s.color)) return null
  if (!num(s.size, 0, 200) || !num(s.opacity, 0, 1) || !Array.isArray(s.points)) return null
  if (!s.points.length || s.points.length > 20000) return null
  if (!s.points.every((p) => Array.isArray(p) && p.length >= 4 && p.length <= 5 && p.every(Number.isFinite))) return null
  return {
    ...(/^[a-z0-9]{1,12}$/.test(s.variant) && { variant: s.variant }),
    ...(/^#[0-9a-f]{6}$/i.test(s.color2) && { color2: s.color2 }),
    ...(SHAPES.includes(s.shape) && { shape: s.shape }),
    ...(num(s.angle, 0, 360) && { angle: s.angle }),
    ...(s.back === true && { back: true }),
    ...(Array.isArray(s.lock) && s.lock.length === 4 && s.lock.every((n) => num(n, 0, 255)) && { lock: s.lock }),
    ...(Array.isArray(s.mirror) && s.mirror.length === 3 && [4, 6, 8].includes(s.mirror[0]) && s.mirror.every((n) => num(n, 0, 3000)) && { mirror: s.mirror }),
    id: text(s.id, 40), userId, tool: s.tool, color: s.color, size: s.size, opacity: s.opacity,
    smoothing: num(s.smoothing, 0, 1) ? s.smoothing : 0.5, points: s.points,
    seed: Number.isInteger(s.seed) ? s.seed : 0, hasPressure: !!s.hasPressure,
    regionClip: s.regionClip == null ? null : 1, order: null,
  }
}

/** The same care for a line of writing in a notebook room. */
function cleanInk(s, userId) {
  if (!s || !['pen', 'pencil', 'highlighter', 'text', 'doodle'].includes(s.tool) || !/^#[0-9a-f]{6}$/i.test(s.color)) return null
  if (!Number.isFinite(s.id) || !num(s.size, 0.5, s.tool === 'doodle' ? 200 : 60) || !Array.isArray(s.points)) return null
  if (!s.points.length || s.points.length > 20000) return null
  if (!s.points.every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))) return null
  const typed = s.tool === 'text'
  const doodle = s.tool === 'doodle'
  if (doodle && !['crayon', 'neon', 'glitter', 'pattern', 'sticker'].includes(s.kind)) return null
  if (typed && (typeof s.text !== 'string' || !s.text || s.text.length > 2000 || !num(s.line, 10, 400) || s.points.length !== 1)) return null
  const flags = typed && Object.fromEntries(['bold', 'italic', 'underline', 'strike'].filter((k) => s[k] === true).map((k) => [k, true]))
  const style = typed && {
    ...flags,
    ...(['center', 'right'].includes(s.align) && { align: s.align }),
    ...(['bullet', 'number', 'check'].includes(s.list) && { list: s.list }),
    ...(Array.isArray(s.checked) && s.checked.length <= 500 && s.checked.every((n) => Number.isInteger(n) && n >= 0) && { checked: s.checked }),
    ...(/^#[0-9a-f]{6}$/i.test(s.mark) && { mark: s.mark }),
  }
  return { ...style, ...(s.tool === 'pencil' && num(s.dark, 0, 1) && { dark: s.dark }), ...(PAPERS.includes(s.paper) && { paper: s.paper }), ...(typed && { text: s.text, line: s.line, ...(num(s.wrap, 20, 2000) && { wrap: s.wrap }), ...(/^[a-z]{1,20}$/.test(s.font) && { font: s.font }) }), ...(doodle && { kind: s.kind, ...(/^[a-z]{1,20}$/.test(s.shape) && { shape: s.shape }) }), id: s.id, userId, tool: s.tool, color: s.color, size: s.size, pen: !!s.pen, thinning: num(s.thinning, 0, 1) ? s.thinning : 0.5, smooth: num(s.smooth, 0, 20) ? Math.round(s.smooth) : 0, points: s.points }
}

const bytes = (picture) => (picture?.photo?.length ?? 0) + (picture?.outline?.length ?? 0)

/** An uploaded photo and/or its line art, or null if anything is off. */
function cleanPicture({ photo, outline, width, height } = {}) {
  if (![photo, outline].every((b) => b === undefined || Buffer.isBuffer(b))) return null
  if (!(photo || outline) || !num(width, 1, 1400) || !num(height, 1, 1400)) return null
  const picture = { photo, outline, width: Math.round(width), height: Math.round(height) }
  return bytes(picture) <= MAX_PICTURE ? picture : null
}

const hash = (key) => createHash('sha256').update(text(key, 64)).digest('hex').slice(0, 16)

const members = (id) => {
  const people = new Map()
  for (const socketId of io.sockets.adapter.rooms.get(id) ?? []) {
    const { userId, name } = io.sockets.sockets.get(socketId).data
    people.set(userId, name)
  }
  const hostId = rooms.get(id)?.hostId
  return [...people].map(([userId, name]) => ({ userId, name, host: userId === hostId }))
}

const drop = (socketId, reason) => {
  const other = io.sockets.sockets.get(socketId)
  other?.emit('gone', reason)
  other?.disconnect(true)
}

io.on('connection', (socket) => {
  const on = (event, fn) =>
    socket.on(event, (data, ack) => {
      const room = rooms.get(socket.data.room)
      if (room) room.active = Date.now()
      fn(data ?? {}, typeof ack === 'function' ? ack : () => {})
    })
  const current = () => rooms.get(socket.data.room)

  on('create', async ({ pageId, picture: upload, art, key }, ack) => {
    const picture = upload && cleanPicture(upload)
    if (upload && !picture) return ack({ error: 'That photo is too large to share.' })
    const paint = Buffer.isBuffer(art?.paint) && art.paint.length <= MAX_PICTURE ? art.paint : undefined
    const back = Buffer.isBuffer(art?.back) && art.back.length <= MAX_PICTURE ? art.back : undefined
    if ((art?.back && !back) || (art?.paint && !paint)) return ack({ error: 'That painting is too large to share.' })
    const used = [...rooms.values()].reduce((sum, r) => sum + bytes(r.picture) + (r.paint?.length ?? 0) + (r.back?.length ?? 0), 0)
    if (rooms.size >= MAX_ROOMS || used + bytes(picture) + (paint?.length ?? 0) + (back?.length ?? 0) > MAX_ALL_PICTURES)
      return ack({ error: 'The server is full. Try again later.' })
    const id = newCode()
    const hostId = hash(key)
    // The host's own painting so far, so the room does not start blank.
    const strokes = (Array.isArray(art?.strokes) ? art.strokes.slice(-MAX_CARRIED) : []).map((s) => clean(s, hostId)).filter(Boolean)
    strokes.forEach((s, i) => (s.order = i + 1))
    // A notebook opens with everything already written in it.
    if (pageId === 'notebook' && Array.isArray(art?.inks)) {
      if (art.inks.length > MAX_INKS) return ack({ error: 'This notebook is too full to share. Clear some paper first.' })
      for (const ink of art.inks) {
        const found = cleanInk(ink, hostId)
        if (found) strokes.push(found)
      }
      strokes.forEach((s, i) => (s.order = i + 1))
    }
    rooms.set(id, { pageId: text(pageId, 40), picture, paint, back, strokes, order: strokes.length, hostId, locked: false, banned: new Set() })
    if (pageId === 'notebook' && PAPERS.includes(art?.paper)) rooms.get(id).paper = art.paper
    expire(id)
    if (picture && images)
      rooms.get(id).stored = await images.put(id, picture).catch((error) => console.warn('Saving a photo failed:', error.message))
    persist(id)
    const room = rooms.get(id)
    if (savable(room)) {
      for (const stroke of room.strokes) store.addStroke(id, stroke)
      if (paint || back) store.savePaint(id, { paint, back })
    }
    ack({ room: id })
  })

  on('peek', ({ room }, ack) => {
    const { room: found, error } = lookUp(socket, room)
    ack(found ? { pageId: found.pageId, picture: found.picture, paint: found.paint, back: found.back } : { error })
  })

  on('join', ({ room, name, key }, ack) => {
    const { room: found, error } = lookUp(socket, room)
    if (!found) return ack({ error })
    // Others see userId but never the key, so nobody can undo as someone else.
    const userId = hash(key)
    if (found.banned.has(userId)) return ack({ error: 'The host removed you from this room.' })
    const here = members(room)
    if (here.length >= MAX_PEOPLE && !here.some((m) => m.userId === userId))
      return ack({ error: 'This room is full (6 people).' })
    socket.data = { room, userId, name: text(name, 16) || 'Guest' }
    socket.join(room)
    clearTimeout(found.expiry)
    persist(room)
    ack({ userId, strokes: found.strokes, host: userId === found.hostId, locked: found.locked, paper: found.paper })
    io.to(room).emit('members', members(room))
  })

  const isHost = () => current()?.hostId === socket.data.userId
  const blocked = () => current()?.locked && !isHost()

  on('stroke', (data) => {
    const room = current()
    if (!room || room.pageId === 'notebook') return
    // A refused stroke must leave the sender's screen too, or it waits there for ever.
    const refuse = (why) => {
      socket.emit('removed', text(data.id, 40))
      if (why) socket.emit('notice', why)
    }
    if (blocked()) return refuse()
    if (room.strokes.length >= MAX_STROKES) return refuse('This room is full of paint. Start a new room.')
    const stroke = clean(data, socket.data.userId)
    if (!stroke) return refuse('That stroke could not be shared.')
    const known = room.strokes.find((s) => s.id === stroke.id)
    if (known) return socket.emit('stroke', known)
    stroke.order = ++room.order
    room.strokes.push(stroke)
    if (savable(room)) store.addStroke(socket.data.room, stroke)
    io.to(socket.data.room).emit('stroke', stroke)
  })

  on('undo', () => {
    const room = current()
    if (!room || room.pageId === 'notebook' || blocked()) return
    for (let i = room.strokes.length - 1; i >= Math.max(0, room.strokes.length - UNDO_WINDOW); i--)
      if (room.strokes[i].userId === socket.data.userId) {
        const [gone] = room.strokes.splice(i, 1)
        store.removeStroke(socket.data.room, gone.id)
        return io.to(socket.data.room).emit('removed', gone.id)
      }
  })

  const notebook = () => (current()?.pageId === 'notebook' ? current() : null)

  on('ink', (data) => {
    const room = notebook()
    if (!room) return
    if (blocked() || room.strokes.length >= MAX_INKS) return socket.emit('unink', data.id)
    const ink = cleanInk(data, socket.data.userId)
    if (!ink || room.strokes.some((s) => s.id === ink.id)) return
    ink.order = ++room.order
    room.strokes.push(ink)
    if (savable(room)) store.addStroke(socket.data.room, ink)
    io.to(socket.data.room).emit('ink', ink)
  })

  // Only your own writing can be erased or undone.
  on('unink', ({ id }) => {
    const room = notebook()
    if (!room) return
    const i = room.strokes.findIndex((s) => s.id === id && s.userId === socket.data.userId)
    if (i < 0) return
    if (blocked()) return socket.emit('ink', room.strokes[i])
    room.strokes.splice(i, 1)
    store.removeStroke(socket.data.room, id)
    io.to(socket.data.room).emit('unink', id)
  })

  on('paper', ({ paper }) => {
    const room = notebook()
    if (!room || blocked() || !PAPERS.includes(paper)) return
    room.paper = paper
    persist(socket.data.room)
    io.to(socket.data.room).emit('paper', paper)
  })

  // Strokes in progress and cursors: passed on, never stored.
  on('live', ({ stroke, from, points, cursor, view, cancel }) => {
    const { room, userId, name } = socket.data
    if (room && !(stroke && blocked())) socket.to(room).emit('live', { userId, name, stroke, from, points, cursor, view, cancel })
  })

  let reacted = 0
  on('react', ({ emoji }) => {
    const { room, name } = socket.data
    if (!room || !['❤️', '⭐', '👏', '🎨'].includes(emoji) || Date.now() - reacted < 400) return
    reacted = Date.now()
    io.to(room).emit('react', { name, emoji })
  })

  on('lock', ({ locked }) => {
    if (!current() || !isHost()) return
    current().locked = !!locked
    persist(socket.data.room)
    io.to(socket.data.room).emit('locked', !!locked)
  })

  on('kick', ({ userId }) => {
    const room = current()
    if (!room || !isHost() || userId === socket.data.userId) return
    room.banned.add(text(userId, 16))
    persist(socket.data.room)
    for (const id of [...io.sockets.adapter.rooms.get(socket.data.room)])
      if (io.sockets.sockets.get(id).data.userId === userId) drop(id, 'The host removed you from this room.')
  })

  on('end', () => {
    const room = current()
    if (!room || !isHost()) return
    const id = socket.data.room
    forget(id)
    for (const socketId of [...io.sockets.adapter.rooms.get(id)]) drop(socketId, 'The host closed the room.')
  })

  socket.on('disconnect', () => {
    const { room: id, userId } = socket.data
    const room = rooms.get(id)
    if (!room) return
    const here = members(id)
    socket.to(id).emit('members', here)
    if (!here.some((m) => m.userId === userId)) socket.to(id).emit('left', userId)
    if (!here.length) {
      persist(id)
      expire(id)
    }
  })
})

http.listen(PORT, () => console.log(`Room server on ${PORT}`))
