import type { Ink } from '../note/ink'
import type { PaperStyle } from '../note/paper'
import type { Stroke } from '../drawing/types'
import type { Film } from '../drawing/movie'

export interface Artwork {
  base: Blob | null // paint too old to undo
  back?: Blob | null // the same, for the layer behind
  strokes: Stroke[] // replayed on top, still undoable
  earlier?: Stroke[] // already in base; kept for the time-lapse
  start?: { front?: Blob | null; back?: Blob | null } // paint from before strokes were kept
}

export interface Photo {
  photo?: Blob // painted over
  outline?: Blob // or a coloring page made from it
  width: number // page units
  height: number
}

let db: Promise<IDBDatabase> | null = null
function open() {
  db ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('colorpals', 4)
    request.onupgradeneeded = () => {
      for (const name of ['art', 'photos', 'works', 'frames'])
        if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return db
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>, name = 'art') {
  const tx = (await open()).transaction(name, mode)
  const request = action(tx.objectStore(name))
  return new Promise<T>((resolve, reject) => {
    tx.oncomplete = () => resolve(request.result)
    tx.onabort = () => reject(tx.error)
  })
}

export const loadArtwork = (page: string) => run<Artwork | undefined>('readonly', (s) => s.get(page))
export const saveArtwork = (page: string, art: Artwork) => run('readwrite', (s) => s.put(art, page))
export const savedPages = () => run('readonly', (s) => s.getAllKeys()) as Promise<string[]>
export const loadPhoto = (id: string) => run<Photo | undefined>('readonly', (s) => s.get(id), 'photos')
export const savePhoto = (id: string, photo: Photo) => run('readwrite', (s) => s.put(photo, id), 'photos')
export const deleteArtwork = (page: string) => run('readwrite', (s) => s.delete(page))
export const deletePhoto = async (id: string) => {
  await run('readwrite', (s) => s.delete(id), 'photos')
  await deleteArtwork(id)
}
export const savedPhotos = () => run('readonly', (s) => s.getAllKeys(), 'photos') as Promise<string[]>

export interface Notebook {
  inks: Ink[]
  view: { x: number; y: number; scale: number }
  paper?: PaperStyle
}
export const loadNotebook = () => run<Notebook | undefined>('readonly', (s) => s.get('notebook'))
export const saveNotebook = (notebook: Notebook) => run('readwrite', (s) => s.put(notebook, 'notebook'))

/** A picture kept for the profile, with who made it. */
export interface Work {
  id: string
  at: number
  title: string
  pageId?: string
  image: Blob
  by: string
  with: string[] // others in the room, if painted together
  owner?: string // the account it has been synced to
  frames?: Blob[] // older time-lapses: snapshots, kept on this device only
  film?: Film // the time-lapse as strokes, kept on this device only
}
export const saveWork = (work: Work) => run('readwrite', (s) => s.put(work, work.id), 'works')
export const loadWorks = () => run<Work[]>('readonly', (s) => s.getAll() as IDBRequest<Work[]>, 'works')
export const deleteWork = (id: string) => run('readwrite', (s) => s.delete(id), 'works')
