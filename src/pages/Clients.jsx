import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../auth/AuthProvider'

export default function Clients() {
  const { company, isAdmin } = useAuth()
  const [clients, setClients] = useState([])
  const [form, setForm] = useState({ name: '', phone: '', email: '', address: '' })
  const [error, setError] = useState(null)

  async function load() {
    const { data, error } = await supabase
      .from('clients')
      .select('id, name, phone, email, address')
      .eq('company_id', company.id)
      .order('name')
    if (error) setError(error.message)
    else setClients(data)
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company.id])

  async function addClient(e) {
    e.preventDefault()
    setError(null)
    const { error } = await supabase.from('clients').insert({ ...form, company_id: company.id })
    if (error) return setError(error.message)
    setForm({ name: '', phone: '', email: '', address: '' })
    load()
  }

  const field = (key, placeholder, type = 'text') => (
    <input
      type={type}
      placeholder={placeholder}
      value={form[key]}
      onChange={(e) => setForm({ ...form, [key]: e.target.value })}
      required={key === 'name'}
    />
  )

  return (
    <div className="page">
      <header className="topbar">
        <Link to="/">← Dashboard</Link>
        <strong>Clients</strong>
      </header>

      {isAdmin && (
        <form className="card stack" onSubmit={addClient}>
          <h2>Add client</h2>
          {field('name', 'Name')}
          {field('phone', 'Phone', 'tel')}
          {field('email', 'Email', 'email')}
          {field('address', 'Address')}
          <button>Add</button>
        </form>
      )}

      {error && <p className="error">{error}</p>}

      <ul className="list">
        {clients.map((c) => (
          <li key={c.id} className="card">
            <strong>{c.name}</strong>
            <div className="muted">{[c.phone, c.email, c.address].filter(Boolean).join(' · ')}</div>
          </li>
        ))}
        {clients.length === 0 && <li className="muted">No clients yet.</li>}
      </ul>
    </div>
  )
}
