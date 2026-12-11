# Turning on AI render in the Design Studio

Until this is done, the **AI render** button explains that it isn't set up yet. Everything else in the Design Studio works without it: drawing, the parts list, Share with client, and Quote from design.

Takes about 10 minutes. You need a card for billing, and Lukacs for the Supabase CLI step.

**Pick one AI, or set up both and compare.** With both keys, the AI render panel has a **Google / ChatGPT** switch, so you can render the same yard with each and keep the better picture. Both cost a few cents a picture (check each one's pricing page for current rates).

## 1a. Google Gemini key
1. Go to **aistudio.google.com** and sign in with the business Google account.
2. Click **Get API key**, then **Create API key**. Name it "Crewly design render" and copy it. You only see it once.
3. Image generation needs a billing account: in Google AI Studio go to **Billing** (or Google Cloud → Billing), add a card, and set a **budget alert** so it can never surprise you.

## 1b. OpenAI key (ChatGPT's image model)
A ChatGPT Plus subscription doesn't include this: the app needs an OpenAI **API** account, billed separately.
1. Go to **platform.openai.com** and sign in (or sign up) with the business email.
2. **Settings → Billing**: add a card and a small amount of credit, and set a **monthly budget**.
3. **API keys → Create new secret key**. Name it "Crewly design render" and copy it (it starts with `sk-`). You only see it once.
4. New accounts may need to verify the organization before image models are allowed (Settings → Organization → Verify). OpenAI will say so if it's needed.

**Cost:** each render is one picture; Crewly limits each company to 30 renders every 24 hours, whichever AI makes them.

## 2. Add it to Supabase
Supabase → **Edge Functions → Secrets**. Add:

| Name | Value |
|---|---|
| `GEMINI_API_KEY` | the Google key from step 1a (if you use Google) |
| `GEMINI_IMAGE_MODEL` | optional. Leave it out to use `gemini-3.1-flash-image` ("Nano Banana 2"). Set it if Google renames the model. |
| `OPENAI_API_KEY` | the OpenAI key from step 1b (if you use ChatGPT) |
| `OPENAI_IMAGE_MODEL` | optional. Leave it out to use `gpt-image-2.5-sunburst` (OpenAI's precise-editing model). `gpt-image-2.5-flare` is faster. |
| `OPENAI_IMAGE_QUALITY` | optional: `low`, `medium`, `high` (default), `xhigh` or `max`. Higher looks better and costs more per picture. |
| `AI_IMAGE_PROVIDER` | optional, when both keys are set: `gemini` (default) or `openai`, the one the panel starts on. |
| `DESIGN_RENDER_DAILY_LIMIT` | optional. Renders per company every 24 hours (default 30). |

The key stays on the server: it's never in the app or on anyone's phone.

## 3. Deploy the function
From the repo folder, with the Supabase CLI logged in and linked (`supabase login`, `supabase link --project-ref <your-project-ref>`):

```bash
supabase functions deploy design-render
```

Database update **058** must be run too (Settings → Setup & updates shows it).

## 4. Try it
Open a client → **Designs** → a design with some heads and pipes drawn → **AI render** → **Make the AI render**. After about 20 seconds the picture appears. Tap **Use this one** to show it on the client's page (**Share with client**).

## What it does and doesn't do
- It sends the aerial photo and the same photo with your drawing on it to Google or OpenAI (whichever you picked), and asks for a realistic picture of the yard with the system running, keeping the house exactly as it is.
- AI pictures can shift things slightly. That's why the client page always shows the **exact drawing** under the AI picture, with the note "AI picture for illustration. Exact layout is in the drawing." The crew works from the drawing, never the AI picture.
- Only owners, managers and sales reps can make renders, and only for their own company's designs. Renders are saved in the private property-photos storage. A render can only be opened without signing in once it's the chosen picture on a design you've shared.
- Satellite pictures come from Mapbox. Check your Mapbox plan's terms allow your use; Google Earth / Google Maps images aren't used.
