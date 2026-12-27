import { useEffect, useRef, useState } from 'react'
import type { Sheet } from '../pages/pages'
import { Presence, Reactions, RoomPanel } from '../room/RoomPanel'
import { TEXTURES, type Texture } from '../drawing/texture'
import type { Session, Status } from '../room/session'
import { ColorBar } from '../ui/ColorBar'
import { ask, Spinner, toast } from '../ui/feedback'
import { Icon } from '../ui/Icons'
import { PALETTES } from '../ui/palettes'
import { ToolCursor, type CursorHandle } from '../ui/ToolCursor'
import { Sliders } from '../ui/Sliders'
import type { Mode } from '../ui/Start'
import { ModeMenu } from '../ui/ModeMenu'
import { MoreMenu } from '../ui/MoreMenu'
import { VersionPicker } from '../ui/VersionPicker'
import { hasVersions, VERSIONS, type Versioned } from '../drawing/versions'
import { ToolDrawer, toolsFor } from '../ui/ToolDrawer'
import { ToolExtras } from '../ui/ToolExtras'
import { createEngine, type Engine, type Options } from './engine'
import { artistName, keepWork, newWork } from '../storage/works'
import { loadFrames, saveFrames } from '../storage/db'
import { Replay } from '../ui/Replay'
import { MyBrushes } from '../ui/MyBrushes'
import { Reference } from '../ui/Reference'

function useStored(key: string) {
  const [value, setValue] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? '[]')
    } catch {
      return []
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value))
    } catch {
      // private mode: keep it for this visit only
    }
  }, [key, value])
  return [value, setValue] as const
}

interface Props {
  page: Sheet
  mode: Mode
  onBack: () => void
  onMode: (mode: Mode) => void
  room?: Session
  onShare?: () => void
}

// Shown once, the first time someone opens a page.
function showTip() {
  try {
    if (localStorage.getItem('colorpals.tip')) return
    localStorage.setItem('colorpals.tip', '1')
  } catch {
    return
  }
  toast(window.matchMedia('(pointer: coarse)').matches ? 'Tip: pinch with two fingers to zoom' : 'Tip: Ctrl + scroll zooms, Ctrl + Z undoes')
}

export function PaintCanvas({ page, mode, onBack, onMode, room, onShare }: Props) {
  const paint = useRef<HTMLCanvasElement>(null)
  const live = useRef<HTMLCanvasElement>(null)
  const lines = useRef<HTMLCanvasElement>(null)
  const others = useRef<HTMLCanvasElement>(null)
  const engine = useRef<Engine | null>(null)
  const cursor = useRef<CursorHandle>(null)
  const [status, setStatus] = useState<Status>()
  useEffect(() => room?.watch(setStatus), [room])
  // Everyone who has been in the room with you, for the credit on the saved picture.
  const company = useRef({ me: '', others: new Map<string, string>() })
  useEffect(() => {
    for (const person of status?.people ?? []) {
      if (person.userId === status!.me) company.current.me = person.name
      else company.current.others.set(person.userId, person.name)
    }
  }, [status])
  const [panel, setPanel] = useState(false)
  // A new room opens on its invite.
  const invited = useRef(false)
  useEffect(() => {
    if (invited.current || !status?.online || !status.host || status.people.length !== 1) return
    invited.current = true
    setPanel(true)
  }, [status])
  const locked = !!status && (!!status.gone || (status.locked && !status.host))
  const [options, setOptions] = useState({ tool: 'crayon' as Options['tool'], color: PALETTES.Basics[4], inside: true, opacity: 1, smoothing: 0.5, color2: PALETTES.Basics[6], shape: 'star', angle: 0 })
  const [second, setSecond] = useState(false) // which gradient colour the palette sets
  const [sizes, setSizes] = useState(() => {
    const k = page.paths.length || page.image ? 1 : 0.5 // photos have finer detail than drawn pages
    return { brush: 36 * k, crayon: 44 * k, marker: 40 * k, pencil: 14 * k, eraser: 48 * k, fill: 0, eyedropper: 0, glitter: 44 * k, neon: 16 * k, airbrush: 90 * k, watercolor: 60 * k, pattern: 40 * k, gradient: 0, sticker: 140 * k, shade: 70 * k, light: 60 * k, metallic: 30 * k, holo: 40 * k, smudge: 56 * k }
  })
  const lastTool = useRef<Options['tool']>('crayon')
  const [history, setHistory] = useState({ undo: false, redo: false })
  const [recent, setRecent] = useStored('colorpals.recent')
  const [favorites, setFavorites] = useStored('colorpals.favorites')
  const easy = mode === 'easy'
  const tool = toolsFor(easy, mode === 'pro').includes(options.tool) ? options.tool : 'crayon'
  const blending = tool === 'gradient' && second
  if (tool !== 'eyedropper') lastTool.current = tool
  const pro = mode === 'pro'
  // Each pencil and brush choice is remembered.
  const [picked, setPicked] = useState<Partial<Record<Versioned, string>>>(() => {
    try {
      return JSON.parse(localStorage.getItem('colorpals.versions') ?? '{}')
    } catch {
      return {}
    }
  })
  const [versionsOpen, setVersionsOpen] = useState(false)
  const [adjust, setAdjust] = useState(false) // phones: the sliders are showing
  const chooseVersion = (tool: Versioned, id: string) => {
    const next = { ...picked, [tool]: id }
    setPicked(next)
    setVersionsOpen(false)
    try {
      localStorage.setItem('colorpals.versions', JSON.stringify(next))
    } catch {
      // private mode: keep it for this visit only
    }
  }
  const variantOf = (name: Options['tool']) => {
    if (!pro || !hasVersions(name)) return undefined
    return VERSIONS[name].slice(1).find((v) => v.id === picked[name])?.id // the first one is the normal tool
  }
  const [mirror, setMirror] = useState(0)
  const [back, setBack] = useState(false) // Pro: painting on the layer behind
  const [followed, setFollowed] = useState<string>() // userId
  const [replay, setReplay] = useState<Blob[]>()
  const frames = useRef<Blob[]>([])
  const [lock, setLock] = useState(false) // only change the colour a stroke starts on
  const [brushes, setBrushes] = useState(false)
  const [reference, setReference] = useState<string>() // object URL of the pinned picture
  const referenceInput = useRef<HTMLInputElement>(null)
  useEffect(() => () => void (reference && URL.revokeObjectURL(reference)), [reference])
  const [paper, setPaper] = useState<Texture>(() => {
    try {
      const saved = localStorage.getItem('colorpals.paper')
      return saved && saved in TEXTURES ? (saved as Texture) : 'white'
    } catch {
      return 'white'
    }
  })
  const nextPaper = () => {
    const names = Object.keys(TEXTURES) as Texture[]
    const next = names[(names.indexOf(paper) + 1) % names.length]
    setPaper(next)
    try {
      localStorage.setItem('colorpals.paper', next)
    } catch {
      // private mode: keep it for this visit only
    }
  }
  const optionsRef = useRef<Options>({ ...options, size: sizes[options.tool] })
  optionsRef.current = { ...options, variant: variantOf(tool), tool, size: sizes[tool], opacity: easy ? 1 : options.opacity, smoothing: easy ? 0.5 : options.smoothing, inside: easy || options.inside, mirror: pro ? mirror : 0, snap: pro, rotate: !easy, lock: !easy && lock, back: pro && back, locked }

  const [ready, setReady] = useState(false)
  const [preview, setPreview] = useState<number>() // on-screen brush width, while the size is changing
  useEffect(() => {
    if (preview === undefined) return
    const timer = setTimeout(() => setPreview(undefined), 900)
    return () => clearTimeout(timer)
  }, [preview])
  useEffect(() => {
    if (ready) engine.current?.setPaper(pro ? paper : 'white')
  }, [paper, pro, ready])

  useEffect(() => {
    setHistory({ undo: false, redo: false })
    setReady(false)
    engine.current = createEngine(paint.current!, live.current!, lines.current!, page, optionsRef, (state, painted) => {
      setHistory(state)
      if (painted) setRecent((list) => [painted, ...list.filter((c) => c !== painted)].slice(0, 12))
    }, (color) => setOptions((o) => ({ ...o, color, tool: lastTool.current === 'eraser' ? 'crayon' : lastTool.current })), room && { session: room, canvas: others.current! }, () => {
      setReady(true)
      showTip()
    })
    // Snapshots for the replay: at most one each second or so, thinned when there are many.
    const made = engine.current
    frames.current = []
    let timer = 0
    let gone = false
    const before = room ? Promise.resolve(undefined) : loadFrames(page.id).catch(() => undefined)
    before.then((saved) => (frames.current = [...(saved ?? []), ...frames.current]))
    const capture = async () => {
      timer = 0
      const frame = await made.snapshot()
      if (!frame || gone) return
      let list = [...frames.current, frame]
      if (list.length > 120) list = list.filter((_, i) => i % 2 === 0 || i === list.length - 1)
      frames.current = list
      if (!room) saveFrames(page.id, list).catch(() => {})
    }
    made.watch(() => (timer ||= window.setTimeout(capture, 900)), () => setFollowed(undefined))
    return () => {
      gone = true
      clearTimeout(timer)
      made.destroy()
    }
  }, [page, setRecent, room])

  // Phones get the share sheet (save to Photos); elsewhere it downloads.
  const exportPicture = async () => {
    const blob = await engine.current?.exportPNG()
    if (!blob) return toast('Could not save the picture.')
    const file = new File([blob], `colorpals-${page.id}.png`, { type: 'image/png' })
    if (window.matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try {
        return await navigator.share({ files: [file] })
      } catch (error) {
        if ((error as Error).name === 'AbortError') return
      }
    }
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = file.name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    toast('Picture saved to your downloads')
  }

  const clearPage = async () => {
    if (!(await ask('Clear the whole page? You can undo this.', 'Clear'))) return
    // The next painting on this page is a new one; a finished one stays in the gallery.
    newWork(page.id)
    frames.current = []
    saveFrames(page.id, []).catch(() => {})
    engine.current?.clear()
  }

  // Only finished pictures go to the gallery.
  const finish = async () => {
    const made = engine.current
    if (!made?.hasPaint()) return toast('Paint something first.')
    try {
      const picture = await made.exportPNG()
      if (!picture) throw new Error('No picture')
      const names = room && { id: room.id, me: company.current.me || artistName(), others: [...company.current.others.values()] }
      const last = await made.snapshot()
      await keepWork(picture, page.id, names, last ? [...frames.current, last] : frames.current)
      toast('Finished! Added to your gallery.')
    } catch {
      toast('Could not add it to your gallery.')
    }
  }

  // Ctrl/Cmd + Z undoes, with Shift (or Ctrl + Y) redoes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase()
      if (!(e.ctrlKey || e.metaKey) || (key !== 'z' && key !== 'y') || locked || document.querySelector('[aria-modal]')) return
      e.preventDefault()
      if (key === 'y' || e.shiftKey) engine.current?.redo()
      else engine.current?.undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [locked])

  const set = (change: Partial<Options>) => setOptions((o) => ({ ...o, ...change }))
  const button = `flex shrink-0 flex-col items-center justify-center gap-0.5 rounded-2xl bg-neutral-100 px-1 text-[0.625rem] font-medium leading-none disabled:opacity-35 ${easy ? 'h-13 min-w-11 max-[359px]:min-w-10' : 'h-11 min-w-10'}`
  const icon = easy ? 'h-6 w-6' : 'h-5 w-5'
  const more = [
    ...(pro ? [{ label: `Paper: ${TEXTURES[paper]}`, icon: <Icon name="lines" />, onClick: nextPaper }] : []),
    { label: 'Time-lapse replay', icon: <Icon name="redo" />, onClick: () => (frames.current.length > 1 ? setReplay([...frames.current]) : toast('Paint a few strokes first.')) },
    ...(!easy
      ? [
          { label: 'Reference picture', icon: <Icon name="lines" />, onClick: () => referenceInput.current?.click() },
          { label: 'Turn page', icon: <Icon name="redo" />, onClick: () => engine.current?.turnPage() },
          { label: 'Straighten page', icon: <Icon name="undo" />, onClick: () => engine.current?.straighten() },
        ]
      : []),
    ...(!room ? [{ label: 'Clear page', icon: <Icon name="clear" />, onClick: clearPage }] : []),
    ...(!room && onShare ? [{ label: 'Paint together', icon: <Icon name="share" />, onClick: onShare }] : []),
  ]
  const item = (name: Parameters<typeof Icon>[0]['name'], label: string) => (
    <>
      <Icon name={name} className={icon} />
      {label}
    </>
  )

  return (
    <main className="fixed inset-0 flex flex-col bg-neutral-200 side:grid side:grid-cols-[minmax(0,1fr)_20rem] side:grid-rows-[auto_minmax(0,1fr)]">
      <header className="flex items-center justify-between gap-1 overflow-x-auto bg-white px-2 pb-1.5 pt-[max(0.375rem,env(safe-area-inset-top))] side:col-span-2">
        <div className="flex gap-0.5 sm:gap-1">
          <button className={button} title="Back to pages" onClick={onBack}>{item('back', 'Pages')}</button>
          <button className={button} title="Undo (Ctrl + Z)" disabled={!history.undo || locked} onClick={() => engine.current?.undo()}>{item('undo', 'Undo')}</button>
          <button className={button} title="Redo (Ctrl + Y)" disabled={!history.redo || locked} onClick={() => engine.current?.redo()}>{item('redo', 'Redo')}</button>
          <button className={button} title="Save picture" disabled={!ready} onClick={exportPicture}>{item('save', 'Save')}</button>
          <button className={`${button} !bg-emerald-600 text-white`} title="Finished: add to your gallery" disabled={!ready} onClick={finish}>
            <span aria-hidden="true" className="text-base">✓</span>
            Done
          </button>
          {room && (
            <button className={button} title="Room" onClick={() => setPanel((open) => !open)}>
              {item('share', `Room ${status?.people.length ?? 0}`)}
            </button>
          )}
          {more.length > 0 && (
            <MoreMenu items={more} className={button}>
              {item('more', 'More')}
            </MoreMenu>
          )}
        </div>
        <div className="flex gap-0.5 sm:gap-1">
          {!easy && (
            <button className={`${button} ${options.inside ? '!bg-neutral-900 text-white' : ''}`} title="Stay inside the lines" aria-pressed={options.inside} onClick={() => set({ inside: !options.inside })}>
              {item('lines', 'Inside')}
            </button>
          )}
          <ModeMenu mode={mode} className={button} onPick={onMode}>
            {item('mode', easy ? 'Easy' : pro ? 'Pro' : 'Artist')}
          </ModeMenu>
        </div>
      </header>
      <div
        className="relative min-h-0 flex-1 overflow-hidden"
        onPointerMove={(e) => cursor.current?.move(e)}
        onPointerDown={(e) => {
          cursor.current?.move(e)
          setAdjust(false) // painting puts the sliders away
        }}
        onPointerLeave={() => cursor.current?.hide()}
      >
        <canvas ref={paint} className="absolute inset-0 h-full w-full" />
        {room && <canvas ref={others} className="pointer-events-none absolute inset-0 h-full w-full" />}
        <canvas ref={live} className="absolute inset-0 h-full w-full touch-none pointer-fine:cursor-none" />
        <canvas ref={lines} className="pointer-events-none absolute inset-0 h-full w-full" />
        {preview !== undefined && (
          <div aria-hidden="true" data-preview className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
            <span
              className="shrink-0 rounded-full shadow-[0_0_0_2px_#fff,0_0_0_3px_#111]"
              style={{ width: preview, height: preview, background: tool === 'eraser' ? '#fff' : options.color, opacity: tool === 'eraser' || easy ? 1 : options.opacity }}
            />
          </div>
        )}
        <ToolCursor
          ref={cursor}
          tool={tool}
          color={options.color}
          width={() => sizes[tool] * (engine.current?.zoomLevel() ?? 1)}
        />
        {/* Beside the page, so the header keeps room for the mode menu on small phones. */}
        {!easy && (
          <div className="absolute right-2 top-2 flex flex-col gap-1 rounded-2xl bg-white/90 p-1 shadow" onPointerDown={(e) => e.stopPropagation()} onPointerMove={(e) => e.stopPropagation()}>
            {pro && (
              <button className={`${button} ${mirror ? '!bg-neutral-900 text-white' : ''}`} title="Mirror painting" aria-pressed={!!mirror} onClick={() => setMirror(mirror === 0 ? 4 : mirror === 8 ? 0 : mirror + 2)}>
                <span aria-hidden="true" className="text-base">❋</span>
                {mirror ? `Mirror ${mirror}` : 'Mirror'}
              </button>
            )}
            {pro && (
              <button className={`${button} ${back ? '!bg-neutral-900 text-white' : ''}`} title="Which layer you paint on" aria-pressed={back} onClick={() => { setBack(!back); toast(back ? 'Painting on the front layer' : 'Painting behind your other paint') }}>
                <span aria-hidden="true" className="text-base">▤</span>
                {back ? 'Behind' : 'Front'}
              </button>
            )}
              {!easy && (
              <button className={button} title="My brushes" aria-pressed={brushes} onClick={() => setBrushes(!brushes)}>
                <span aria-hidden="true" className="text-base">✎</span>
                Brushes
              </button>
            )}
              {!easy && (
              <button className={`${button} ${lock ? '!bg-neutral-900 text-white' : ''}`} title="Lock a colour" aria-pressed={lock} onClick={() => { setLock(!lock); toast(lock ? 'Colour lock off' : 'Only the colour you start on will change') }}>
                <span aria-hidden="true" className="text-base">⊘</span>
                Lock
              </button>
            )}
          </div>
        )}
        {!easy && brushes && (
          <MyBrushes
            current={{ tool, size: sizes[tool], opacity: options.opacity, color: options.color }}
            onClose={() => setBrushes(false)}
            onPick={(brush) => {
              setSizes((all) => ({ ...all, [brush.tool]: brush.size }))
              set({ tool: brush.tool, opacity: brush.opacity, color: brush.color })
              setBrushes(false)
            }}
          />
        )}
        {!easy && reference && (
          <Reference
            src={reference}
            onClose={() => setReference(undefined)}
            onColor={(color) => {
              set(blending ? { color2: color } : { color, tool: options.tool === 'eraser' ? 'crayon' : options.tool })
              toast('Colour picked')
            }}
          />
        )}
        <input
          ref={referenceInput}
          type="file"
          accept="image/*"
          aria-label="Choose a reference picture"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) setReference(URL.createObjectURL(file))
          }}
        />
        <ToolExtras
          options={{ ...options, tool, size: sizes[tool] }}
          second={second}
          onSecond={setSecond}
          onShape={(shape) => set({ shape })}
          onAngle={(angle) => set({ angle })}
        />
        {pro && versionsOpen && hasVersions(tool) && (
          <VersionPicker tool={tool} color={options.color} picked={variantOf(tool)} onPick={(id) => chooseVersion(tool, id)} onClose={() => setVersionsOpen(false)} />
        )}
        {!ready && (
          <div className="absolute inset-0 flex items-center justify-center bg-neutral-200/70">
            <Spinner label="Getting your page ready…" />
          </div>
        )}
        {room && status && !status.gone && (status.error || !status.online || locked) && (
          <p role="status" className="absolute inset-x-0 top-2 mx-auto w-fit rounded-full bg-neutral-900 px-3 py-1 text-sm text-white">
            {status.error || (status.online ? 'The host locked painting' : 'Connecting…')}
            {!status.online && <button className="ml-3 font-semibold underline" onClick={room.reconnect}>Retry now</button>}
          </p>
        )}
        {room && status && !status.gone && <Presence status={status} onOpen={() => setPanel(true)} />}
        {room && !status?.gone && <Reactions session={room} />}
        {room && status && panel && !status.gone && (
          <RoomPanel
            session={room}
            status={status}
            onClose={() => setPanel(false)}
            followed={followed}
            onFollow={(userId) => {
              setFollowed(userId)
              engine.current?.follow(userId ?? null)
              if (userId) setPanel(false)
            }}
          />
        )}
        {followed && status && !status.gone && (
          <button
            className="absolute bottom-2 left-2 rounded-full bg-neutral-900 px-3 py-2 text-sm text-white shadow"
            onClick={() => {
              setFollowed(undefined)
              engine.current?.follow(null)
            }}
          >
            Following {status.people.find((p) => p.userId === followed)?.name ?? 'friend'} · Stop
          </button>
        )}
        {replay && <Replay frames={replay} onClose={() => setReplay(undefined)} />}
        {status?.gone && (
          <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/50 text-white">
            <p className="px-6 text-center">{status.gone}</p>
            <button className="h-11 rounded-full bg-white px-5 font-medium text-neutral-900" onClick={onBack}>Back to pages</button>
          </div>
        )}
      </div>
      <nav aria-label="Painting tools" className="relative min-h-0 bg-white pb-[max(0.25rem,env(safe-area-inset-bottom))] side:overflow-y-auto side:border-l side:border-black/5 side:py-3">
        {/* On phones this floats over the page, so the page never changes size. */}
        <div className={`${adjust ? 'pop absolute inset-x-2 bottom-full mb-2 rounded-3xl bg-white py-2 shadow-lg' : 'hidden'} side:static side:m-0 side:block side:rounded-none side:p-0 side:shadow-none`}>
        <Sliders
          easy={easy}
          tool={tool}
          size={sizes[tool]}
          opacity={options.opacity}
          onSize={(size) => {
            setSizes((all) => ({ ...all, [tool]: size }))
            setPreview(size * (engine.current?.zoomLevel() ?? 1))
          }}
          onOpacity={(opacity) => set({ opacity })}
          smoothing={options.smoothing}
          onSmoothing={(smoothing) => set({ smoothing })}
        />
        </div>
        <ToolDrawer
          easy={easy}
          pro={pro}
          tool={tool}
          color={options.color}
          versionName={pro ? (name) => (hasVersions(name) ? (VERSIONS[name].find((v) => v.id === variantOf(name))?.name ?? '') : undefined) : undefined}
          onPick={(next) => {
            // Tapping the tool in use again shows its versions.
            setVersionsOpen(pro && next === tool && hasVersions(next) && !versionsOpen)
            // Tapping the tool in use opens its sliders. These two show a hint there.
            setAdjust(next === tool ? !adjust : next === 'eyedropper' || next === 'gradient')
            set({ tool: next })
          }}
        />
        <div className="pt-1.5 side:pt-4">
          <ColorBar
            easy={easy}
            color={blending ? options.color2 : options.color}
            recent={recent}
            favorites={favorites}
            onPick={(color) => set(blending ? { color2: color } : { color, tool: options.tool === 'eraser' ? 'crayon' : options.tool })}
            onToggleFavorite={() =>
              setFavorites((list) => (list.includes(options.color) ? list.filter((c) => c !== options.color) : [options.color, ...list]))
            }
          />
        </div>
      </nav>
    </main>
  )
}
