import { io } from 'socket.io-client'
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

const server = () => io(import.meta.env.VITE_SERVER_URL ?? '/')

export function createRoom(pageId: string, picture?: Picture) {
  const socket = server()
  return new Promise<string>((resolve, reject) => {
    socket.timeout(30000).emit('create', { pageId, picture, key: userKey() }, (failed: Error | null, reply?: { room?: string; error?: string }) => {
      socket.disconnect()
      if (reply?.room) resolve(reply.room)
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

export function createSession(room: string, name: string) {
  const socket = server()
  const key = userKey()
  let handlers: RoomHandlers | null = null
  let notes: NoteHandlers | null = null
  let joined = false
  let status: Status = { online: false, people: [], error: '', me: '', host: false, locked: false, gone: '' }
  let listener = (_: Status) => {}
  const update = (change: Partial<Status>) => listener((status = { ...status, ...change }))

  const join = () => {
    if (!(handlers || notes) || !socket.connected) return
    socket.emit('join', { room, name, key }, (reply: { userId: string; strokes: Stroke[]; host: boolean; locked: boolean; paper?: PaperStyle; error?: string }) => {
      if (reply.error) return update({ gone: reply.error })
      joined = true
      update({ online: true, error: '', me: reply.userId, host: reply.host, locked: reply.locked })
      handlers?.reset(reply.strokes, reply.userId)
      notes?.reset(reply.strokes as unknown as Ink[], reply.userId, reply.paper)
    })
  }
  socket.on('connect', join) // also after every reconnect
  socket.on('disconnect', () => {
    joined = false
    update({ online: false })
  })
  socket.on('members', (people: Person[]) => update({ people }))
  socket.on('locked', (locked: boolean) => update({ locked }))
  socket.on('gone', (gone: string) => update({ gone }))
  socket.on('stroke', (stroke: Stroke) => handlers?.receive(stroke))
  socket.on('removed', (id: string) => handlers?.remove(id))
  socket.on('live', (message) => {
    handlers?.live(message)
    notes?.live(message)
  })
  socket.on('ink', (ink: Ink) => notes?.add(ink))
  socket.on('unink', (id: number) => notes?.remove(id))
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
      new Promise<{ pageId: string; picture?: Picture }>((resolve, reject) => {
        socket.timeout(30000).emit('peek', { room }, (failed: Error | null, reply?: { pageId?: string; picture?: Picture; error?: string }) => {
          if (reply?.pageId) resolve({ pageId: reply.pageId, picture: reply.picture })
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
    addInk: (ink: Ink) => send('ink', ink),
    removeInk: (id: number) => send('unink', { id }),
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
    close: () => void socket.disconnect(),
  }
}

export type Session = ReturnType<typeof createSession>
