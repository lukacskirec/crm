# Turning on texting in Crewly (Twilio)

Until this is done, the client **Messages** tab says texting isn't set up, and the **Text** button opens your phone's messages app like before. Nothing breaks.

Takes about 20 minutes. You need: the Supabase project, a credit card for Twilio, and a computer with the Supabase CLI (Lukacs).

## 1. Run the SQL
In Supabase → **SQL Editor**, run `supabase/014_texting.sql` (after 010–013). It's safe to run more than once.

## 2. Make a Twilio account and get a number
1. Sign up at twilio.com and upgrade from the trial (trial accounts can only text numbers you've verified).
2. **Phone Numbers → Buy a number**. Country: **Canada**. Search a local area code (e.g. 905 or 289), tick **SMS**, and buy it. Check Twilio's pricing page for current costs (roughly a couple of dollars a month for the number, and about a cent or two per text).
3. On the Twilio **Console** home page, copy your **Account SID** and **Auth Token**.

## 3. Add the secrets to Supabase
Supabase → **Edge Functions → Secrets** (or **Project Settings → Edge Functions**). Add:

| Name | Value |
|---|---|
| `TWILIO_ACCOUNT_SID` | starts with `AC…` |
| `TWILIO_AUTH_TOKEN` | the Auth Token |
| `TWILIO_FROM` | your Twilio number, like `+19055550100` |

(If you use a Twilio Messaging Service instead of a single number, add `TWILIO_MESSAGING_SERVICE_SID` and leave out `TWILIO_FROM`.)

These stay on the server. They're never in the app or on anyone's phone.

## 4. Deploy the two functions
From the repo folder, with the Supabase CLI logged in and linked to the project (`supabase login`, `supabase link --project-ref <your-project-ref>`):

```bash
supabase functions deploy sms-send
supabase functions deploy sms-webhook --no-verify-jwt
```

`--no-verify-jwt` is needed on the webhook because Twilio can't sign in to Supabase. The webhook checks Twilio's signature on every request instead, so nobody else can post fake texts.

## 5. Point your Twilio number at Crewly
Twilio → **Phone Numbers → Manage → Active numbers** → your number → **Messaging configuration**:
- **A message comes in:** Webhook
- **URL:** `https://<your-project-ref>.supabase.co/functions/v1/sms-webhook`
- **HTTP:** POST

Save.

## 6. Link the number to your company
In Supabase → SQL Editor (change the number and company name):

```sql
insert into public.sms_numbers (phone, company_id)
select '+19055550100', id from public.companies where name = 'Edens Sprinklers and Landscape Design'
on conflict (phone) do update set company_id = excluded.company_id;
```

This makes sure replies land in the right company. With only one company it works without this step, but do it anyway.

## 7. Try it
1. Open a client with your own mobile number → **Messages** → **Record** consent → "Yes, they agreed".
2. Send "On my way". It arrives with "Reply STOP to opt out" on the end (only the first text).
3. Reply from your phone. Your reply shows up in the thread within a second or two, and the Clients item in the sidebar gets a badge.
4. Text **STOP**. The client changes to "Opted out of texts". Text **START** to turn it back on.

## The rules Crewly follows (CASL)
- **Consent Yes:** you can text anytime.
- **No consent on file:** you can only reply within 30 days of their last text, or send a **service message** about a job they have booked (tick "About their booked job").
- **Opted out (STOP):** no texts until they text START.
- The first text to each client ends with "Reply STOP to opt out".
- Crew can only see and send texts for clients on their jobs **today**.

## If something's wrong
- **"Texting isn't set up yet" won't go away:** check the three secrets, then redeploy `sms-send`.
- **Replies don't show up:** check the webhook URL in Twilio (step 5) and that `sms-webhook` was deployed with `--no-verify-jwt`. Supabase → Edge Functions → sms-webhook → **Logs** shows "Bad signature" if the URL in Twilio doesn't exactly match.
- **A text says "Not delivered":** the number may be a landline, or the carrier blocked it. Twilio → Monitor → Messaging logs has the reason.
