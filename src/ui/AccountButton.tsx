import { useEffect, useState, type FormEvent } from 'react'
import { deleteAccount, savedAccount, signIn, signInWithGoogle, signOut, signUp, stillSignedIn } from '../account/api'
import { toast } from './feedback'
import { GoogleButton } from './GoogleButton'

const field = 'h-11 w-full select-text rounded-xl bg-neutral-100 px-4'
const main = 'h-11 w-full rounded-full bg-neutral-900 font-medium text-white disabled:opacity-40'
const quiet = 'h-11 w-full rounded-full bg-neutral-100 font-medium'

export function AccountButton() {
  const [account, setAccount] = useState(savedAccount)
  const [open, setOpen] = useState(false)
  const [screen, setScreen] = useState<'in' | 'up' | 'delete'>('in')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const saved = savedAccount()
    if (saved) stillSignedIn(saved).then((yes) => !yes && setAccount(null))
  }, [])

  const show = (next: typeof screen) => {
    setScreen(next)
    setError('')
  }
  const close = () => {
    setOpen(false)
    show('in')
  }

  const google = async (credential: string) => {
    setError('')
    try {
      if (screen === 'delete') {
        await deleteAccount(account!, { credential })
        setAccount(null)
        toast('Account deleted')
      } else {
        const found = await signInWithGoogle(credential)
        setAccount(found)
        toast(`Signed in as ${found.id}`)
      }
      close()
    } catch (problem) {
      setError((problem as Error).message)
    }
  }

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const value = (name: string) => String(form.get(name) ?? '')
    setBusy(true)
    setError('')
    try {
      if (screen === 'delete') {
        await deleteAccount(account!, { password: value('password') })
        setAccount(null)
        toast('Account deleted')
      } else {
        const found = screen === 'up' ? await signUp(value('email'), value('password')) : await signIn(value('email'), value('password'))
        setAccount(found)
        toast(`Signed in as ${found.id}`)
      }
      close()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const title = screen === 'delete' ? 'Delete account' : account ? account.id : screen === 'up' ? 'Create account' : 'Sign in'
  return (
    <>
      <button className="h-10 max-w-32 truncate whitespace-nowrap rounded-full bg-white px-4 text-sm shadow-sm" onClick={() => setOpen(true)}>
        {account ? account.id : 'Sign in'}
      </button>
      {open && (
        <div className="fixed inset-0 z-30 flex items-center justify-center overflow-y-auto bg-black/40 p-4" onPointerDown={(e) => e.target === e.currentTarget && close()}>
          <div role="dialog" aria-modal="true" aria-label={title} className="w-full max-w-sm space-y-3 rounded-3xl bg-white p-5 shadow-xl">
            <h2 className="text-xl font-semibold">{title}</h2>
            {account && screen !== 'delete' ? (
              <>
                <p className="text-sm text-neutral-600">You are signed in. Your pictures are still saved on this device only.</p>
                <button
                  className={main}
                  onClick={() => {
                    signOut(account)
                    setAccount(null)
                    close()
                  }}
                >
                  Sign out
                </button>
                <button className="w-full text-sm text-red-700 underline" onClick={() => show('delete')}>Delete account</button>
              </>
            ) : screen === 'delete' && account?.google ? (
              <>
                <p className="text-sm text-neutral-600">This removes your account. Confirm with Google.</p>
                {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
                <GoogleButton onCredential={google} />
              </>
            ) : (
              <form key={screen} onSubmit={submit} className="space-y-3">
                {screen === 'delete' ? (
                  <p className="text-sm text-neutral-600">This removes your account. Type your password to confirm.</p>
                ) : (
                  <input name="email" type="email" aria-label="Email" placeholder="Email" required autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={field} />
                )}
                <input name="password" type="password" aria-label="Password" placeholder="Password" required minLength={screen === 'up' ? 8 : undefined} autoComplete={screen === 'up' ? 'new-password' : 'current-password'} className={field} />
                {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
                <button className={main} disabled={busy}>
                  {busy ? 'Please wait…' : screen === 'delete' ? 'Delete my account' : screen === 'up' ? 'Create account' : 'Sign in'}
                </button>
                {screen !== 'delete' && <GoogleButton divider onCredential={google} />}
                {screen !== 'delete' && (
                  <button type="button" className={quiet} onClick={() => show(screen === 'up' ? 'in' : 'up')}>
                    {screen === 'up' ? 'I already have an account' : 'Create an account'}
                  </button>
                )}
              </form>
            )}
            <button className="w-full text-sm text-neutral-500" onClick={close}>Close</button>
          </div>
        </div>
      )}
    </>
  )
}
