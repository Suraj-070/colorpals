import { io } from 'socket.io-client'
import { toast } from '../ui/feedback'
import type { Point, Stroke } from '../drawing/types'
import type { Ink } from '../note/ink'
import type { PaperStyle } from '../note/paper'

/** An uploaded photo as it travels to and from the server. */
export interface Picture {
  photo?: ArrayBuffer
  outline?: ArrayBuffer
  width: number
  height: number
}

export interface LiveMessage {
  stroke?: Omit<Stroke, 'points'>
  from?: number // index of the first point sent
  points?: Point[]
  cursor?: [number, number]
  view?: [x: number, y: number, zoom: number] // for friends who follow
  cancel?: boolean
}

export interface RoomHandlers {
  reset: (strokes: Stroke[], userId: string) => void
  receive: (stroke: Stroke) => void
  remove: (id: string) => void
  live: (message: LiveMessage & { userId: string; name: string }) => void
  left: (userId: string) => void
}

/** Someone's line while they are still writing it. */
export interface InkLive {
  stroke?: Omit<Ink, 'points'>
  from?: number
  points?: Ink['points']
  cursor?: [number, number]
  cancel?: boolean
}

export interface NoteHandlers {
  reset: (inks: Ink[], userId: string, paper?: PaperStyle) => void
  add: (ink: Ink) => void
  remove: (id: number) => void
  paper: (paper: PaperStyle) => void
  live: (message: InkLive & { userId: string; name: string }) => void
  left: (userId: string) => void
}

export interface Person {
  userId: string
  name: string
  host: boolean
}

export interface Status {
  online: boolean
  people: Person[]
  error: string
  me: string
  host: boolean
  locked: boolean
  gone: string // why we are out of the room for good
}

const server = () => io(import.meta.env.VITE_SERVER_URL ?? '/', { reconnectionDelayMax: 2000 })
const hostKey = (room: string) => `colorpals.host.${room}`

export function createRoom(pageId: string, picture?: Picture, art?: { paint?: ArrayBuffer; back?: ArrayBuffer; strokes: Stroke[]; inks?: Ink[]; paper?: PaperStyle }) {
  const socket = server()
  return new Promise<string>((resolve, reject) => {
    const key = userKey()
    socket.timeout(30000).emit('create', { pageId, picture, art, key }, (failed: Error | null, reply?: { room?: string; error?: string }) => {
      socket.disconnect()
      if (reply?.room) {
        try {
          localStorage.setItem(hostKey(reply.room), key) // still the host after closing the app
        } catch {
          // private mode: host until this tab closes
        }
        resolve(reply.room)
      }
      else reject(new Error(reply?.error ?? 'Cannot reach the room server.'))
    })
  })
}

// One key per tab: kept across refresh, so undo still knows your strokes.
function userKey() {
  const make = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(36)).join('')
  try {
    const key = sessionStorage.getItem('colorpals.key') ?? make()
    sessionStorage.setItem('colorpals.key', key)
    return key
  } catch {
    return make()
  }
}

export interface Reaction {
  name: string
  emoji: string
}

export function createSession(room: string, name: string) {
  const socket = server()
  let key = userKey()
  try {
    key = localStorage.getItem(hostKey(room)) ?? key
  } catch {
    // private mode: the tab's own key
  }
  // Writing the server has not confirmed yet: sent again after a reconnect.
  const unsent = new Map<number, Ink>()
  const unremoved = new Set<number>() // erased while the line was down
  let handlers: RoomHandlers | null = null
  let notes: NoteHandlers | null = null
  let joined = false
  let status: Status = { online: false, people: [], error: '', me: '', host: false, locked: false, gone: '' }
  let listener = (_: Status) => {}
  const update = (change: Partial<Status>) => listener((status = { ...status, ...change }))

  type Joined = { userId: string; strokes: Stroke[]; host: boolean; locked: boolean; paper?: PaperStyle; error?: string }
  const reconnect = () => {
    if (status.gone) return
    joined = false
    update({ online: false })
    socket.disconnect().connect() // at once, without waiting for the next retry
  }
  let tries = 0
  const join = () => {
    if (!(handlers || notes) || !socket.connected) return
    const attempt = ++tries
    socket.timeout(20000).emit('join', { room, name, key }, (failed: Error | null, reply?: Joined) => {
      if (attempt !== tries) return // a newer join is on its way
      // No answer means the line is dead, even if it still looks open.
      if (failed || !reply) return void (socket.connected && reconnect())
      if (reply.error) return update({ gone: reply.error })
      joined = true
      update({ online: true, error: '', me: reply.userId, host: reply.host, locked: reply.locked })
      handlers?.reset(reply.strokes, reply.userId)
      if (!notes) return
      const inks = reply.strokes as unknown as Ink[]
      for (const ink of inks) unsent.delete(ink.id)
      const waiting = [...unsent.values()]
      const kept = inks.filter((ink) => !unremoved.has(ink.id))
      for (const id of unremoved) socket.emit('unink', { id })
      unremoved.clear()
      notes.reset([...kept, ...waiting.map((ink) => ({ ...ink, userId: reply.userId }))], reply.userId, reply.paper)
      for (const ink of waiting) socket.emit('ink', ink)
    })
  }
  socket.on('connect', join) // also after every reconnect
  socket.on('disconnect', (reason) => {
    joined = false
    update({ online: false })
    // Socket.IO does not retry by itself when the server hung up.
    if (reason === 'io server disconnect') setTimeout(() => !status.gone && socket.connect(), 1000)
  })
  // Phones pause the connection while another app is open, such as when sending the invite.
  const wake = () => {
    if (document.visibilityState !== 'visible' || status.gone) return
    if (socket.connected) join() // checks the line and fetches anything missed
    else reconnect()
  }
  document.addEventListener('visibilitychange', wake)
  window.addEventListener('online', wake)
  window.addEventListener('pageshow', wake)
  socket.on('members', (people: Person[]) => update({ people }))
  socket.on('locked', (locked: boolean) => update({ locked }))
  socket.on('gone', (gone: string) => update({ gone }))
  socket.on('stroke', (stroke: Stroke) => handlers?.receive(stroke))
  socket.on('removed', (id: string) => handlers?.remove(id))
  socket.on('live', (message) => {
    handlers?.live(message)
    notes?.live(message)
  })
  socket.on('ink', (ink: Ink) => {
    unsent.delete(ink.id)
    notes?.add(ink)
  })
  socket.on('unink', (id: number) => {
    unsent.delete(id)
    notes?.remove(id)
  })
  socket.on('notice', (text: string) => toast(text))
  let reaction: ((r: Reaction) => void) | null = null
  socket.on('react', (r: Reaction) => reaction?.(r))
  socket.on('paper', (paper: PaperStyle) => notes?.paper(paper))
  socket.on('left', (userId: string) => {
    handlers?.left(userId)
    notes?.left(userId)
  })

  const send = (event: string, data?: unknown) => {
    if (joined) socket.emit(event, data)
  }

  return {
    peek: () =>
      new Promise<{ pageId: string; picture?: Picture; paint?: ArrayBuffer; back?: ArrayBuffer }>((resolve, reject) => {
        socket.timeout(30000).emit('peek', { room }, (failed: Error | null, reply?: { pageId?: string; picture?: Picture; paint?: ArrayBuffer; back?: ArrayBuffer; error?: string }) => {
          if (reply?.pageId) resolve({ pageId: reply.pageId, picture: reply.picture, paint: reply.paint, back: reply.back })
          else reject(new Error(reply?.error ?? 'Cannot reach the room server.'))
        })
      }),
    attach: (next: RoomHandlers) => {
      handlers = next
      join()
    },
    detach: () => {
      handlers = null
      notes = null
    },
    attachNotes: (next: NoteHandlers) => {
      notes = next
      join()
    },
    id: room,
    reconnect,
    react: (emoji: string) => send('react', { emoji }),
    onReact: (listener: (r: Reaction) => void) => {
      reaction = listener
      return () => void (reaction = null)
    },
    addInk: (ink: Ink) => {
      unsent.set(ink.id, ink)
      unremoved.delete(ink.id)
      send('ink', ink)
    },
    removeInk: (id: number) => {
      unsent.delete(id)
      if (!joined) unremoved.add(id)
      send('unink', { id })
    },
    setPaper: (paper: PaperStyle) => send('paper', { paper }),
    liveInk: (message: InkLive) => send('live', message),
    watch: (fn: (status: Status) => void) => {
      listener = fn
      fn(status)
    },
    commit: (stroke: Stroke) => send('stroke', stroke),
    undo: () => send('undo'),
    lock: (locked: boolean) => send('lock', { locked }),
    kick: (userId: string) => send('kick', { userId }),
    end: () => send('end'),
    live: (message: LiveMessage) => send('live', message),
    close: () => {
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      window.removeEventListener('pageshow', wake)
      socket.disconnect()
    },
  }
}

export type Session = ReturnType<typeof createSession>
