# Push notifications (free)

Crewly sends push notifications for every in-app alert (new online booking, quote signed or declined,
change requests …) and for texts from clients, to every device where someone tapped
**Settings → Notifications → Turn on**. They're delivered by the `queue-send` function on its normal cron run.

## One-time setup (about 5 minutes)

1. Make a key pair (on your computer):
   ```
   npx web-push generate-vapid-keys
   ```
2. Give the **private** key to Supabase (keep it secret):
   ```
   supabase secrets set VAPID_PUBLIC_KEY=<public key> VAPID_PRIVATE_KEY=<private key> VAPID_SUBJECT=mailto:you@yourdomain.com
   supabase functions deploy queue-send
   ```
3. Give the **public** key to the app (Supabase → SQL editor):
   ```sql
   insert into app_settings(key, value) values ('vapid_public_key', '<public key>')
     on conflict (key) do update set value = excluded.value;
   ```
4. Make sure `queue-send` runs every minute or two (see docs/CALENDAR_MESSAGES.md for the cron job).
   Notifications arrive on the next run.

## iPhone
Push works on iPhone/iPad (iOS 16.4+) only from the Home Screen app: Share → Add to Home Screen,
open Crewly from the icon, then Settings → Notifications → Turn on.
