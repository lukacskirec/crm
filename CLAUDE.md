# Notes for Claude

- Stack: React 18 + Vite (JavaScript, JSX), react-router-dom with HashRouter,
  Supabase (`src/lib/supabase.js`), Capacitor for iOS/Android.
- Multi-tenant: every business table has `company_id`, and access is enforced
  by Row Level Security in `supabase/migrations/`. Every new table needs RLS
  enabled plus policies that use `is_member()` / `is_admin()`.
- Schema changes go in a new numbered migration file; never edit an old one.
- Secrets (Twilio, Google APIs) belong in Supabase Edge Function secrets, never
  in frontend code or `VITE_` env vars.
- Work on a feature branch and open a pull request; two people share this repo.
