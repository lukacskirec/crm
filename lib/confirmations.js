// Booking confirmations sent from the calendar job popup.
import { supabase } from "@/lib/supabase";
import { setupMsg } from "@/lib/dbUpdates";
import { textingReady } from "@/lib/sms";
import { emailStatus } from "@/lib/email";

const MISSING = /confirmation_|job_confirmations|record_job_confirmation|schema cache|does not exist|Could not find the function/;
const friendly = (e) => (!e ? null : MISSING.test(e.message || "") || ["42703", "42P01", "PGRST202", "PGRST204", "PGRST205"].includes(e.code) ? setupMsg("034") : e.message);

// confirmation fields for jobs already on screen (kept separate so the calendar still loads before 034 is run)
export async function loadConfirmState(ids) {
  if (!ids.length) return { byId: {}, ready: true };
  const { data, error } = await supabase.from("jobs").select("id, confirmation_sent_at, confirmation_sent_by, confirmation_channel, confirmation_for").in("id", ids.slice(0, 1000));
  if (error) return { byId: {}, ready: false };
  return { byId: Object.fromEntries((data || []).map((r) => [r.id, r])), ready: true };
}

export async function loadClientContact(customerId) {
  if (!customerId) return null;
  let r = await supabase.from("customers").select("id, name, phone, email, address, sms_consent").eq("id", customerId).maybeSingle();
  if (r.error && /sms_consent/.test(r.error.message || "")) r = await supabase.from("customers").select("id, name, phone, email, address").eq("id", customerId).maybeSingle();
  return r.data || null;
}

// Is there a service that can send for us? Texts: Twilio (sms-send says so). Email: Resend (email-send says so).
export async function sendingReady(account) {
  const [sms, mail] = await Promise.all([textingReady(account), emailStatus(account)]);
  return { sms, email: !!(mail && mail.ok) };
}

// sends: [{ channel: "sms"|"email", to, subject, body }]; via: "device" | "queue"
export async function recordConfirmation(jobId, sends, via) {
  const { data, error } = await supabase.rpc("record_job_confirmation", { p_job: jobId, p_send: sends, p_via: via });
  return { result: data || null, error: friendly(error) };
}

export async function loadClientConfirmations(customerId) {
  const { data } = await supabase.from("job_confirmations").select("id, job_id, channel, via, body, created_at").eq("customer_id", customerId).order("created_at", { ascending: false }).limit(200);
  return data || [];
}
