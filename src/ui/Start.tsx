import cat from '../pages/art/Animals/cat-1.svg'
import dog from '../pages/art/Animals/dog-1.svg'
import lion from '../pages/art/Animals/lion-1.svg'

const PREVIEWS = { easy: [cat, 'bg-amber-100'], artist: [dog, 'bg-sky-100'], pro: [lion, 'bg-emerald-100'] } as const

export type Mode = 'easy' | 'artist' | 'pro'
export const MODES: { id: Mode; name: string; about: string }[] = [
  { id: 'easy', name: 'Easy', about: 'Big buttons, stays inside the lines' },
  { id: 'artist', name: 'Artist', about: 'All tools and any colour' },
  { id: 'pro', name: 'Pro', about: 'Artist, plus more pencils and brushes' },
]

export function Start({ onPick }: { onPick: (mode: Mode) => void }) {
  const card = 'flex w-full items-center gap-4 rounded-3xl bg-white p-4 text-left shadow-sm'
  return (
    <main className="fixed inset-0 flex flex-col items-center justify-center gap-4 overflow-y-auto bg-neutral-100 p-6">
      <h1 className="text-3xl font-semibold">ColorPals</h1>
      <div className="flex w-full max-w-sm flex-col gap-3">
        {MODES.map((m) => (
          <button key={m.id} className={card} onClick={() => onPick(m.id)}>
            <span className={`h-20 w-20 shrink-0 overflow-hidden rounded-2xl p-1.5 ${PREVIEWS[m.id][1]}`}>
              <img src={PREVIEWS[m.id][0]} alt="" className="h-full w-full object-contain mix-blend-multiply" />
            </span>
            <span>
              <span className="block text-2xl font-semibold">{m.name}</span>
              <span className="text-neutral-500">{m.about}</span>
            </span>
          </button>
        ))}
      </div>
      <p className="text-sm text-neutral-500">Made by Suraj</p>
    </main>
  )
}
