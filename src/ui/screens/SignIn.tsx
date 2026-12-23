import { useState } from 'react'
import { message } from '../../data/load.ts'
import { Button } from '../parts.tsx'

export function SignIn({ signIn }: { signIn: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async () => {
    const username = name.trim()
    if (!username) return
    setBusy(true)
    setError(null)
    try {
      if (!(await signIn(username))) setError(`Sleeper has no user named "${username}". Check the spelling.`)
    } catch (e) {
      setError(`Sleeper couldn't be reached. ${message(e)}`)
    }
    setBusy(false)
  }
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-5 pb-24">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Fantasy GM</h1>
        <p className="mt-2 text-dim">Enter your Sleeper username to load your leagues. No password is needed, and it stays on this device.</p>
      </div>
      <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <label className="grid gap-1.5 text-sm font-medium">
          Sleeper username
          <input value={name} onChange={(e) => setName(e.target.value)} autoCapitalize="none" autoCorrect="off" autoComplete="username" spellCheck={false} enterKeyHint="go"
            className="h-12 rounded-xl border border-line bg-card px-3 text-ink" />
        </label>
        {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        <Button type="submit" disabled={busy || !name.trim()}>{busy ? 'Finding your leagues' : 'Load my leagues'}</Button>
      </form>
    </main>
  )
}
