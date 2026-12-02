# CRM

CRM for home service businesses (window cleaning, gutters, pressure washing, landscaping, lawn care, holiday lighting).

## What's built

- **Door-to-door map** at `/doors` (the home page goes there)
  - Full-screen satellite map with a toggle to the full-colour street map
  - Your live GPS location, plus a recenter button
  - Tap any house to drop a pin; the address fills in automatically
  - Pin colours: Sold (green), Not interested (red), Come back (yellow), Not home (gray), Client (blue), Do not knock (black)
  - Pins group into clusters when you zoom out
  - Tap a pin to change its status, add name, phone, notes and a come-back time, and see its visit history
  - Filters by status and date, address search, today's stats, a "Find Leads" list of come-backs, and a route through every come-back and not-home door
- For now, pins are saved on each phone. Shared team data (Supabase) is next.

## Setup (Vercel)

1. Import this repo on vercel.com.
2. Add the environment variable `NEXT_PUBLIC_MAPBOX_TOKEN` (your Mapbox `pk.` token).
3. Deploy.

## Tech

Next.js 14, React 18, Mapbox GL JS 3, lucide-react icons.
