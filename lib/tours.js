// Guided tours: a spotlight walkthrough of where everything is, and short "What's new" tours after updates.
// Steps are data. Each step:
//   page     the PAGES key it belongs to (the tour opens that page, and skips the step if the person can't use it)
//   href     where to go (defaults to the page's own link); may include a query, e.g. /settings?s=paid
//   feature  a plan tool (e.g. "designs") that must be switched on, or the step is skipped
//   target   CSS selectors, tried in order; the first one on screen is highlighted ([data-tour="…"] first,
//            the page title as a fallback). No target = a centred card.
//   menu     true: the element is in the side menu (opened on a phone first)
//   roles    who sees it (owner, manager, rep, crew); default everyone
//   unless   skip this step when the person can use that page (Schedule is covered by Calendar)
//   title, text  the bubble
// Progress is saved per person (user_settings.tours, database update 057) and on the phone as a fallback.
import { supabase } from "@/lib/supabase";

const HEAD = "main .page-top, main .dash-top, main .set-subhead";
const OFFICE = ["owner", "manager"];

const FULL = [
  { id: "welcome", title: "Welcome to Crewly", text: "A quick look at where everything is. About 2 minutes. You can skip any time, and replay it from Settings → Help." },
  { id: "dash", page: "dashboard", target: ['[data-tour="dash-grid"]', HEAD], title: "Your dashboard", text: "Money, jobs and follow-ups at a glance. Every card is a widget." },
  { id: "dash-edit", page: "dashboard", target: ['[data-tour="dash-edit"]'], title: "Make it yours", text: "Tap the pencil to add, remove, resize or drag widgets around." },
  { id: "menu", target: ['[data-tour="menu"]'], menu: true, title: "Everything lives here", text: "The menu groups Crewly into Work, Clients, Sales, Team and Money. Your favourites also sit in the bottom bar." },
  { id: "today", page: "today", target: ['[data-tour="clock"]', HEAD], title: "Today and the time clock", text: "Clock in and out, take breaks and put time on a job. It works with no signal too." },
  { id: "calendar", page: "calendar", target: [HEAD], title: "Calendar", text: "Drag jobs to move them. Booking confirmations and reminders go out by themselves." },
  { id: "schedule", page: "schedule", unless: "calendar", target: [HEAD], title: "Schedule", text: "Your upcoming jobs day by day, with the rain delay button when the weather turns." },
  { id: "clients", page: "customers", target: ['[data-tour="clients-add"]', HEAD], title: "Clients", text: "Every client with their properties, quotes, jobs, invoices and texts. Tap + to add one." },
  { id: "quotes", page: "quotes", target: ['[data-tour="quotes-new"]', HEAD], title: "Quotes", text: "Build a quote, text or email it, and the client signs on their phone. You get confetti." },
  { id: "jobs", page: "jobs", target: [HEAD], title: "Jobs", text: "Each job has a checklist, before and after photos, and From the field notes: sign-off and paid on site." },
  { id: "plans", page: "maintenance", target: [HEAD], roles: OFFICE, title: "Plans and seasonal contracts", text: "Weekly mowing, spring and fall cleanups, sprinkler openings: set it up once and the visits fill your schedule by themselves." },
  { id: "invoices", page: "invoices", target: [HEAD], roles: OFFICE, title: "Invoices and getting paid", text: "Bill a finished job in one tap. Take a deposit or split payments, and clients pay by card, e-Transfer or cheque." },
  { id: "designs", page: "designs", feature: "designs", target: ['[data-tour="designs-new"]', HEAD], roles: OFFICE, title: "Design Studio", text: "Every sprinkler layout in one place, under Sales. Tap New design, pick a client, and draw on a photo or satellite view of their property." },
  { id: "pipeline", page: "pipeline", target: ['[data-tour="pipeline-board"]', HEAD], roles: [...OFFICE, "rep"], title: "Lead pipeline", text: "Every lead from your website, Google and Facebook lands in New, then moves to Quoted, Won or Lost by itself." },
  { id: "inbox", page: "inbox", target: [HEAD], title: "Inbox", text: "Every text with your clients in one place, plus missed-call text-backs." },
  { id: "grow", target: ['[data-tour="nav-settings"]'], menu: true, roles: OFFICE, title: "Reviews and referrals", text: "In Settings: ask for a Google review after every job, and give clients a referral link with rewards." },
  { id: "team", page: "team", target: [HEAD], roles: OFFICE, title: "Your team", text: "Text your invite link to the crew. In Settings → Crew permissions you choose what they can see." },
  { id: "settings", page: "settings", target: [HEAD], title: "Settings", text: "Themes, your bottom bar, payments, texting and Setup & updates, which shows anything left to switch on." },
  { id: "alerts", page: "today", target: ['[data-tour="alerts"]'], roles: OFFICE, title: "Alerts", text: "Signed quotes, new leads, reviews and money collected by the crew show up here." },
  { id: "offline", title: "Works with no signal", text: "In a dead zone, Crewly keeps working. Your changes are saved on the phone and sync by themselves. Look for the amber Offline bar." },
  { id: "help", target: ['[data-tour="help"]'], title: "Help on every page", text: "Tap ? on any page for a quick tour of just that page. That's it. Have a great season!" },
];

const REP = [
  { id: "welcome", title: "Welcome to Crewly", text: "A one-minute look at the tools you'll use most." },
  { id: "today", page: "today", target: ['[data-tour="clock"]', HEAD], title: "Today", text: "Clock in and out and see what's on today." },
  { id: "clients", page: "customers", target: ['[data-tour="clients-add"]', HEAD], title: "Clients", text: "Find any client, or tap + to add one." },
  { id: "quotes", page: "quotes", target: ['[data-tour="quotes-new"]', HEAD], title: "Quotes", text: "Build a quote and text it. The client signs on their phone." },
  { id: "pipeline", page: "pipeline", target: ['[data-tour="pipeline-board"]', HEAD], title: "Pipeline", text: "Your leads from New to Won. Quotes move cards by themselves." },
  { id: "map", target: ['[data-tour="nav-map"]'], menu: true, title: "Door-to-door map", text: "Drop a pin on every house you knock. Mark it sold and it becomes a client and a job." },
  { id: "help", target: ['[data-tour="help"]'], title: "Help on every page", text: "Tap ? on any page for a quick tour of it." },
];

const CREW = [
  { id: "welcome", title: "Welcome to the crew", text: "60 seconds on how your day works in Crewly." },
  { id: "jobs", page: "today", target: ['[data-tour="crew-today"]', HEAD], title: "Your jobs today", text: "In order, with the address, gate codes and notes. Tap a job to open it." },
  { id: "actions", page: "today", target: ['[data-tour="job-actions"]'], title: "Start and finish", text: "Tap Start job when you arrive and Done when you finish. Navigate opens directions." },
  { id: "clock", page: "today", target: ['[data-tour="clock"]'], title: "Clock in and out", text: "Your hours and breaks. Starting a job can clock you in too." },
  { id: "card", page: "today", target: ['[data-tour="job-card"]'], title: "Photos, checklist, sign-off", text: "Open a job for its checklist, before and after photos, notes, the client's sign-off and paid on site." },
  { id: "offline", title: "No signal? No problem", text: "Everything you do is saved on your phone and syncs by itself when you're back in signal." },
  { id: "chat", page: "chat", target: ['[data-tour="tab-chat"]', '[data-tour="nav-chat"]'], title: "Team chat", text: "One group chat for the whole team. Type @ to mention someone." },
];

// Short tours by topic, for learning one area at a time (Settings → Help & tour).
const TOPICS = [
  { id: "topic-paid", label: "Getting paid", icon: "paid", roles: OFFICE, steps: [
    { id: "q", page: "quotes", target: ['[data-tour="quotes-new"]', HEAD], title: "Quotes", text: "Build a quote with a deposit and a payment schedule. ✨ Rewrite under any text box cleans up your wording." },
    { id: "i", page: "invoices", target: [HEAD], title: "Invoices", text: "Bill a finished job in one tap. Partly paid and overdue invoices are easy to spot." },
    { id: "p", page: "settings", href: "/settings?s=paid", target: [HEAD], title: "Getting paid", text: "Turn on card payments so clients can pay from the link in their invoice." },
    { id: "a", page: "settings", href: "/settings?s=accounting", target: [HEAD], title: "Accounting", text: "Connect QuickBooks Online if you use it, so invoices and payments go across for you." },
  ] },
  { id: "topic-crews", label: "Scheduling and crews", icon: "crews", steps: [
    { id: "c", page: "calendar", target: [HEAD], title: "Calendar", text: "Drag jobs to move them. Clients get their booking confirmation and reminder by themselves." },
    { id: "s", page: "schedule", unless: "calendar", target: [HEAD], title: "Schedule", text: "Your jobs day by day, with the rain delay button when the weather turns." },
    { id: "t", page: "today", target: ['[data-tour="clock"]', HEAD], title: "Time clock", text: "Clock in and out, take breaks and put time on a job, even with no signal." },
    { id: "team", page: "team", target: [HEAD], roles: OFFICE, title: "Your team", text: "Text your invite link to the crew. They join with the code and land in your company." },
    { id: "perm", page: "settings", href: "/settings?s=crew", target: [HEAD], roles: OFFICE, title: "Crew permissions", text: "Choose what your crew can see: prices, client phone numbers, the calendar and more." },
    { id: "live", page: "livemap", target: [HEAD], roles: OFFICE, title: "Live map", text: "See where your crews are right now, if they've turned on location sharing." },
    { id: "chat", page: "chat", target: [HEAD], title: "Team chat", text: "One group chat for the whole team. Type @ to mention someone." },
  ] },
  { id: "topic-designs", label: "Design Studio", icon: "designs", roles: [...OFFICE, "rep"], steps: [
    { id: "d1", page: "designs", feature: "designs", target: ['[data-tour="nav-designs"]', '[data-tour="tab-designs"]', HEAD], menu: true, title: "Design Studio", text: "It's in the menu under Sales. Every sprinkler layout for every client is listed here." },
    { id: "d2", page: "designs", feature: "designs", target: ['[data-tour="designs-new"]', HEAD], title: "Start a design", text: "Tap New design, pick the client and job site, then start from a photo of the lawn or the satellite view." },
    { id: "d2s", page: "designs", feature: "designs", title: "Satellite view", text: "Pinch and drag until the whole lot fits in the square, then Use this view. Distances on it are real feet." },
    { id: "d2t", page: "designs", feature: "designs", title: "Trees in the way? Try another photo date", text: "On the satellite screen, Photo date lists older photos of the property. Ones marked Leaves off were taken in spring or fall, when you can see more of the ground under the trees." },
    { id: "d2k", page: "designs", feature: "designs", title: "AI renders stay in the spray areas", text: "Only the spray areas you draw come from the AI; the rest of the picture is the real photo, so no made-up sprinklers and no water on the driveway. Switch it in Settings → Design Studio → Keep the AI inside the spray areas." },
    { id: "d3", page: "designs", feature: "designs", target: ['[data-tour="designs-search"]', HEAD], title: "Find and share", text: "Search by design, client or address. Badges show what you've shared, what the client opened and which have an AI render." },
    { id: "d3m", page: "designs", feature: "designs", target: ['[data-tour="ds-menu"]'], title: "Open, copy or delete", text: "Each design's … menu opens it, makes a copy or deletes it (with its renders and plan sheet)." },
    { id: "d3e", page: "designs", feature: "designs", title: "Inside a design", text: "Open any design and tap ? at the top for a step-by-step of drawing heads, pipes, the AI render and the plan sheet." },
    { id: "d4", page: "customers", feature: "designs", title: "Also on the client", text: "Each client's Work tab lists their designs, with the saved plan sheet, so the crew can see the layout on site." },
  ] },
  // inside a design (/designs/<id>): started from the editor's ? button or its first-time offer
  { id: "topic-design-editor", label: "Drawing a design", icon: "designs", roles: [...OFFICE, "rep"], steps: [
    { id: "e1", page: "designs", feature: "designs", target: ['[data-tour="dz-stage"]'], title: "The property", text: "Pinch to zoom and drag to look around. On a satellite view everything you draw is measured in feet." },
    { id: "e2", page: "designs", feature: "designs", target: ['[data-tour="dz-zones"]'], title: "Zones", text: "Each zone has its own colour. Pick a zone before you add heads; tap it again to rename or recolour it, or + Zone to add one." },
    { id: "e3", page: "designs", feature: "designs", target: ['[data-tour="dz-tool-spray"]'], title: "Heads", text: "Pick Spray, Rotor or Drip and tap the lawn. Tap right on a line to set the head on it. Tap a head to change its arc, throw or type." },
    { id: "e4", page: "designs", feature: "designs", target: ['[data-tour="dz-tool-main"]'], title: "Main line", text: "Tap from the water source along to the valve box, then Done." },
    { id: "e5", page: "designs", feature: "designs", target: ['[data-tour="dz-tool-lateral"]'], title: "Laterals", text: "Start on the main line or a valve box: a green dot shows it's joined. Tap along to the heads, then Done." },
    { id: "e6", page: "designs", feature: "designs", target: ['[data-tour="dz-tool-valvebox"]'], title: "Valve box, timer, water source", text: "Place the valve box, controller (timer), backflow and water source with these tools. Tap one to change it, e.g. how many valves are in the box." },
    { id: "e6d", page: "designs", feature: "designs", target: ['[data-tour="dz-tool-outline"]'], title: "Outline the property", text: "Pick Outline, choose what you're drawing (Driveway, House, Garden bed, Lawn, Fence…) and tap around it. Heads that spray a driveway or the house get an orange !, and the AI keeps them dry. Tap an outline with Move to change what it is or drag its points." },
    { id: "e6w", page: "designs", feature: "designs", target: ['[data-tour="dz-warns"]', '[data-tour="dz-tool-outline"]'], title: "Fence warnings", text: "Draw the fence along the property line: any head that sprays past it shows up in the warnings under the tools (\"Head 6 sprays past the fence\"). Tap a warning to jump to that head and turn it or shorten its throw." },
    { id: "e6f", page: "designs", feature: "designs", target: ['[data-tour="dz-find"]', '[data-tour="dz-tool-outline"]'], title: "Find driveway & lawn", text: "The AI outlines the driveway, road, walkways, pool, house, garden beds, lawn and fences for you. Check the outlines, tap × on any it got wrong, then Keep. Fix one by tapping it with Move and dragging its points." },
    { id: "e6c", page: "designs", feature: "designs", target: ['[data-tour="dz-cover"]', '[data-tour="dz-tool-outline"]'], title: "Lawn covered", text: "With lawn areas on the design, the bottom shows how much of the lawn the heads water. Tap a dry spot to jump to grass no head reaches." },
    { id: "e6t", page: "designs", feature: "designs", target: ['[data-tour="dz-seethrough"]'], title: "Trees in the way?", text: "Fade the photo (100%, 50%, 15%) or turn on the grid (every 10 ft on a satellite view) to draw where trees hide the ground. It's just for drawing: the render and plan sheet use the full photo." },
    { id: "e7", page: "designs", feature: "designs", target: ['[data-tour="dz-parts"]'], title: "Parts list", text: "Counts every head, valve, tee and foot of pipe, and turns it into a quote." },
    { id: "e8", page: "designs", feature: "designs", target: ['[data-tour="dz-equipment"]'], title: "Equipment", text: "Pick the brands and models (Hunter, Rain Bird…). They go in the plan sheet's table, and your next design starts with the same." },
    { id: "e9", page: "designs", feature: "designs", target: ['[data-tour="dz-ai"]'], title: "AI render", text: "Crewly paints the water at your heads straight away (no AI used). Make it photo-real polishes it with AI into a real-looking photo. Pick the one you like with Use this one. Water sets how strong the spray looks; Labels and Coverage add the parts and what each head waters." },
    { id: "e10", page: "designs", feature: "designs", title: "Plan sheet", text: "In the AI render, Make plan sheet puts the picture, the zones and the parts table on one page. Download it as PNG or PDF, or Save to client." },
    { id: "e11", page: "designs", feature: "designs", target: ['[data-tour="dz-share"]'], title: "Share with the client", text: "Text them a link to the layout and plan sheet. You'll see when they open it." },
    { id: "e12", page: "designs", feature: "designs", target: ['[data-tour="help"]'], title: "Replay any time", text: "Tap ? to see this again." },
  ] },
  { id: "topic-grow", label: "Marketing and referrals", icon: "grow", roles: [...OFFICE, "rep"], steps: [
    { id: "pl", page: "pipeline", target: ['[data-tour="pipeline-board"]', HEAD], title: "Lead pipeline", text: "New leads land here and move to Quoted, Won or Lost by themselves." },
    { id: "ls", page: "settings", href: "/settings?s=leads", target: [HEAD], roles: OFFICE, title: "Lead sources", text: "Connect your website form, Google and Facebook so every lead comes straight in." },
    { id: "rv", page: "settings", href: "/settings?s=reviews", target: [HEAD], roles: OFFICE, title: "Reviews", text: "Ask for a Google review after every job, automatically." },
    { id: "rf", page: "settings", href: "/settings?s=referrals", target: [HEAD], roles: OFFICE, title: "Referrals", text: "Give clients a referral link and reward them with a credit when a friend books." },
    { id: "fu", page: "settings", href: "/settings?s=followups", target: [HEAD], roles: OFFICE, title: "Automatic follow-ups", text: "Reminders for unsigned quotes and unpaid invoices go out on their own." },
  ] },
];
export const TOPIC_TOURS = TOPICS;

// "What's new" tours: newest first. Shown once as a small pill to people they apply to.
const NEW = [
  { id: "2026-12-offline", label: "Offline mode", secs: 30, steps: [
    { id: "o1", title: "New: offline mode", text: "Crewly now works with no signal. Jobs, clients and the time clock keep working in dead zones." },
    { id: "o2", page: "today", target: ['[data-tour="crew-today"]', '[data-tour="clock"]', HEAD], title: "Keep working", text: "Start and finish jobs, tick checklists, take photos and clock in or out. It's saved on your phone." },
    { id: "o3", title: "It syncs by itself", text: "The amber bar shows what's waiting. When signal's back you'll see All synced. Anything that can't sync shows why." },
  ] },
  { id: "2026-12-pipeline", label: "Lead pipeline", secs: 30, roles: [...OFFICE, "rep"], steps: [
    { id: "p1", page: "pipeline", target: ['[data-tour="pipeline-board"]', HEAD], title: "New: lead pipeline", text: "Every lead in one board: New, Quoted, Won and Lost. Sending a quote or winning a job moves the card for you." },
    { id: "p2", target: ['[data-tour="nav-pipeline"]'], menu: true, title: "Find it here", text: "Under Sales in the menu. Connect your website form in Settings → Lead sources." },
  ] },
];

export const TOURS = {
  full: { id: "full", label: "Full tour", steps: FULL },
  rep: { id: "rep", label: "Tour", steps: REP },
  crew: { id: "crew", label: "Crew tour", steps: CREW },
  ...Object.fromEntries(TOPICS.map((t) => [t.id, { ...t, topic: true }])),
  ...Object.fromEntries(NEW.map((t) => [t.id, { ...t, whatsNew: true }])),
};
export const WHATS_NEW = NEW;

export const roleOf = (account) => (account && account.profile && account.profile.role) || "owner";
// the main tour for this person
export const mainTourId = (role) => (role === "crew" ? "crew" : role === "rep" ? "rep" : "full");
export const stepAllowed = (step, role) => !step.roles || step.roles.includes(role);
export const newToursFor = (role) => NEW.filter((t) => !t.roles || t.roles.includes(role));
export const topicToursFor = (role) => TOPICS.filter((t) => !t.roles || t.roles.includes(role));

// the steps for just one page (the ? button)
export function pageSteps(role, page) {
  const tour = TOURS[mainTourId(role)];
  return tour.steps.filter((s) => s.page === page && stepAllowed(s, role));
}

// ---------- progress ----------
// { finished: {tourId: ms}, dismissed: {tourId: ms}, current: {tour, step, total} | null,
//   offer: {at, remindAt, reminded}, updatedAt }
const LKEY = (uid) => `crewly_tours_v1:${uid}`;
const blank = () => ({ finished: {}, dismissed: {}, current: null, offer: null, updatedAt: 0 });

export async function loadTours(account) {
  const uid = account && account.user ? account.user.id : "local";
  let local = null;
  try { local = JSON.parse(localStorage.getItem(LKEY(uid)) || "null"); } catch { local = null; }
  let remote = null;
  if (supabase && account && account.mode === "cloud" && account.user) {
    const { data, error } = await supabase.from("user_settings").select("tours").eq("user_id", uid).maybeSingle();
    if (!error && data && data.tours && typeof data.tours === "object") remote = data.tours;
  }
  const pick = (remote && (!local || (remote.updatedAt || 0) >= (local.updatedAt || 0))) ? remote : local;
  return { ...blank(), ...(pick || {}) };
}

// this phone's copy, straight away (no waiting for the network)
export function readSavedTours(uid) {
  try { const v = JSON.parse(localStorage.getItem(LKEY(uid)) || "null"); return v ? { ...blank(), ...v } : null; } catch { return null; }
}

let saveTimer = null;
export function saveTours(account, state) {
  const uid = account && account.user ? account.user.id : "local";
  const s = { ...state, updatedAt: Date.now() };
  try { localStorage.setItem(LKEY(uid), JSON.stringify(s)); } catch { /* private mode */ }
  if (!supabase || !account || account.mode !== "cloud" || !account.user) return s;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    // only the tours column: never touches the person's other settings
    const { data } = await supabase.from("user_settings").update({ tours: s }).eq("user_id", uid).select("user_id");
    if (!data || !data.length) await supabase.from("user_settings").insert({ user_id: uid, tours: s }).then(() => {}, () => {});
  }, 600);
  return s;
}

// right after onboarding or joining a team: offer the tour on the next screen
export const markNewAccount = () => { try { localStorage.setItem("crewly_tour_offer", "1"); } catch { /* private mode */ } };
export const takeNewAccountFlag = () => { try { const v = localStorage.getItem("crewly_tour_offer") === "1"; localStorage.removeItem("crewly_tour_offer"); return v; } catch { return false; } };

// owners / managers: who on the team has finished their tour (057)
export async function teamTours() {
  if (!supabase) return {};
  const { data, error } = await supabase.rpc("team_tours");
  if (error) return {};
  return Object.fromEntries((data || []).map((r) => [r.user_id, !!r.finished]));
}
