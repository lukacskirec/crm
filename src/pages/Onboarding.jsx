import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../auth/AuthProvider'

// After signing up, a person either starts a new company (becomes owner)
// or joins an existing one with the join code their boss gave them (crew).
export default function Onboarding() {
  const { refreshMembership, signOut } = useAuth()
  const [companyName, setCompanyName] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function run(fn, args) {
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc(fn, args)
    setBusy(false)
    if (error) setError(error.message)
    else await refreshMembership()
  }

  return (
    <div className="card narrow stack">
      <h1>Get started</h1>

      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          run('create_company', { company_name: companyName })
        }}
      >
        <h2>Start a new company</h2>
        <input placeholder="Company name" value={companyName} onChange={(e) => setCompanyName(e.target.value)} required />
        <button disabled={busy}>Create company</button>
      </form>

      <div className="divider">or</div>

      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          run('join_company', { code })
        }}
      >
        <h2>Join your team</h2>
        <input placeholder="Join code" value={code} onChange={(e) => setCode(e.target.value)} required />
        <button disabled={busy}>Join</button>
      </form>

      {error && <p className="error">{error}</p>}
      <button className="link" onClick={signOut}>Sign out</button>
    </div>
  )
}
