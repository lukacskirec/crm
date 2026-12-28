// passkey — Face ID / Touch ID / fingerprint unlock (WebAuthn passkeys), verified here on the server.
// Called with the signed-in person's token:
//   { action: "register_options", device_name }  -> WebAuthn creation options (challenge saved, 2 minutes, one use)
//   { action: "register_verify", response }       -> checks the phone's signature, saves the PUBLIC key
//   { action: "unlock_options" }                  -> WebAuthn request options for this person's devices
//   { action: "unlock_verify", response }         -> checks the signature + counter -> { ok: true }
// And without being signed in (the sign-in page's "Sign in with Face ID"):
//   { action: "login_options" }                   -> WebAuthn request options (any passkey saved for this site)
//   { action: "login_verify", response }          -> checks the signature with the saved PUBLIC key, then
//      -> { token_hash, email }: a one-time sign-in token the app swaps for a session (verifyOtp, type "magiclink")
//   The login challenge is signed by the server and good for 2 minutes; each one works once.
// Origins allowed: SITE_URL (secret) and this project's Vercel addresses. The passkey is tied to the site's
// hostname (rp_id), so a passkey made on one address can't be used on another.
import { createClient } from "npm:@supabase/supabase-js@2";
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse,
} from "npm:@simplewebauthn/server@13.1.1";
import { isoBase64URL } from "npm:@simplewebauthn/server@13.1.1/helpers";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { ...cors, "Content-Type": "application/json" } });

function allowedOrigin(origin: string): boolean {
  try {
    const u = new URL(origin);
    const site = Deno.env.get("SITE_URL") || "";
    if (site && new URL(site).origin === u.origin) return true;
    if (u.protocol !== "https:") return u.hostname === "localhost";
    return /^crm(-[a-z0-9-]+)?-lb-b1fc\.vercel\.app$/.test(u.hostname) || u.hostname === "crm-lb-b1fc.vercel.app";
  } catch { return false; }
}

// the server key: new-style secret key if the project has one, otherwise the service role key
function adminKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    const first = Object.values(keys)[0];
    if (typeof first === "string" && first) return first;
  } catch { /* not set */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

// login challenges: 16 random bytes + expiry (8 bytes) + HMAC-SHA256 of those 24 bytes with a server-only key
async function hmac(data: Uint8Array): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode("crewly-passkey-login:" + adminKey()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}
async function loginChallenge(): Promise<Uint8Array> {
  const body = new Uint8Array(24);
  crypto.getRandomValues(body.subarray(0, 16));
  new DataView(body.buffer).setFloat64(16, Date.now() + 2 * 60 * 1000);
  const out = new Uint8Array(56);
  out.set(body, 0); out.set(await hmac(body), 24);
  return out;
}
async function goodLoginChallenge(b64: string): Promise<boolean> {
  let b: Uint8Array;
  try { b = new Uint8Array(isoBase64URL.toBuffer(b64)); } catch { return false; }
  if (b.length !== 56) return false;
  const body = b.subarray(0, 24), sig = await hmac(body);
  let same = 0; for (let i = 0; i < 32; i++) same |= sig[i] ^ b[24 + i];
  if (same) return false;
  return new DataView(body.buffer, body.byteOffset, 24).getFloat64(16) > Date.now();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let input: Record<string, unknown> = {};
  try { input = await req.json(); } catch { return json({ error: "Bad request" }, 400); }

  const origin = req.headers.get("origin") || "";
  if (!allowedOrigin(origin)) return json({ error: "Face ID unlock isn't available on this address." }, 403);
  const rpID = new URL(origin).hostname;

  const url = Deno.env.get("SUPABASE_URL")!;

  // ---------- Sign in with Face ID (not signed in yet) ----------
  if (input.action === "login_options" || input.action === "login_verify") {
    const admin = createClient(url, adminKey(), { auth: { persistSession: false } });
    try {
      if (input.action === "login_options") {
        const options = await generateAuthenticationOptions({ rpID, userVerification: "required", timeout: 120000, allowCredentials: [], challenge: await loginChallenge() });
        return json({ options });
      }
      const resp = input.response as { id?: string; response?: { clientDataJSON?: string } };
      const { data: cred } = await admin.from("user_passkeys").select("*").eq("credential_id", String(resp && resp.id || "")).eq("rp_id", rpID).maybeSingle();
      if (!cred) return json({ error: "Face ID isn't set up for this account on this device yet. Sign in with your password, then turn on Face ID.", code: "none" }, 400);
      let challenge = "";
      const v = await verifyAuthenticationResponse({
        response: resp as never, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
        expectedChallenge: async (c: string) => { challenge = c; return await goodLoginChallenge(c); },
        credential: { id: cred.credential_id, publicKey: isoBase64URL.toBuffer(cred.public_key), counter: Number(cred.counter) || 0, transports: cred.transports || [] },
      });
      if (!v.verified) return json({ error: "Face ID didn't match. Try again or use your password." }, 400);
      // each challenge works once
      const { data: seen } = await admin.from("passkey_challenges").select("id").eq("challenge", challenge).limit(1);
      if (seen && seen.length) return json({ error: "That sign-in was already used. Try again." }, 400);
      await admin.from("passkey_challenges").insert({ user_id: cred.user_id, kind: "unlock", challenge, rp_id: rpID, origin, used_at: new Date().toISOString() });
      await admin.from("user_passkeys").update({ counter: v.authenticationInfo.newCounter, last_used_at: new Date().toISOString() }).eq("id", cred.id);
      const { data: who } = await admin.auth.admin.getUserById(cred.user_id);
      const email = who && who.user && who.user.email;
      if (!email) return json({ error: "This account has no email to sign in with. Use your password." }, 400);
      const { data: link, error: le } = await admin.auth.admin.generateLink({ type: "magiclink", email });
      if (le || !link || !link.properties || !link.properties.hashed_token) return json({ error: (le && le.message) || "Couldn't sign you in. Use your password." }, 500);
      return json({ token_hash: link.properties.hashed_token, email });
    } catch (e) {
      return json({ error: (e as Error).message || "Face ID didn't work." }, 400);
    }
  }

  const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } } });
  const { data: u } = await asUser.auth.getUser();
  if (!u || !u.user) return json({ error: "Please sign in again." }, 401);
  const user = u.user;
  const admin = createClient(url, adminKey(), { auth: { persistSession: false } });

  async function takeChallenge(kind: string) {
    // the newest unused, unexpired challenge of this kind for this person on this site; used once
    const { data } = await admin.from("passkey_challenges").select("*").eq("user_id", user.id).eq("kind", kind).eq("rp_id", rpID)
      .is("used_at", null).gt("expires_at", new Date().toISOString()).order("expires_at", { ascending: false }).limit(1).maybeSingle();
    if (!data) return null;
    await admin.from("passkey_challenges").update({ used_at: new Date().toISOString() }).eq("id", data.id);
    return data;
  }
  async function saveChallenge(kind: string, challenge: string) {
    await admin.from("passkey_challenges").delete().eq("user_id", user.id).lt("expires_at", new Date().toISOString());
    const { error } = await admin.from("passkey_challenges").insert({ user_id: user.id, kind, challenge, rp_id: rpID, origin });
    return error;
  }

  try {
    const action = input.action;
    if (action === "register_options") {
      const { data: mine } = await admin.from("user_passkeys").select("credential_id, transports").eq("user_id", user.id).eq("rp_id", rpID);
      const { data: prof } = await admin.from("profiles").select("full_name").eq("id", user.id).maybeSingle();
      const options = await generateRegistrationOptions({
        rpName: "Crewly", rpID,
        userName: user.email || user.id, userDisplayName: (prof && prof.full_name) || user.email || "Crewly user",
        userID: new TextEncoder().encode(user.id),
        attestationType: "none",
        authenticatorSelection: { authenticatorAttachment: "platform", residentKey: "preferred", userVerification: "required" },
        excludeCredentials: (mine || []).map((c: { credential_id: string; transports: string[] }) => ({ id: c.credential_id, transports: c.transports as never })),
        timeout: 120000,
      });
      const err = await saveChallenge("register", options.challenge);
      if (err) return json({ error: err.message }, 500);
      return json({ options });
    }

    if (action === "register_verify") {
      const ch = await takeChallenge("register");
      if (!ch) return json({ error: "That took too long. Try again." }, 400);
      const v = await verifyRegistrationResponse({
        response: input.response as never, expectedChallenge: ch.challenge, expectedOrigin: ch.origin, expectedRPID: ch.rp_id, requireUserVerification: true,
      });
      if (!v.verified || !v.registrationInfo) return json({ error: "Face ID couldn't be set up. Try again." }, 400);
      const cred = v.registrationInfo.credential;
      const { data: prof } = await admin.from("profiles").select("company_id").eq("id", user.id).maybeSingle();
      const name = String(input.device_name || "This device").slice(0, 60);
      const { data: row, error } = await admin.from("user_passkeys").upsert({
        user_id: user.id, company_id: prof ? prof.company_id : null, credential_id: cred.id,
        public_key: isoBase64URL.fromBuffer(cred.publicKey), counter: cred.counter, transports: cred.transports || [],
        rp_id: ch.rp_id, device_name: name, last_used_at: new Date().toISOString(),
      }, { onConflict: "credential_id" }).select("id").single();
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, device_id: row.id });
    }

    if (action === "unlock_options") {
      const { data: mine } = await admin.from("user_passkeys").select("credential_id, transports").eq("user_id", user.id).eq("rp_id", rpID);
      if (!mine || !mine.length) return json({ error: "Face ID isn't set up on this device.", code: "none" }, 404);
      const options = await generateAuthenticationOptions({
        rpID, userVerification: "required", timeout: 120000,
        allowCredentials: mine.map((c: { credential_id: string; transports: string[] }) => ({ id: c.credential_id, transports: c.transports as never })),
      });
      const err = await saveChallenge("unlock", options.challenge);
      if (err) return json({ error: err.message }, 500);
      return json({ options });
    }

    if (action === "unlock_verify") {
      const resp = input.response as { id?: string };
      const ch = await takeChallenge("unlock");
      if (!ch) return json({ error: "That took too long. Try again." }, 400);
      const { data: cred } = await admin.from("user_passkeys").select("*").eq("user_id", user.id).eq("credential_id", String(resp && resp.id || "")).maybeSingle();
      if (!cred) return json({ error: "This device's Face ID was removed. Use your password.", code: "removed" }, 400);
      const v = await verifyAuthenticationResponse({
        response: resp as never, expectedChallenge: ch.challenge, expectedOrigin: ch.origin, expectedRPID: ch.rp_id, requireUserVerification: true,
        credential: { id: cred.credential_id, publicKey: isoBase64URL.toBuffer(cred.public_key), counter: Number(cred.counter) || 0, transports: cred.transports || [] },
      });
      if (!v.verified) return json({ error: "Face ID didn't match. Try again or use your password." }, 400);
      await admin.from("user_passkeys").update({ counter: v.authenticationInfo.newCounter, last_used_at: new Date().toISOString() }).eq("id", cred.id);
      return json({ ok: true });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    return json({ error: (e as Error).message || "Something went wrong." }, 400);
  }
});
