"use client";

import Link from "next/link";
import CrewlyLogo from "@/components/CrewlyLogo";

// Who runs Crewly and how to reach them. Fill these in before launch.
export const LEGAL = {
  name: "Crewly",
  operator: "Lukacs and Brock, the founders of Crewly",
  email: "", // e.g. support@crewly.app (shown on both pages once set)
  province: "Ontario",
  country: "Canada",
  updated: "December 9, 2026",
};

const contact = () =>
  LEGAL.email ? <a href={`mailto:${LEGAL.email}`}>{LEGAL.email}</a> : <>replying to any email from us</>;

function Shell({ title, children, toc }) {
  return (
    <div className="lg">
      <header className="lg-top">
        <Link href="/" className="lg-brand"><CrewlyLogo size={30} /> <b>Crewly</b></Link>
        <nav>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </nav>
      </header>
      <main className="lg-main">
        <h1>{title}</h1>
        <p className="lg-date">Last updated {LEGAL.updated}</p>
        {toc && (
          <nav className="lg-toc" aria-label="On this page">
            {toc.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}
          </nav>
        )}
        {children}
      </main>
      <footer className="lg-foot">
        <span>&copy; {new Date().getFullYear()} {LEGAL.name}</span>
        <span><Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms</Link></span>
      </footer>
    </div>
  );
}

const S = ({ id, title, children }) => (
  <section id={id} className="lg-sec">
    <h2>{title}</h2>
    {children}
  </section>
);

// ───────────────────────────── Privacy policy ─────────────────────────────
export function PrivacyPolicy() {
  const toc = [
    ["short", "The short version"], ["who", "Who we are"], ["collect", "What we collect"], ["use", "How we use it"],
    ["clients", "Your clients' information"], ["share", "Who we share it with"], ["location", "Location"],
    ["texts", "Texts and emails"], ["facebook", "Facebook and Instagram"], ["keep", "How long we keep it"], ["security", "Security"], ["transfers", "Where it's stored"],
    ["rights", "Your rights"], ["regions", "Canada, US, EU/UK and elsewhere"], ["kids", "Children"], ["changes", "Changes"], ["contact", "Contact us"],
  ];
  return (
    <Shell title="Privacy Policy" toc={toc}>
      <S id="short" title="The short version">
        <ul>
          <li>We collect what we need to run Crewly for your business, and nothing to sell. <b>We never sell personal information</b> and we don&rsquo;t show ads.</li>
          <li>The client lists, jobs, quotes and invoices you put in Crewly are <b>yours</b>. We store and process them only to provide the service to you.</li>
          <li>Location is only used when you use the door-to-door map or turn on crew location sharing, and you can turn it off.</li>
          <li>You can see, export, fix or delete your information. Wherever you live, you can ask us, and we&rsquo;ll help.</li>
        </ul>
      </S>

      <S id="who" title="Who we are">
        <p>{LEGAL.name} (&ldquo;Crewly&rdquo;, &ldquo;we&rdquo;, &ldquo;us&rdquo;) is software for home service businesses: door-to-door sales, quotes, scheduling, invoicing, texting and team tools. It is run by {LEGAL.operator}, based in {LEGAL.province}, {LEGAL.country}.</p>
        <p>This policy covers our website, the Crewly app, and the public pages we host for businesses (like booking links and quote links). It applies to people who use Crewly to run a business (&ldquo;<b>customers</b>&rdquo; and their team members) and to people who interact with those businesses through Crewly (&ldquo;<b>clients</b>&rdquo;, like a homeowner who books online or signs a quote).</p>
      </S>

      <S id="collect" title="What we collect">
        <h3>Information you give us</h3>
        <ul>
          <li><b>Account details:</b> your name, email, password (stored encrypted; we can&rsquo;t see it), phone number, business name, the services you offer and your role on your team.</li>
          <li><b>Business data you add:</b> clients and their contact details, addresses, notes, tags, door-to-door pins, quotes, contracts and signatures, jobs, schedules, invoices, payments you record, expenses and receipts, photos, time punches, pay rates, goals, messages and settings.</li>
          <li><b>Support messages</b> you send us.</li>
        </ul>
        <h3>Information collected automatically</h3>
        <ul>
          <li><b>Device and usage information:</b> browser and device type, IP address, pages used, times, and errors, so we can keep Crewly working and secure.</li>
          <li><b>Location</b>, only as described in <a href="#location">Location</a>.</li>
          <li><b>Local storage on your device:</b> we save things like your sign-in, theme and layout on your device so the app works. We don&rsquo;t use advertising or tracking cookies.</li>
        </ul>
        <h3>Information from others</h3>
        <ul>
          <li>Things clients enter on a business&rsquo;s booking or quote page (name, phone, email, address, job details, signature, and for signatures, the time, IP address and device for the signing record).</li>
          <li>If you connect another service (for example QuickBooks), the information you choose to sync.</li>
        </ul>
      </S>

      <S id="use" title="How we use it">
        <ul>
          <li>To provide Crewly: store your data, show it to you and your team, run features like maps, booking, quotes, signatures, scheduling and invoices, and send the texts and emails you ask it to send.</li>
          <li>To keep accounts secure, prevent fraud and abuse, and fix problems.</li>
          <li>To improve Crewly, using usage information in a way that doesn&rsquo;t identify your clients.</li>
          <li>To contact you about your account, changes to the service, billing, and (if you agree) product news. You can opt out of product news any time.</li>
          <li>To meet legal obligations, like tax records.</li>
        </ul>
        <p>If you&rsquo;re in the EU, UK or a similar place, our legal bases are: performing our contract with you; our legitimate interests in running a secure, working service; your consent (for example location sharing or marketing emails, which you can withdraw); and legal obligations.</p>
        <p><b>AI features.</b> Some optional tools (like rewriting a quote or reading a receipt) send the text or image you choose to an AI provider to get the result. It&rsquo;s used only to give you that result, not to train public AI models.</p>
      </S>

      <S id="clients" title="Your clients' information">
        <p>When a business uses Crewly, the information about <b>its</b> clients belongs to that business. The business decides what to collect and why; we process it on the business&rsquo;s behalf and follow its instructions (in privacy-law terms, the business is the <b>controller</b> or organization in control, and Crewly is the <b>processor</b> or service provider).</p>
        <p><b>If you&rsquo;re a client of a business that uses Crewly</b> (for example you booked a window cleaning or signed a quote), please contact that business about your information. If you can&rsquo;t reach them, contact us and we&rsquo;ll pass your request along and help where we can.</p>
        <p>Businesses using Crewly are responsible for having a lawful reason to store their clients&rsquo; information and for getting any consent needed, including consent to receive texts and emails.</p>
      </S>

      <S id="share" title="Who we share it with">
        <p>We don&rsquo;t sell or rent personal information, and we don&rsquo;t share it for advertising. We share it only:</p>
        <ul>
          <li><b>Within your business account:</b> your team sees what their role allows (for example, crew don&rsquo;t see prices).</li>
          <li><b>With the clients you choose:</b> when you send a quote, invoice, contract or booking confirmation, the client sees what&rsquo;s on it.</li>
          <li><b>With service providers</b> that help run Crewly, under contracts that limit what they can do with it:
            <ul>
              <li>Supabase (database, sign-in and file storage) and Vercel (website hosting)</li>
              <li>Mapbox and Esri (maps, satellite images and address search)</li>
              <li>Twilio (text messages, when turned on), Resend (email), Stripe (payments, when turned on)</li>
              <li>Anthropic (optional AI writing and receipt reading)</li>
              <li>Intuit QuickBooks, only if you connect it</li>
            </ul>
          </li>
          <li><b>For legal reasons:</b> if required by law, a court order, or to protect people&rsquo;s safety or our rights. Where allowed, we&rsquo;ll tell you first.</li>
          <li><b>If Crewly is sold or merged:</b> the new owner would have to keep protecting your information under this policy, and we&rsquo;d tell you.</li>
        </ul>
      </S>

      <S id="location" title="Location">
        <ul>
          <li><b>Door-to-door map:</b> uses your device&rsquo;s location while the map is open, to show where you are and to place pins. The pins you save are stored; your live position isn&rsquo;t, unless sharing is on.</li>
          <li><b>Crew location sharing (live map):</b> only when a team member turns it on. Their position is shared with their own team&rsquo;s owners and managers while it&rsquo;s on. It can be turned off in Settings any time.</li>
          <li>Your device asks permission first, and you can say no; the rest of Crewly still works.</li>
        </ul>
      </S>

      <S id="texts" title="Texts and emails">
        <p>Crewly can send texts and emails for a business (quotes, reminders, confirmations, review requests). Those messages come from the business, which is responsible for having the client&rsquo;s permission where the law requires it (for example CASL in Canada, the TCPA and CAN-SPAM in the US, and GDPR/PECR in the EU and UK). Clients can reply STOP to texts and Crewly records that choice; businesses must also honour requests to stop emails.</p>
      </S>

      <S id="facebook" title="Facebook and Instagram">
        <p>If you choose <b>Connect Facebook</b> in Settings → Lead sources, you log in with Facebook and pick the Facebook Pages you manage. Crewly then receives the answers people give in that Page&rsquo;s lead forms (on Facebook or Instagram ads): usually their name, phone, email, address and any questions on your form, plus the ad or campaign name. We use them only to create that lead in your Crewly account. We don&rsquo;t sell them, use them for our own advertising, or share them with anyone else.</p>
        <p>To do this we keep an access key for each Page you connect, stored on our servers and never shown in the app. We don&rsquo;t read your posts, messages or ad spending.</p>
        <p>To stop: tap <b>Disconnect</b> next to the Page in Settings → Lead sources, or remove Crewly in Facebook under Settings → Business integrations. Either way we delete the Page&rsquo;s access key right away. Leads already in your Crewly account stay until you delete them, like any other client. To ask us to delete everything we received from Facebook, contact us (below).</p>
      </S>
      <S id="keep" title="How long we keep it">
        <ul>
          <li>We keep your account and business data while your account is open.</li>
          <li>If you close your account and ask us to delete it, we delete or anonymize your business data within 90 days, except what we must keep for legal, tax or dispute reasons (for example, signed quote records and billing records, usually up to 7 years).</li>
          <li>Deleted data can stay in backups for a short time until those backups are replaced.</li>
          <li>You can delete individual clients, jobs and other records yourself at any time.</li>
        </ul>
      </S>

      <S id="security" title="Security">
        <p>We use encryption in transit (HTTPS) and at rest, encrypted passwords, row-level access rules so each business only sees its own data, role-based permissions inside each business, and an optional app lock. No system is perfectly secure, so please use a strong password and keep your devices locked. If we learn of a breach that affects your information, we&rsquo;ll tell you and the authorities as the law requires.</p>
      </S>

      <S id="transfers" title="Where it's stored">
        <p>Crewly&rsquo;s providers may store and process information in Canada, the United States and other countries. Those countries may have different privacy laws than where you live. When we move information across borders we use safeguards such as contracts with standard data protection terms (including the EU Standard Contractual Clauses and UK addendum where they apply).</p>
      </S>

      <S id="rights" title="Your rights">
        <p>Wherever you live, you can ask us to:</p>
        <ul>
          <li><b>See</b> the personal information we have about you, and get a copy (including in a portable format);</li>
          <li><b>Fix</b> anything that&rsquo;s wrong;</li>
          <li><b>Delete</b> it, unless we have to keep it for a legal reason;</li>
          <li><b>Stop or limit</b> some uses, or withdraw consent you gave (like location sharing or marketing emails);</li>
          <li>Tell you how it&rsquo;s used and who it&rsquo;s shared with.</li>
        </ul>
        <p>Contact us through {contact()}. We&rsquo;ll confirm who you are first and answer within 30 days (or sooner if your local law requires). It&rsquo;s free. You can also use an authorized agent where the law allows. We won&rsquo;t treat you differently for using your rights.</p>
      </S>

      <S id="regions" title="Canada, the US, the EU/UK and elsewhere">
        <h3>Canada</h3>
        <p>We follow the Personal Information Protection and Electronic Documents Act (PIPEDA) and applicable provincial laws, including Quebec&rsquo;s Law 25. You can complain to the Office of the Privacy Commissioner of Canada (priv.gc.ca) or your provincial commissioner.</p>
        <h3>United States</h3>
        <p>For California and other states with privacy laws (such as Colorado, Connecticut, Virginia, Utah, Texas and Oregon): in the last 12 months we collected identifiers, contact and commercial information, approximate and precise location (only as described above), internet activity, and the business records you add, for the purposes in this policy. <b>We do not sell or &ldquo;share&rdquo; personal information</b> for targeted advertising, and we don&rsquo;t use sensitive information to infer things about you. You have the rights listed above, including the rights to know, delete, correct and opt out. If we deny a request, you can appeal by replying to our answer.</p>
        <h3>European Union, UK and Switzerland</h3>
        <p>You have rights under the GDPR / UK GDPR, including access, correction, erasure, restriction, portability, objection, and withdrawing consent. You can complain to your local data protection authority. For business data, the business using Crewly is the controller; contact them first.</p>
        <h3>Everywhere else</h3>
        <p>We give everyone the same rights in this policy, whatever local law requires, and we&rsquo;ll follow any stronger rules where you live.</p>
      </S>

      <S id="kids" title="Children">
        <p>Crewly is for businesses and isn&rsquo;t meant for anyone under 16. We don&rsquo;t knowingly collect information from children. If you think a child gave us information, contact us and we&rsquo;ll delete it.</p>
      </S>

      <S id="changes" title="Changes to this policy">
        <p>If we make important changes, we&rsquo;ll tell you in the app or by email before they take effect. The date at the top shows the latest version.</p>
      </S>

      <S id="contact" title="Contact us">
        <p>Questions, requests or complaints: reach us through {contact()}. We&rsquo;re based in {LEGAL.province}, {LEGAL.country}.</p>
      </S>
    </Shell>
  );
}

// ───────────────────────────── Terms of service ─────────────────────────────
export function TermsOfService() {
  const toc = [
    ["agree", "Agreeing to these terms"], ["accounts", "Accounts"], ["your-data", "Your data"], ["your-clients", "Your clients and messages"],
    ["use", "Using Crewly fairly"], ["plans", "Plans, free access and payments"], ["payments", "Payments to you"], ["third", "Other services"],
    ["ip", "Our stuff"], ["availability", "Availability and changes"], ["warranty", "No guarantees"], ["liability", "Limits on liability"],
    ["indemnity", "Indemnity"], ["ending", "Ending your account"], ["law", "Law and disputes"], ["general", "Everything else"], ["contact", "Contact"],
  ];
  return (
    <Shell title="Terms of Service" toc={toc}>
      <S id="agree" title="Agreeing to these terms">
        <p>These terms are an agreement between you and {LEGAL.name} (&ldquo;Crewly&rdquo;, &ldquo;we&rdquo;). By creating an account or using Crewly, you agree to them and to our <Link href="/privacy">Privacy Policy</Link>. If you use Crewly for a business, you confirm you can agree for that business, and &ldquo;you&rdquo; means the business too.</p>
        <p>You must be at least 18 (or the age of majority where you live) to create an account. Crewly is a business tool, not a consumer service.</p>
        <p>People who only use a business&rsquo;s booking link or quote page don&rsquo;t need an account; their deal is with that business, and only the parts of these terms about fair use apply to them.</p>
      </S>

      <S id="accounts" title="Accounts and your team">
        <ul>
          <li>Give us accurate information and keep your password safe. You&rsquo;re responsible for what happens under your account and your team&rsquo;s accounts.</li>
          <li>The account owner controls the business account: who is invited, their roles, and the business data. Team members&rsquo; access ends when the owner removes them.</li>
          <li>Tell us right away if you think someone got into your account.</li>
        </ul>
      </S>

      <S id="your-data" title="Your data">
        <ul>
          <li><b>You own your data</b>: your clients, jobs, quotes, invoices, photos and everything else you put in.</li>
          <li>You give us permission to store, process and show it only as needed to run Crewly for you, to keep it secure, and as described in the Privacy Policy.</li>
          <li>You can export or delete your data. We&rsquo;ll help you get a copy if you leave.</li>
          <li>We may use usage information that doesn&rsquo;t identify you or your clients to improve Crewly.</li>
        </ul>
      </S>

      <S id="your-clients" title="Your clients, and the texts and emails you send">
        <ul>
          <li>You&rsquo;re responsible for having the right to store your clients&rsquo; information and for following the privacy laws that apply to you.</li>
          <li><b>Messages:</b> texts and emails sent through Crewly are sent by you. You must get any consent the law requires and honour opt-outs, including under CASL (Canada), the TCPA, CAN-SPAM and state rules (US), and GDPR/PECR (EU and UK). Don&rsquo;t send spam or messages to people who asked you to stop.</li>
          <li><b>Quotes, contracts and e-signatures:</b> Crewly gives you tools to send quotes and collect signatures, with a record of when and how they were signed. You decide what&rsquo;s in them and are responsible for them being right and lawful where you work. Templates and AI suggestions are starting points, not legal advice.</li>
          <li><b>Prices and booking:</b> the prices on your booking link come from what you set. You&rsquo;re responsible for honouring bookings and quotes you accept, and for the work you do.</li>
          <li><b>Door-to-door:</b> follow local rules for canvassing (like no-soliciting signs and do-not-knock lists, permits and hours).</li>
          <li><b>Location and your team:</b> if you turn on crew location sharing, you&rsquo;re responsible for telling your team and getting any consent your local employment and privacy laws require.</li>
        </ul>
      </S>

      <S id="use" title="Using Crewly fairly">
        <p>Don&rsquo;t use Crewly to:</p>
        <ul>
          <li>break the law, or anyone&rsquo;s rights (including privacy and intellectual property);</li>
          <li>send spam, scams, harassment, or misleading messages;</li>
          <li>upload viruses, try to get into other accounts or our systems, scrape, or overload the service;</li>
          <li>copy, resell or build a competing product from Crewly&rsquo;s software or design;</li>
          <li>store payment card numbers, government ID numbers or health information in free-text fields.</li>
        </ul>
        <p>We may suspend accounts that break these rules or put others at risk. Where we reasonably can, we&rsquo;ll tell you first and give you a chance to fix it.</p>
      </S>

      <S id="plans" title="Plans, free access and payments to Crewly">
        <ul>
          <li><b>Early access is free.</b> While Crewly is in early access, plans are free. Before we start charging, we&rsquo;ll tell you the price at least 30 days ahead, and nothing is charged unless you choose a paid plan.</li>
          <li><b>Paid plans</b> (once available) renew automatically each month or year until you cancel. You can cancel any time in the app; you keep access until the end of the period you paid for.</li>
          <li><b>Refunds:</b> fees are not refundable except where the law requires, or if we end your account without cause (then we refund the unused part).</li>
          <li><b>Changes to prices</b> take effect at your next renewal, with at least 30 days&rsquo; notice.</li>
          <li><b>Taxes:</b> prices don&rsquo;t include sales taxes (like GST/HST, US sales tax or VAT), which we add where required.</li>
          <li>Plan limits (like the number of team members) are shown in the app. If you go over, we&rsquo;ll ask you to upgrade or remove some.</li>
        </ul>
      </S>

      <S id="payments" title="Getting paid by your clients">
        <p>When card payments are turned on, payments from your clients are processed by Stripe, under Stripe&rsquo;s own terms, which you agree to when you connect. Crewly doesn&rsquo;t hold your money. You&rsquo;re responsible for your prices, refunds, chargebacks and taxes on your sales.</p>
      </S>

      <S id="third" title="Other services">
        <p>Crewly works with other services (maps, texting, email, payments, accounting, AI). Their own terms apply to them, and we&rsquo;re not responsible for them. If one changes or stops, a Crewly feature that depends on it might change too.</p>
      </S>

      <S id="ip" title="Our stuff">
        <p>Crewly&rsquo;s software, design, name and logo belong to us. We give you a personal, non-transferable right to use Crewly for your business while your account is active. If you send us ideas or feedback, we can use them without owing you anything.</p>
      </S>

      <S id="availability" title="Availability and changes">
        <p>We work hard to keep Crewly running, but it may sometimes be down for maintenance or problems outside our control. We may add, change or remove features. If we remove something important you pay for, we&rsquo;ll tell you ahead of time.</p>
      </S>

      <S id="warranty" title="No guarantees">
        <p>Crewly is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;. To the extent the law allows, we don&rsquo;t promise it will be error-free or always available, or that it fits every purpose. Things like route suggestions, weather, maps, price math you set up, tax figures and AI suggestions are there to help; check anything important yourself. Some places don&rsquo;t allow these exclusions, so some may not apply to you.</p>
      </S>

      <S id="liability" title="Limits on liability">
        <p>To the extent the law allows, Crewly won&rsquo;t be liable for indirect or consequential losses (like lost profits, lost business or lost data), and our total liability for any claim is limited to the greater of what you paid us in the 12 months before the claim, or CAD $100. These limits don&rsquo;t apply where the law doesn&rsquo;t allow them, such as for fraud, gross negligence, or injury caused by our negligence, and they don&rsquo;t take away rights you have as a consumer.</p>
      </S>

      <S id="indemnity" title="Indemnity">
        <p>If someone makes a claim against us because of your business, your data, the messages you send, or you breaking these terms or the law, you agree to cover our reasonable costs and losses from that claim, as far as the law allows.</p>
      </S>

      <S id="ending" title="Ending your account">
        <p>You can stop using Crewly and close your account any time. We can end or suspend your account if you seriously or repeatedly break these terms, if the law requires it, or if we stop offering Crewly (in that case we&rsquo;ll give you at least 30 days to export your data). After an account closes, we handle your data as the Privacy Policy describes.</p>
      </S>

      <S id="law" title="Law and disputes">
        <p>These terms are governed by the laws of {LEGAL.province} and the federal laws of {LEGAL.country} that apply there. If we have a disagreement, let&rsquo;s try to sort it out by talking first: contact us and we&rsquo;ll try to resolve it within 30 days. If we can&rsquo;t, the courts of {LEGAL.province} will decide it, unless the law where you live gives you the right to bring a claim in your local courts or under your local consumer protection laws, which these terms don&rsquo;t take away.</p>
      </S>

      <S id="general" title="Everything else">
        <ul>
          <li>We may update these terms. For important changes we&rsquo;ll tell you at least 30 days ahead in the app or by email. If you keep using Crewly after that, the new terms apply; if you don&rsquo;t agree, you can close your account.</li>
          <li>If part of these terms can&rsquo;t be enforced, the rest still applies.</li>
          <li>If we don&rsquo;t enforce something right away, we haven&rsquo;t given up the right to later.</li>
          <li>You can&rsquo;t transfer this agreement without our permission; we may transfer it if Crewly is sold or reorganized.</li>
          <li>Neither of us is responsible for delays caused by things beyond our reasonable control.</li>
          <li>These terms and the Privacy Policy are the whole agreement between us about Crewly.</li>
        </ul>
      </S>

      <S id="contact" title="Contact">
        <p>Questions about these terms: reach us through {contact()}.</p>
      </S>
    </Shell>
  );
}
