# Queued messages (calendar, signed quotes, team alerts)

The queue also holds signed-quote confirmations to clients (with a link to their signed copy), and "quote approved" alerts to the salesperson's mobile (Settings → Account → Your mobile).

## Calendar messages to clients

When a job is booked or moved, the database queues a text and an email for the client. It also queues a reminder for 5 pm the day before. When the crew taps "On my way", it queues one more. You'll find them in the `message_queue` table.

**Nothing is sent until you connect the services below.** Until then, messages stay `queued`, and Settings → Calendar says "Texting not set up yet".

- Booked and moved messages wait 10 minutes before they're sent. If a job is dragged again or undone in that time, only the final date goes out.
- Texts are never queued for clients who opted out (texted STOP). Consent is checked again right before sending.

## Turn on texting (after Twilio is set up per docs/TEXTING_SETUP.md)
1. Supabase → Edge Functions → Secrets: add `QUEUE_SECRET` (a long random string) and `SITE_URL` (your app's address, e.g. `https://crm-lb-b1fc.vercel.app`, used for the signed-copy link). The Twilio secrets are the same ones `sms-send` uses.
2. Deploy the function: `supabase functions deploy queue-send --no-verify-jwt`
3. Supabase → SQL Editor: run this every 5 minutes. Replace `<project>` with your project ref and `<QUEUE_SECRET>` with the string from step 1.
   ```sql
   create extension if not exists pg_cron;
   create extension if not exists pg_net;
   select cron.schedule('crewly-queue-send', '*/5 * * * *', $$
     select net.http_post(
       url := 'https://<project>.supabase.co/functions/v1/queue-send',
       headers := '{"Content-Type": "application/json", "x-queue-secret": "<QUEUE_SECRET>"}'::jsonb,
       body := '{}'::jsonb)
   $$);
   ```

## Email
No email service is connected yet, so email rows stay `queued`. Hooking up a provider such as Resend or Postmark is a small addition to `queue-send`.
