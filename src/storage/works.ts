import { savedAccount } from '../account/api'
import { PAGES } from '../pages/pages'
import { saveWork } from './db'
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

export async function keepWork(picture: Blob, pageId: string, room?: { id: string; me: string; others: string[] }) {
  const image = await createImageBitmap(picture)
  const k = Math.min(1, SIDE / Math.max(image.width, image.height))
  const small = canvasOf(image.width * k, image.height * k)
  small.getContext('2d')!.drawImage(image, 0, 0, small.width, small.height)
  image.close()
  await saveWork({
    id: room ? `room:${room.id}` : workId(pageId),
    at: Date.now(),
    title: PAGES.find((p) => p.id === pageId)?.title ?? 'Photo',
    image: await toBlob(small, 'image/jpeg'),
    by: room?.me ?? artistName(),
    with: room?.others ?? [],
  })
}
