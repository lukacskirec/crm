import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'

export default function Dashboard() {
  const { user, company, role, isAdmin, signOut } = useAuth()

  return (
    <div className="page">
      <header className="topbar">
        <strong>{company.name}</strong>
        <button className="link" onClick={signOut}>Sign out</button>
      </header>

      <div className="card">
        <h1>Dashboard</h1>
        <p>
          Signed in as {user.email} ({role})
        </p>
        {isAdmin && (
          <p className="note">
            Crew join code: <code>{company.join_code}</code>
          </p>
        )}
      </div>

      <nav className="tiles">
        <Link to="/clients" className="tile">Clients</Link>
        {/* Next up: Quotes, Invoices, Design Studio, Routes, Team */}
      </nav>
    </div>
  )
}
