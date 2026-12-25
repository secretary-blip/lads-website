// =============================================================================
// LADS, registration notifications
//
// Called by database triggers on public.memberships:
//   status -> pending    tell whoever may confirm it that a payment is waiting
//   status -> paid       tell the member they are confirmed
//   status -> rejected   tell the member what to send instead
//
// Why this exists: without it the Treasurer has to remember to open the portal,
// and members are left guessing whether their transfer arrived. In September,
// with a hundred registrations in a fortnight, "remember to check" is not a
// process.
//
// DEPLOY FROM THE DASHBOARD. Edge Functions -> Create function -> paste this ->
// Deploy. No terminal, no CLI, nothing to install. Full instructions are in
// docs/EMAIL_SETUP.md.
//
// Secrets required (Edge Functions -> Secrets):
//   RESEND_API_KEY   the sending key from resend.com
//   WEBHOOK_SECRET   any long random string; also set as a webhook header
//   WHATSAPP_INVITE  optional. The Journal Club WhatsApp group invite link.
//                    It lives here and not in the repository, because the
//                    repository is public and anybody holding that URL can
//                    join. Unset means the welcome email tells them Nour will
//                    add them, which is the safe default.
// =============================================================================

const env = (name: string) => Deno.env.get(name) ?? "";

const RESEND_KEY     = env("RESEND_API_KEY");
const WEBHOOK_SECRET = env("WEBHOOK_SECRET");
const SUPABASE_URL   = env("SUPABASE_URL");

/* Supabase sets both of these itself. The first replaces the second, the
   service_role key, which is being retired in 2027. It is sent as apikey
   alone: it is not a token, so a Bearer header with it in is refused. */
const SECRET_KEY = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}").default ?? "";
const OLD_KEY    = env("SUPABASE_SERVICE_ROLE_KEY");
const DB_HEADERS: Record<string, string> = SECRET_KEY
  ? { apikey: SECRET_KEY }
  : { apikey: OLD_KEY, Authorization: `Bearer ${OLD_KEY}` };

const WHATSAPP  = env("WHATSAPP_INVITE");

const FROM      = "LADS <noreply@ladslb.org>";
const REPLY_TO  = "info@ladslb.org";
const PORTAL    = "https://ladslb.org";
/* A role address, not a person. When the NRO changes next year the mail
   follows the role and nobody has to remember this file exists. */
const NRO       = "nro@ladslb.org";

/* A membership row. The member's name and email are not on it, so the function
   looks them up. Denormalising them onto the membership would mean two copies
   of an email address that can be changed in one place. */
type Membership = {
  id: string;
  profile_id: string;
  academic_year: string;
  status: "unpaid" | "pending" | "paid" | "rejected";
  method: string | null;
  amount_usd: number;
  notes: string | null;
  reminder_sent_at: string | null;
  reminder_count: number;
};

type Person = {
  full_name: string;
  email: string;
  phone: string | null;
  university: string | null;
  academic_year: string | null;
};

type JournalMember = {
  profile_id: string;
  certificate_name: string | null;
  interests: string[] | null;
  presenting: string | null;
  research_level: string | null;
  mode_pref: string | null;
  access_needs: string | null;
  consent_whatsapp: boolean;
};

type JournalRsvp = {
  paper_id: string;
  profile_id: string;
  attending: boolean;
  mode: string | null;
};

type Payload = {
  type: "INSERT" | "UPDATE" | "DELETE";
  table: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  record: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  old_record: any | null;
};

/* Who should hear about payments: whoever may confirm one. Read live from the
   board positions rather than hard-coded, so when the Treasurer changes next
   year nobody has to remember this file exists. */
async function boardEmails(): Promise<string[]> {
  let res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/emails_with_power`, {
    method: "POST",
    headers: { ...DB_HEADERS, "Content-Type": "application/json" },
    body: JSON.stringify({ p_power: "money_decide" }),
  });
  // Before db/37 there were no positions to ask about, only roles.
  if (res.status === 404) {
    res = await fetch(
      `${SUPABASE_URL}/rest/v1/profiles?select=email&role=in.(admin,super_admin)`,
      { headers: DB_HEADERS },
    );
  }
  if (!res.ok) {
    console.error("Could not read board emails:", await res.text());
    return ["info@ladslb.org"];
  }
  const rows = (await res.json()) as { email: string }[];
  const list = rows.map((r) => r.email).filter(Boolean);
  return list.length ? list : ["info@ladslb.org"];
}

async function person(profileId: string): Promise<Person | null> {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/profiles?id=eq.${profileId}` +
    `&select=full_name,email,phone,university,academic_year`,
    { headers: DB_HEADERS },
  );
  if (!res.ok) { console.error("Could not read profile:", await res.text()); return null; }
  const rows = (await res.json()) as Person[];
  return rows[0] ?? null;
}

/* "Remind them" sends forty at the same moment, and Resend takes ten a second.
   It answers 429 to the rest and says how long to wait, so they wait and try
   again, not all at once. A 429 about the day's or the month's quota is not
   worth waiting for. */
async function sendEmail(to: string[], subject: string, html: string) {
  for (let tries = 1; ; tries++) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from: FROM, to, subject, html, reply_to: REPLY_TO }),
    });
    if (res.ok) return true;
    const why = await res.text();
    if (res.status !== 429 || why.includes("quota") || tries === 6) {
      console.error("Resend rejected the email:", why);
      return false;
    }
    const wait = Number(res.headers.get("retry-after")) || 1;
    await new Promise((done) => setTimeout(done, wait * 1000 + Math.random() * 4000));
  }
}

/* Deliberately plain HTML. Heavy templates get clipped by Gmail and look
   broken in half the clients students actually use. */
/* The Journal Club wordmark, served from the site so the mail carries a link
   rather than an attachment. Most clients block remote images until the reader
   allows them, so every mail that uses this still has to read correctly with
   nothing but the alt text in its place. Nothing below the mark depends on it.

   One fixed pixel width, not a percentage: Outlook ignores CSS width on images
   and falls back to the file's own 1100px. */
const JC_MARK   = "https://ladslb.org/assets/jc/jc-wordmark.png";
const LADS_MARK = "https://ladslb.org/assets/lads_logo.png";

function shell(
  heading: string,
  body: string,
  cta?: { text: string; href: string },
  mark?: string,
) {
  /* The LADS mark heads every email. A second mark, the Journal Club's, sits
     under it on the club's mail only. Both are links, not attachments, and
     most clients hold remote images until the reader allows them, so nothing
     below either one depends on it loading: the name is still spelled out in
     the line underneath. */
  return `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;
    max-width:560px;margin:0 auto;padding:24px;color:#111;line-height:1.6;">
    <p style="margin:0 0 12px;"><img src="${LADS_MARK}"
      alt="Lebanese Association of Dental Students" width="150"
      style="width:150px;max-width:55%;height:auto;display:block;border:0;"></p>
    ${mark ? `<p style="margin:0 0 14px;"><img src="${mark}" alt="Journal Club"
      width="170" style="width:170px;max-width:55%;height:auto;display:block;border:0;"></p>` : ""}
    <p style="font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#C00000;
      font-weight:700;margin:0 0 8px;">Lebanese Association of Dental Students</p>
    <h1 style="font-size:22px;margin:0 0 16px;">${heading}</h1>
    ${body}
    ${cta ? `<p style="margin:24px 0;"><a href="${cta.href}"
      style="background:#C00000;color:#fff;text-decoration:none;padding:13px 22px;
      border-radius:4px;display:inline-block;font-weight:700;">${cta.text}</a></p>` : ""}
    <hr style="border:0;border-top:1px solid #e4e4e4;margin:28px 0 12px;">
    <p style="font-size:12px;color:#666;margin:0;">
      LADS is a non-profit NGO registered in Lebanon. Registration number 1658.<br>
      Questions? Reply to this email or write to info@ladslb.org
    </p>
  </div>`;
}

function esc(v: unknown) {
  return String(v ?? "").replace(/[&<>"]/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
}

async function handle(req: Request): Promise<Response> {
  /* Anyone can find this URL. Without a shared secret, anyone could also fire
     off emails from our domain, which would end our sending reputation in an
     afternoon. */
  if (!WEBHOOK_SECRET || req.headers.get("x-webhook-secret") !== WEBHOOK_SECRET) {
    return new Response("Not authorised", { status: 401 });
  }

  let payload: Payload;
  try {
    payload = await req.json();
  } catch {
    return new Response("Bad request", { status: 400 });
  }

  const rec = payload.record;
  const old = payload.old_record;

  /* ======================================================================
     JOURNAL CLUB
     Same webhook, same secret. The club's two questions are answered by two
     tables, so the branch is on the table name and returns before any of the
     membership logic below reads a status that is not there.
     ====================================================================== */
  if (payload.table === "journal_members" || payload.table === "journal_rsvps") {
    const who = await person(rec.profile_id);
    if (!who) return new Response("no profile", { status: 200 });

    // ------------------------------------------------ somebody joined
    if (payload.table === "journal_members" && payload.type === "INSERT") {
      const m = rec as JournalMember;
      const uni = who.university === "Other" ? "Other" : (who.university ?? "not given");
      const rows: [string, string][] = [
        ["Name", who.full_name],
        ["Email", who.email],
        ["Phone", who.phone ?? "not given"],
        ["University", uni],
        ["Year", who.academic_year ?? "not given"],
        ["Attendance", m.mode_pref ?? "no preference"],
        ["Would like to present", m.presenting ?? "not answered"],
        ["Research experience", m.research_level ?? "not answered"],
        ["Interests", (m.interests ?? []).join(", ") || "none given"],
        ["WhatsApp group", m.consent_whatsapp ? "yes, wants to join" : "no"],
      ];
      /* Accessibility needs are shown because somebody has to act on them.
         They are shown last so the line is not lost in the middle. */
      if (m.access_needs) rows.push(["Access needs", m.access_needs]);

      await sendEmail(
        [NRO],
        `Journal Club: ${who.full_name} joined`,
        shell(
          "A new Journal Club member",
          `<table style="width:100%;border-collapse:collapse;font-size:14px;">
            ${rows.map(([k, v]) =>
              `<tr><td style="padding:6px 12px 6px 0;color:#565656;white-space:nowrap;">${k}</td>
                   <td style="padding:6px 0;font-weight:600;">${esc(v)}</td></tr>`).join("")}
          </table>`,
          undefined,
          JC_MARK,
        ),
      );

      /* And a word back to the student, so joining does not feel like it
         went nowhere. The group link is only sent to somebody who asked for
         it, and only if it has been configured. */
      const joinLine = !m.consent_whatsapp
        ? `<p style="font-size:15px;">You are on the list. Session papers go out a
             week before each meeting.</p>`
        : WHATSAPP
        ? `<p style="font-size:15px;">You are on the list. Session papers go out a
             week before each meeting, and the link below puts you straight in
             the group.</p>`
        : `<p style="font-size:15px;">You are on the list. Session papers go out a
             week before each meeting. Nour will add you to the Journal Club
             group on WhatsApp.</p>`;

      await sendEmail(
        [who.email],
        "You are in the LADS Journal Club",
        shell(
          "Welcome to the Journal Club",
          joinLine,
          m.consent_whatsapp && WHATSAPP
            ? { text: "Join the Journal Club group", href: WHATSAPP }
            : { text: "Open the portal", href: `${PORTAL}/account.html` },
          JC_MARK,
        ),
      );
      return new Response("journal member notified");
    }

    // ------------------------------------------------ RSVP for a session
    if (payload.table === "journal_rsvps") {
      const r = rec as JournalRsvp;
      const changed = payload.type === "UPDATE";
      const verb = r.attending
        ? (changed ? "is coming after all" : "is coming")
        : "can no longer make it";
      await sendEmail(
        [NRO],
        `Journal Club: ${who.full_name} ${verb}`,
        shell(
          `${esc(who.full_name)} ${verb}`,
          `<p style="font-size:15px;">${esc(who.full_name)}
             (${esc(who.university ?? "university not given")}, ${esc(who.academic_year ?? "year not given")})
             ${verb}${r.mode ? `, ${esc(r.mode)}` : ""}.</p>`,
          { text: "See the session list", href: `${PORTAL}/account.html` },
          JC_MARK,
        ),
      );
      return new Response("rsvp notified");
    }

    return new Response("nothing to do");
  }

  // Any other table wired to this address by mistake sends nobody anything.
  if (payload.table !== "memberships") return new Response("nothing to do");

  // A membership only becomes interesting when it enters or leaves review.
  const nowPending  = rec.status === "pending";
  const wasPending  = old?.status === "pending";
  const becamePaid  = rec.status === "paid"     && old?.status !== "paid";
  const becameNo    = rec.status === "rejected" && old?.status !== "rejected";
  const newlyPending = nowPending && (payload.type === "INSERT" || !wasPending);
  /* The Treasurer pressed "Send reminder". The stamp only moves through
     remind_membership(), so this cannot fire on an ordinary edit. */
  const reminded = payload.type === "UPDATE" &&
    !!rec.reminder_sent_at &&
    rec.reminder_sent_at !== (old?.reminder_sent_at ?? null);

  if (!newlyPending && !becamePaid && !becameNo && !reminded) {
    return new Response("nothing to do");
  }

  const who = await person(rec.profile_id);
  if (!who) return new Response("no profile", { status: 200 });

  // ------------------------------------------------- payment submitted
  if (newlyPending) {
    const to = await boardEmails();
    const rows = [
      ["Name", who.full_name],
      ["Email", who.email],
      ["Phone", who.phone ?? "Not given"],
      ["University", `${who.university ?? ""} ${who.academic_year ?? ""}`.trim()],
      ["Year", rec.academic_year],
      ["Method", rec.method ?? "Not given"],
      ["Amount", `$${Number(rec.amount_usd ?? 10).toFixed(2)}`],
    ];
    await sendEmail(
      to,
      `Payment to verify: ${who.full_name}`,
      shell(
        "A payment is waiting",
        `<table style="width:100%;border-collapse:collapse;font-size:14px;">
          ${rows.map(([k, v]) => `<tr>
            <td style="padding:6px 12px 6px 0;color:#666;vertical-align:top;white-space:nowrap;">${esc(k)}</td>
            <td style="padding:6px 0;"><strong>${esc(v)}</strong></td></tr>`).join("")}
        </table>
        <p style="font-size:14px;color:#666;margin-top:18px;">
          Their screenshot is on the Board page. Confirming it there updates their
          account immediately and sends them a confirmation.
        </p>`,
        { text: "Review this payment", href: `${PORTAL}/board.html#dues` },
      ),
    );
    return new Response("ok");
  }

  // ------------------------------------------------- payment confirmed
  if (becamePaid) {
    await sendEmail(
      [who.email],
      "Your LADS membership is confirmed",
      shell(
        `Welcome to LADS, ${esc((who.full_name || "").split(" ")[0])}.`,
        `<p style="font-size:15px;">Your payment has been verified and your
           membership is active for ${esc(rec.academic_year)}.</p>
         <p style="font-size:15px;">You can now register for members-only events,
           apply for exchanges and voluntary projects, and put your name forward
           for a committee.</p>`,
        { text: "Open the member portal", href: `${PORTAL}/account.html` },
      ),
    );
    return new Response("ok");
  }

  // ------------------------------------------------- dues reminder
  if (reminded) {
    const first = esc((who.full_name || "").split(" ")[0]);
    const again = (rec.reminder_count ?? 1) > 1;
    await sendEmail(
      [who.email],
      `Your LADS membership for ${rec.academic_year} is still unpaid`,
      shell(
        `${first}, your dues are outstanding`,
        `<p style="font-size:15px;">Our records show your LADS membership for
           ${esc(rec.academic_year)} has not been paid.${again
             ? " This is a second reminder." : ""}</p>
         <p style="font-size:15px;">Membership is
           $${Number(rec.amount_usd ?? 15).toFixed(0)} for the whole academic
           year. Pay by whish to <strong>+961 78 78 20 96</strong>, or in cash
           to a board member at any event, then submit it on the payment page so
           we can verify it.</p>
         <p style="font-size:15px;">If you have already paid, reply to this
           email and we will sort it out.</p>`,
        { text: "Submit your payment", href: `${PORTAL}/pay.html` },
      ),
    );
    return new Response("ok");
  }

  // ------------------------------------------------- could not verify
  if (becameNo) {
    await sendEmail(
      [who.email],
      "We could not confirm your LADS payment",
      shell(
        "We need to check something",
        `<p style="font-size:15px;">${esc(rec.notes ??
            "Our Treasurer could not match your payment to the transfer records. " +
            "That usually means the screenshot was unclear, or the transfer had " +
            "not gone through yet.")}</p>
         <p style="font-size:15px;">Nothing is lost. Upload a clearer screenshot,
           showing the date and reference, and we will sort it out.</p>`,
        { text: "Send a new screenshot", href: `${PORTAL}/pay.html` },
      ),
    );
    return new Response("ok");
  }

  return new Response("nothing to do");
}

/* The database hangs up after five seconds, and an email that waits its turn
   takes longer. waitUntil keeps this running until it has gone. */
declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

Deno.serve((req) => {
  const work = handle(req);
  EdgeRuntime.waitUntil(work);
  return work;
});
