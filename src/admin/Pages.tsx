import { useState, useSyncExternalStore, type FormEvent } from 'react'
import { changes, PAGES, pagesVersion, refreshPages, watchPages, type Page } from '../pages/pages'
import { toast } from '../ui/feedback'
import { Art } from '../ui/Library'
import { act, card, field, pill } from './AdminScreen'
import { admin } from './api'
import { PhotoLines, type Drawn } from './PhotoLines'

const LEVELS = ['Easy', 'Medium', 'Hard']
const MAX_SIDE = 1400

/** Any picture as a PNG on white, no larger than a page. */
async function prepare(file: File) {
  const url = URL.createObjectURL(file)
  try {
    const picture = new Image()
    picture.src = url
    await picture.decode()
    const w = picture.naturalWidth || MAX_SIDE
    const h = picture.naturalHeight || MAX_SIDE
    const scale = file.type === 'image/svg+xml' ? MAX_SIDE / Math.max(w, h) : Math.min(1, MAX_SIDE / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(w * scale)
    canvas.height = Math.round(h * scale)
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(picture, 0, 0, canvas.width, canvas.height)
    return { image: canvas.toDataURL('image/png').split(',')[1], width: canvas.width, height: canvas.height }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function Pages() {
  useSyncExternalStore(watchPages, pagesVersion)
  const [editing, setEditing] = useState<Page | 'new'>()
  const [category, setCategory] = useState('All')
  const [level, setLevel] = useState('All')
  const [busy, setBusy] = useState(false)
  const [upload, setUpload] = useState<File>()
  const [isPhoto, setIsPhoto] = useState(false)
  const [drawn, setDrawn] = useState<Drawn>()
  const byId = new Map(changes.map((c) => [c.id, c]))
  const categories = [...new Set(PAGES.map((p) => p.category))]
  const shown = PAGES.filter((p) => (category === 'All' || p.category === category) && (level === 'All' || p.level === level))
  const page = editing === 'new' ? undefined : editing
  const change = page && byId.get(page.id)

  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const file = form.get('file') as File | null
    if (!page && isPhoto && !drawn) return toast('Wait for the lines to be drawn.')
    setBusy(true)
    let picture
    try {
      picture = !page && isPhoto ? drawn : file?.size ? await prepare(file) : undefined
    } catch {
      setBusy(false)
      return toast('Could not read that picture.')
    }
    const body = {
      id: page?.id ?? `page-${Date.now().toString(36)}`,
      title: form.get('title'),
      category: form.get('category'),
      level: form.get('level'),
      hidden: form.get('hidden') === 'on',
      ...picture,
    }
    if (await act(() => admin('/pages', 'POST', body), 'Saved')) {
      await refreshPages()
      setEditing(undefined)
    }
    setBusy(false)
  }

  const remove = async (id: string, added: boolean) => {
    const question = added ? 'Delete this page for everyone? This cannot be undone.' : 'Undo all changes to this page?'
    if (!(await act(() => admin('/pages', 'DELETE', { id }), added ? 'Deleted' : 'Restored', question, added ? 'Delete' : 'Restore'))) return
    await refreshPages()
    setEditing(undefined)
  }

  if (editing)
    return (
      <form onSubmit={save} className={`${card} space-y-3`}>
        <h2 className="text-lg font-semibold">{page ? 'Edit page' : 'New page'}</h2>
        {page ? (
          <Art page={page} className="mx-auto w-40" />
        ) : (
          <div className="space-y-2">
            <label className="block text-sm">
              Picture (PNG, JPG or SVG)
              <input name="file" type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp,image/heic,image/heif" required className="mt-1 block w-full" onChange={(e) => setUpload(e.target.files?.[0])} />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={isPhoto} onChange={(e) => { setIsPhoto(e.target.checked); setDrawn(undefined) }} /> It's a photo: draw the border lines
            </label>
            {isPhoto && upload && <PhotoLines file={upload} onDrawn={setDrawn} />}
          </div>
        )}
        <input name="title" aria-label="Title" placeholder="Title" required maxLength={40} defaultValue={page?.title} className={field} />
        <input name="category" aria-label="Category" placeholder="Category (pick one or type a new one)" required maxLength={30} list="categories" defaultValue={page?.category} className={field} />
        <datalist id="categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        <select name="level" aria-label="Difficulty" defaultValue={page?.level ?? 'Easy'} className={field}>
          {LEVELS.map((l) => <option key={l}>{l}</option>)}
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="hidden" defaultChecked={change?.hidden} /> Hide from the home page
        </label>
        <div className="flex flex-wrap gap-2">
          <button className={`${pill} bg-neutral-900 text-white`} disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          <button type="button" className={pill} onClick={() => setEditing(undefined)}>Cancel</button>
          {page && change && (
            <button type="button" className={`${pill} text-red-700`} onClick={() => remove(page.id, !!change.added)}>{change.added ? 'Delete page' : 'Restore original'}</button>
          )}
        </div>
      </form>
    )

  const filter = (label: string, value: string, set: (v: string) => void, options: string[]) => (
    <select aria-label={label} value={value} onChange={(e) => set(e.target.value)} className="h-10 rounded-full bg-white px-4 text-sm">
      <option value="All">{label}: all</option>
      {options.map((o) => <option key={o}>{o}</option>)}
    </select>
  )

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button className={`${pill} bg-neutral-900 text-white`} onClick={() => { setUpload(undefined); setIsPhoto(false); setDrawn(undefined); setEditing('new') }}>+ Add page</button>
        {filter('Category', category, setCategory, categories)}
        {filter('Difficulty', level, setLevel, LEVELS)}
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {shown.map((p) => (
          <button key={p.id} className={`rounded-2xl bg-white p-3 text-left shadow-sm ${byId.get(p.id)?.hidden ? 'opacity-50' : ''}`} onClick={() => setEditing(p)}>
            <Art page={p} className="w-full" />
            <span className="mt-2 block truncate font-medium">{p.title}</span>
            <span className="text-sm text-neutral-500">{p.category} · {p.level}{byId.get(p.id)?.hidden ? ' · hidden' : ''}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
