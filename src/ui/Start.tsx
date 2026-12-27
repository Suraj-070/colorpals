import { Logo } from './Logo'
import cat from '../pages/art/Animals/cat-1.svg'
import dog from '../pages/art/Animals/dog-1.svg'
import lion from '../pages/art/Animals/lion-1.svg'

const PREVIEWS = { easy: [cat, 'bg-[#ffe7a8]'], artist: [dog, 'bg-[#cfe6ff]'], pro: [lion, 'bg-[#d9d2ff]'] } as const

export type Mode = 'easy' | 'artist' | 'pro'
export const MODES: { id: Mode; name: string; about: string }[] = [
  { id: 'easy', name: 'Easy', about: 'Big buttons, stays inside the lines' },
  { id: 'artist', name: 'Artist', about: 'All tools and any colour' },
  { id: 'pro', name: 'Pro', about: 'Artist, plus more pencils and brushes' },
]

export function Start({ onPick }: { onPick: (mode: Mode) => void }) {
  return (
    <main className="fixed inset-0 overflow-y-auto bg-neutral-100 px-5 py-8">
      <div className="mx-auto flex min-h-full max-w-4xl flex-col justify-center gap-7">
        <h1 className="text-center">
          <Logo />
        </h1>
        <p className="text-center font-display text-3xl font-bold tracking-tight sm:text-4xl">How do you want to paint?</p>
        <div className="grid gap-3 sm:grid-cols-3 sm:gap-4">
          {MODES.map((m) => (
            <button key={m.id} className="card lift flex items-center gap-4 p-3 text-left sm:flex-col sm:items-stretch sm:p-4" onClick={() => onPick(m.id)}>
              <span className={`h-24 w-24 shrink-0 rounded-2xl p-2.5 sm:h-48 sm:w-full sm:p-6 ${PREVIEWS[m.id][1]}`}>
                <img src={PREVIEWS[m.id][0]} alt="" className="h-full w-full object-contain mix-blend-multiply" />
              </span>
              <span className="sm:px-1 sm:pb-1">
                <span className="block font-display text-2xl font-bold">{m.name}</span>
                <span className="text-sm text-neutral-500">{m.about}</span>
              </span>
            </button>
          ))}
        </div>
        <p className="text-center text-sm text-neutral-500">Made by Suraj. You can change the mode at any time.</p>
      </div>
    </main>
  )
}
