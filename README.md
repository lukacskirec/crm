# crm

Field-service CRM for landscaping, snow removal and lawn care companies.
Web app built with React + Vite, backend on Supabase, packaged for iPhone and
Android with Capacitor.

## What's in the starter

- **Sign up / sign in** with email and password (Supabase Auth)
- **Companies and crews:** the first person starts a company and becomes its
  owner. Crew join with the company's join code. Roles: `owner`, `admin`, `crew`.
- **Clients:** whole team can see them; owners and admins add and edit
- **Database tables** for clients, quotes and invoices, locked down with Row
  Level Security so each company only sees its own data. Crew can't see quotes
  or invoices.

## One-time setup

1. **Install Node.js 20 or newer** from nodejs.org.
2. **Create a Supabase project** at supabase.com (free tier is fine).
3. **Create the database:** in Supabase, open **SQL Editor**, paste the contents
   of `supabase/migrations/0001_init.sql` and click **Run**.
4. **Add your keys:** copy `.env.example` to `.env.local`, then fill in the
   Project URL and the `anon` public key from **Project Settings → API**.
   `.env.local` is ignored by git, so keys never get committed.
5. **Install and run:**
   ```
   npm install
   npm run dev
   ```
   Open the address it prints (usually http://localhost:5173).

Both developers use the same Supabase project, so each of you needs the same
`.env.local` values. Share them privately, not in GitHub.

## Phone apps (later)

When it's time to test on a phone:
```
npx cap add ios        # needs a Mac with Xcode
npx cap add android    # needs Android Studio
npm run cap:sync
npm run cap:ios        # or cap:android
```
Change `appId` in `capacitor.config.json` before the first native build. It's
the permanent ID on the App Store and Google Play.

## Working together

- Don't commit straight to `main`. Make a branch for each feature, open a pull
  request and have the other person look at it before merging.
- Database changes go in a new numbered file in `supabase/migrations/`
  (`0002_quotes_line_items.sql`, and so on). Never edit a migration that's
  already been run.

## Roadmap

- [ ] Quotes and invoices screens (line items, PDF, import/export)
- [ ] Team screen: change roles, remove members
- [ ] Dashboard widgets you can rearrange
- [ ] Design Studio: property photos + paver catalog (Permacon, Techo-Bloc,
      Best Way Stone, Banas)
- [ ] Google Places address autocomplete + route optimization for crews
- [ ] SMS via Twilio (keys go in Supabase Edge Function secrets, never in the app)
