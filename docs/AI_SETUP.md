# Turning on AI in Crewly (Rewrite, Fix spelling, contracts)

Until this is done, the ✨ Rewrite and Fix spelling buttons under text boxes say "AI not set up", and contracts can be written by hand. Nothing else is affected.

Takes about 10 minutes. You need a credit card and Lukacs (for the Supabase CLI step).

## 1. Get an Anthropic API key
1. Go to **console.anthropic.com** and sign up (use the business email).
2. **Billing**: add a card and a small amount of credit (e.g. $10 USD). Set a monthly spend limit under **Limits** so it can never surprise you.
3. **API Keys → Create Key**. Name it "Crewly". Copy it (it starts with `sk-ant-`). You only see it once.

Cost: each rewrite or spelling fix costs a small fraction of a cent with the default model; a contract draft costs about a cent. Check Anthropic's pricing page for current rates.

## 2. Add it to Supabase
Supabase → **Edge Functions → Secrets** (or **Project Settings → Edge Functions**). Add:

| Name | Value |
|---|---|
| `ANTHROPIC_API_KEY` | the key from step 1 |
| `ANTHROPIC_MODEL` | optional. Leave it out to use the fast, cheap default (`claude-haiku-5-5`). |

The key stays on the server: it's never in the app or on anyone's phone.

## 3. Deploy the function
From the repo folder, with the Supabase CLI logged in and linked (`supabase login`, `supabase link --project-ref <your-project-ref>`):

```bash
supabase functions deploy ai-write
```

## 4. Try it
Open a quote, type a rough project description with a typo, and tap **Fix spelling**, then **✨ Rewrite → Professional**. Tap **Use it** or **Keep mine**.

## What it does and doesn't do
- Only signed-in team members can use it.
- It's told to keep every fact, price, date and measurement exactly as written, and not to invent anything. Still read the suggestion before tapping "Use it".
- Contract drafts are a starting point. Have a lawyer review your final contract wording once before clients sign it.
