import { useEffect, useState } from 'react'

// In-app notices and confirm boxes, in place of the browser's pop-ups.
interface Question {
  text: string
  yes: string
  answer: (ok: boolean) => void
}

let showNotice: (text: string) => void = () => {}
let showQuestion: (question: Question) => void = () => {}

export const toast = (text: string) => showNotice(text)
export const ask = (text: string, yes: string) => new Promise<boolean>((answer) => showQuestion({ text, yes, answer }))

export function Spinner({ label }: { label: string }) {
  return (
    <div role="status" className="flex flex-col items-center gap-3 text-sm text-neutral-600">
      <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-neutral-200 border-t-accent motion-reduce:animate-none" />
      {label}
    </div>
  )
}

export function Feedback() {
  const [notice, setNotice] = useState<{ text: string }>()
  const [question, setQuestion] = useState<Question>()
  useEffect(() => {
    showNotice = (text) => setNotice({ text })
    showQuestion = setQuestion
  }, [])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(undefined), 3500)
    return () => clearTimeout(timer)
  }, [notice])

  const answer = (ok: boolean) => {
    question!.answer(ok)
    setQuestion(undefined)
  }

  return (
    <>
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+4.5rem)] z-50 flex justify-center px-4">
        {notice && <p className="pop rounded-full bg-neutral-900 px-5 py-2.5 text-center text-sm font-medium text-white shadow-lg">{notice.text}</p>}
      </div>
      {question && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label={question.text}
          className="fixed inset-0 z-40 flex items-end justify-center bg-neutral-900/50 p-3 backdrop-blur-sm sm:items-center"
          onClick={(e) => e.target === e.currentTarget && answer(false)}
          onKeyDown={(e) => e.key === 'Escape' && answer(false)}
        >
          <div className="sheet w-full max-w-sm space-y-5 rounded-[1.75rem] bg-white p-6 shadow-xl">
            <p className="text-center font-medium">{question.text}</p>
            <div className="flex gap-2">
              <button autoFocus className="btn btn-soft flex-1" onClick={() => answer(false)}>Cancel</button>
              <button className="btn btn-primary flex-1" onClick={() => answer(true)}>{question.yes}</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
