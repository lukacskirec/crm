import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth/AuthProvider'
import Login from './pages/Login'
import Onboarding from './pages/Onboarding'
import Dashboard from './pages/Dashboard'
import Clients from './pages/Clients'

// Sends people to the right place: login -> pick/join a company -> the app.
function Guard({ children }) {
  const { user, company, loading } = useAuth()
  if (loading) return <div className="center">Loading…</div>
  if (!user) return <Navigate to="/login" replace />
  if (!company) return <Navigate to="/onboarding" replace />
  return children
}

export default function App() {
  const { user, company, loading } = useAuth()

  return (
    <Routes>
      <Route
        path="/login"
        element={!loading && user ? <Navigate to="/" replace /> : <Login />}
      />
      <Route
        path="/onboarding"
        element={
          loading ? (
            <div className="center">Loading…</div>
          ) : !user ? (
            <Navigate to="/login" replace />
          ) : company ? (
            <Navigate to="/" replace />
          ) : (
            <Onboarding />
          )
        }
      />
      <Route path="/" element={<Guard><Dashboard /></Guard>} />
      <Route path="/clients" element={<Guard><Clients /></Guard>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
