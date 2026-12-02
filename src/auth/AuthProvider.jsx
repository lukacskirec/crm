import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [membership, setMembership] = useState(null) // { role, company: {...} }
  const [loading, setLoading] = useState(true)
  // Which user's membership we've finished loading, so we don't flash the
  // onboarding screen while it's still being fetched after sign-in.
  const [checkedUserId, setCheckedUserId] = useState(null)

  const loadMembership = useCallback(async (userId) => {
    if (!userId) {
      setMembership(null)
      setCheckedUserId(null)
      return
    }
    const { data, error } = await supabase
      .from('memberships')
      .select('role, company:companies(id, name, join_code)')
      .eq('user_id', userId)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle()
    if (error) console.error(error)
    setMembership(data ?? null)
    setCheckedUserId(userId)
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session)
      await loadMembership(data.session?.user?.id)
      setLoading(false)
    })

    const { data: sub } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession)
      // Don't await Supabase calls inside this callback; defer instead.
      setTimeout(() => loadMembership(newSession?.user?.id), 0)
    })
    return () => sub.subscription.unsubscribe()
  }, [loadMembership])

  const value = {
    session,
    user: session?.user ?? null,
    membership,
    company: membership?.company ?? null,
    role: membership?.role ?? null,
    isAdmin: membership?.role === 'owner' || membership?.role === 'admin',
    loading: loading || (!!session?.user && checkedUserId !== session.user.id),
    refreshMembership: () => loadMembership(session?.user?.id),
    signOut: () => supabase.auth.signOut(),
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  return useContext(AuthContext)
}
