import { call, savedAccount } from '../account/api'
import { PAGES } from '../pages/pages'
import { deleteWork, loadWorks, saveWork, type Work } from './db'
import { canvasOf, toBlob } from './photo'

const SIDE = 1080

// A page keeps one entry until it is cleared; the next painting on it is a new one.
const workKey = (page: string) => `colorpals.work.${page}`
export function newWork(page: string) {
  try {
    localStorage.removeItem(workKey(page))
  } catch {
    // private mode
  }
}
function workId(page: string) {
  const fresh = `${page}:${Date.now()}`
  try {
    const id = localStorage.getItem(workKey(page)) ?? fresh
    localStorage.setItem(workKey(page), id)
    return id
  } catch {
    return page
  }
}

/** Whether this is the finished version of the painting now on its page. */
export function isFinished(work: Work) {
  try {
    return !!work.pageId && localStorage.getItem(workKey(work.pageId)) === work.id
  } catch {
    return false
  }
}

export function artistName() {
  const account = savedAccount()
  let nickname = null
  try {
    nickname = localStorage.getItem('colorpals.nickname')
  } catch {
    // private mode
  }
  return account?.name ?? nickname ?? account?.id.split('@')[0] ?? 'You'
}

export async function keepWork(picture: Blob, pageId: string, room?: { id: string; me: string; others: string[] }, film?: Work['film']) {
  const image = await createImageBitmap(picture)
  const k = Math.min(1, SIDE / Math.max(image.width, image.height))
  const small = canvasOf(image.width * k, image.height * k)
  small.getContext('2d')!.drawImage(image, 0, 0, small.width, small.height)
  image.close()
  await saveWork({
    id: room ? `room:${room.id}` : workId(pageId),
    at: Date.now(),
    pageId,
    title: PAGES.find((p) => p.id === pageId)?.title ?? 'Photo',
    image: await toBlob(small, 'image/jpeg'),
    by: room?.me ?? artistName(),
    with: room?.others ?? [],
    film,
  })
  syncWorks().catch(() => {}) // offline: it goes up next time
}

/** The pictures to show: this account's, and ones not yet tied to any account. */
export async function myWorks() {
  const me = savedAccount()?.id
  return (await loadWorks()).filter((w) => !w.owner || w.owner === me)
}

const base64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve((reader.result as string).split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

async function sync() {
  const account = savedAccount()
  if (!account) return
  const { id: me, token } = account
  const remote = new Map((await call<Omit<Work, 'image'>[]>('/works', 'GET', undefined, token)).map((w) => [w.id, w]))
  const local = new Map((await loadWorks()).map((w) => [w.id, w]))
  for (const work of local.values()) {
    if (work.owner && work.owner !== me) continue
    const there = remote.get(work.id)
    if (work.owner && !there) {
      await deleteWork(work.id) // deleted on another device
    } else if (!there || work.at > there.at) {
      const { image, frames, film, owner, ...fields } = work
      await call('/works', 'PUT', { ...fields, image: await base64(image) }, token)
      await saveWork({ ...work, owner: me })
    } else if (!work.owner) await saveWork({ ...work, owner: me })
  }
  for (const there of remote.values()) {
    const mine = local.get(there.id)
    if (mine && mine.at >= there.at) continue
    const { image } = await call<{ image: string }>(`/works/image?id=${encodeURIComponent(there.id)}`, 'GET', undefined, token)
    const bytes = Uint8Array.from(atob(image), (c) => c.charCodeAt(0))
    await saveWork({ ...there, image: new Blob([bytes], { type: 'image/jpeg' }), owner: me })
  }
}
// One at a time, so two screens cannot upload over each other.
let syncing = Promise.resolve()
export const syncWorks = () => (syncing = syncing.catch(() => {}).then(sync))

/** Removes it here and, if it was synced, from the account too. */
export async function removeWork(work: Work) {
  const account = savedAccount()
  if (work.owner && account?.id === work.owner) await call('/works', 'DELETE', { id: work.id }, account.token)
  await deleteWork(work.id)
}
