import { useEffect, useState, useSyncExternalStore } from 'react'
import { savedAccount, watchAccount } from '../account/api'
import type { Work } from '../storage/db'
import { myWorks, removeWork, syncWorks } from '../storage/works'
import { Avatar } from './Avatar'
import { Replay } from './Replay'
import { FilmReplay } from './FilmReplay'
import { Icon } from './Icons'
import { ask, toast } from './feedback'

type Post = Work & { url: string }
const day = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
const credit = (post: Work) => `by ${post.by}${post.with.length ? ` with ${post.with.join(', ')}` : ''}`

/** Your finished pictures as a grid of squares; tap one to see its details. */
export function Gallery({ onOpen, onLoad }: { onOpen: (id: string) => void; onLoad: (works: Work[]) => void }) {
  const [posts, setPosts] = useState<Post[]>([])
  const [open, setOpen] = useState<Post>()
  const [replay, setReplay] = useState<Blob[]>()
  const [film, setFilm] = useState<Work>()

  const [round, setRound] = useState(0) // reload after syncing or signing in
  const account = useSyncExternalStore(watchAccount, () => savedAccount()?.id ?? '')

  useEffect(() => {
    syncWorks().then(() => setRound((n) => n + 1), () => account && toast('Could not sync your gallery. Showing this device.'))
  }, [account])

  useEffect(() => {
    let urls: string[] = []
    let stale = false
    myWorks().then((works) => {
      if (stale) return
      const list = works.sort((a, b) => b.at - a.at).map((w) => ({ ...w, url: URL.createObjectURL(w.image) }))
      urls = list.map((p) => p.url)
      setPosts(list)
      setOpen(undefined)
      onLoad(works)
    }, () => toast('Could not read your gallery.'))
    return () => {
      stale = true
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [round, account])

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
    try {
      await removeWork(post)
    } catch {
      return toast('Could not delete. Check your connection.')
    }
    const rest = posts.filter((p) => p.id !== post.id)
    setPosts(rest)
    onLoad(rest)
    setOpen(undefined)
  }

  const button = 'btn btn-soft !px-4'
  return (
    <section className="space-y-3">
      <h2 className="sr-only">Gallery · {posts.length}</h2>
      <p className="text-center text-xs text-neutral-500">{account ? 'Synced to your account.' : 'On this device only. Sign in to see it everywhere.'}</p>
      {posts.length ? (
        <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
          {posts.map((post) => (
            <button key={post.id} aria-label={`${post.title}, ${day(post.at)}`} className="relative aspect-square overflow-hidden rounded-2xl bg-white" onClick={() => setOpen(post)}>
              <img src={post.url} alt="" className="h-full w-full object-cover" />
              {post.with.length > 0 && <span aria-hidden="true" className="absolute right-1.5 top-1.5 rounded-full bg-neutral-900/70 p-1 text-white"><Icon name="people" className="h-3.5 w-3.5" /></span>}
            </button>
          ))}
        </div>
      ) : (
        <p className="card p-8 text-center text-sm text-neutral-500">Finish a painting and tap Done to show it here.</p>
      )}
      {replay && <Replay frames={replay} onClose={() => setReplay(undefined)} />}
      {film?.film && <FilmReplay film={film.film} credit={film} onClose={() => setFilm(undefined)} />}
      {open && (
        <div role="dialog" aria-modal="true" aria-label={open.title} className="fixed inset-0 z-30 flex items-center justify-center bg-neutral-900/70 p-3 backdrop-blur-sm" onClick={() => setOpen(undefined)}>
          <article className="sheet flex max-h-full w-full max-w-md flex-col overflow-hidden rounded-3xl bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
            <header className="flex items-center gap-3 p-3">
              <Avatar className="h-10 w-10" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{open.by}</p>
                <p className="truncate text-xs text-neutral-500">{day(open.at)}</p>
              </div>
              <button aria-label="Close" className={button} onClick={() => setOpen(undefined)}><Icon name="close" className="h-4 w-4" /></button>
            </header>
            <img src={open.url} alt={open.title} className="min-h-0 w-full object-contain" />
            <div className="space-y-3 p-3">
              <p className="text-sm">
                <span className="font-semibold">{open.title}</span> · coloured by {open.by}
                {open.with.length > 0 && ` together with ${open.with.join(', ')}`}
              </p>
              <div className="flex flex-wrap gap-2">
                <button className={`btn btn-primary flex-1`} onClick={() => share(open)}>Share or download</button>
                {open.film && <button className={button} onClick={() => setFilm(open)}>Replay</button>}
                {!open.film && open.frames && open.frames.length > 1 && (
                  <button className={button} onClick={() => setReplay(open.frames)}>Replay</button>
                )}
                {open.pageId && !open.id.startsWith('room:') && (
                  <button className={button} onClick={() => onOpen(open.pageId!)}>Paint</button>
                )}
                <button className={`${button} text-red-600`} onClick={() => remove(open)}>Delete</button>
              </div>
            </div>
          </article>
        </div>
      )}
    </section>
  )
}
