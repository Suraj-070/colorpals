import { useEffect, useState } from 'react'
import { deleteWork, loadWorks, type Work } from '../storage/db'
import { Avatar } from './Avatar'
import { ask, toast } from './feedback'

type Post = Work & { url: string }
const day = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
const credit = (post: Work) => `by ${post.by}${post.with.length ? ` with ${post.with.join(', ')}` : ''}`

/** Your finished pictures as a grid of squares; tap one to see its details. */
export function Gallery() {
  const [posts, setPosts] = useState<Post[]>([])
  const [open, setOpen] = useState<Post>()

  useEffect(() => {
    let urls: string[] = []
    let stale = false
    // A moment's wait, so the painting just left has been saved.
    const timer = setTimeout(() => {
      loadWorks().then((works) => {
        if (stale) return
        const list = works.sort((a, b) => b.at - a.at).map((w) => ({ ...w, url: URL.createObjectURL(w.image) }))
        urls = list.map((p) => p.url)
        setPosts(list)
      }, () => toast('Could not read your gallery.'))
    }, 300)
    return () => {
      stale = true
      clearTimeout(timer)
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [])

  const share = async (post: Post) => {
    const file = new File([post.image], `colorpals-${post.title}.jpg`, { type: 'image/jpeg' })
    if (navigator.canShare?.({ files: [file] })) {
      try {
        return await navigator.share({ files: [file], text: `${post.title} ${credit(post)}` })
      } catch (error) {
        if ((error as Error).name === 'AbortError') return
      }
    }
    const link = document.createElement('a')
    link.href = post.url
    link.download = file.name
    link.click()
  }

  const remove = async (post: Post) => {
    if (!(await ask('Delete this from your gallery?', 'Delete'))) return
    await deleteWork(post.id)
    setPosts((list) => list.filter((p) => p.id !== post.id))
    setOpen(undefined)
  }

  const button = 'h-11 rounded-full bg-neutral-100 px-5 text-sm font-medium'
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Gallery · {posts.length}</h2>
      {posts.length ? (
        <div className="grid grid-cols-3 gap-0.5 overflow-hidden rounded-2xl sm:gap-1">
          {posts.map((post) => (
            <button key={post.id} aria-label={`${post.title}, ${day(post.at)}`} className="relative aspect-square bg-white" onClick={() => setOpen(post)}>
              <img src={post.url} alt="" loading="lazy" className="h-full w-full object-cover" />
              {post.with.length > 0 && <span aria-hidden="true" className="absolute right-1 top-1 rounded-full bg-black/60 px-1.5 py-0.5 text-xs text-white">👥</span>}
            </button>
          ))}
        </div>
      ) : (
        <p className="rounded-3xl bg-white p-5 text-sm text-neutral-500">Colour a page and it appears here when you leave it.</p>
      )}
      {open && (
        <div role="dialog" aria-modal="true" aria-label={open.title} className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-3" onClick={() => setOpen(undefined)}>
          <article className="flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white" onClick={(e) => e.stopPropagation()}>
            <header className="flex items-center gap-3 p-3">
              <Avatar className="h-10 w-10" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{open.by}</p>
                <p className="truncate text-xs text-neutral-500">{day(open.at)}</p>
              </div>
              <button aria-label="Close" className={button} onClick={() => setOpen(undefined)}>✕</button>
            </header>
            <img src={open.url} alt={open.title} className="min-h-0 w-full object-contain" />
            <div className="space-y-3 p-3">
              <p className="text-sm">
                <span className="font-semibold">{open.title}</span> · coloured by {open.by}
                {open.with.length > 0 && ` together with ${open.with.join(', ')}`}
              </p>
              <div className="flex gap-2">
                <button className={`${button} flex-1 !bg-neutral-900 text-white`} onClick={() => share(open)}>Share or download</button>
                <button className={`${button} text-red-600`} onClick={() => remove(open)}>Delete</button>
              </div>
            </div>
          </article>
        </div>
      )}
    </section>
  )
}
