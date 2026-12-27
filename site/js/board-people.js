/* =============================================================================
   LADS Board page: members, positions, numbers and the log
   Who belongs to LADS, who does what on the board and until when, the totals
   that go into a report, and what the board has done.
   ========================================================================== */

import { call } from "./board-data.js";
import { html, square, icon, tabs, facts, empty, reach, field, choice, ask, tell, copy, emails, saveList, bars,
         plural, list, studies, shorter, day, dayYear, weekday, clock, ago, money, method } from "./board-ui.js";

const DUES = { paid: "Paid", pending: "To verify", rejected: "New screenshot requested", unpaid: "Not paid" };
const options = values => [["", "Any"], ...values.map(v => [v, v])];
const unique = values => [...new Set(values.filter(Boolean))].sort();

/* --------------------------------------------------------------------- members */

/* Kept while moving between the two tabs. */
let look = { find: "", dues: "", university: "", class: "" };

/* What a complete record needs. Only the Executive Committee sees student IDs,
   so nobody else is told that one is missing. */
const gaps = (p, ids) => [!p.confirmed && "email not confirmed", !p.phone && "phone", !p.university && "university",
  !p.class && "year of study", ids && !p.student_id && "student ID"].filter(Boolean);

const ASK = `Hello,

Some details are missing from your LADS account. Please sign in at https://ladslb.org/profile.html and complete your profile, so that we can keep our membership records up to date.

Thank you,
LADS`;

export async function members(rest, app) {
  const desk = await call("desk_people"), ids = app.opens("positions"), missing = rest === "missing";
  if (rest && !missing) throw new Error("This page does not exist.");
  const without = desk.people.filter(p => gaps(p, ids).length), all = missing ? without : desk.people;
  const shown = () => all.filter(p => (!look.dues || p.dues === look.dues) && (!look.university || p.university === look.university)
    && (!look.class || p.class === look.class) && (!look.find || `${p.name} ${p.email} ${p.phone} ${p.student_id || ""}`.toLowerCase().includes(look.find.toLowerCase())));
  const rows = () => {
    const people = shown();
    return html`<p class="count" role="status">${plural(people.length, "person", "people")}</p>${people.length ? html`<ul class="items people">${people.map(p => html`<li><details data-key="${p.id}">
      <summary>${square({ done: p.dues === "paid" })}<span><b>${p.name}${p.positions.map(o => html`<mark>${shorter(o)}</mark>`)}</b>${studies(p) || "University not given"}</span>
        <i>${missing ? html`<em>${gaps(p, ids).join(", ")}</em>` : `Dues: ${DUES[p.dues].toLowerCase()}`}</i>${icon("down")}</summary>
      <div class="in">${facts([["Email", p.confirmed ? p.email : `${p.email} (not confirmed)`], ["Phone", p.phone], ["Student ID", p.student_id],
        ["Committee", p.committee && shorter(app.board.committees[p.committee])], ["Dues", `${DUES[p.dues]}, ${desk.year}`], ["Joined", dayYear(p.joined)], ["Missing", gaps(p, ids).join(", ")]])}
        <div class="go">${reach(p)}${ids && p.id !== app.board.me.id && p.confirmed ? html`<a class="t" href="#positions-give-${p.id}">Assign a position</a>` : ""}</div></div></details></li>`)}</ul>`
      : html`<p class="hint">No members match these filters.</p>`}`;
  };

  app.show(html`<h1 tabindex="-1">Members</h1>
    <p class="lead">${plural(desk.people.length, "account")}. ${desk.people.filter(p => p.dues === "paid").length} have paid their dues for ${desk.year}.</p>
    ${tabs("Members", [{ href: "#members", name: "Everyone", n: desk.people.length, on: !missing },
      { href: "#members-missing", name: "Missing details", n: without.length, on: missing }])}
    <div class="tools"><label class="find">${icon("search")}<span class="vh">Search by name, email or phone</span><input type="search" data-on="find" data-key="find" value="${look.find}" placeholder="Name, email or phone" autocomplete="off"></label>
      <div class="filters">${choice("dues", "Dues", [["", "Any"], ...Object.entries(DUES)], look.dues, { on: "filter" })}
        ${choice("university", "University", options(unique(desk.people.map(p => p.university))), look.university, { on: "filter" })}
        ${choice("class", "Year of study", options(unique(desk.people.map(p => p.class))), look.class, { on: "filter" })}</div>
      <span class="more">${missing ? html`<button type="button" class="t" data-do="ask">${icon("copy")}Copy message to send</button>` : ""}
        <button type="button" class="t" data-do="emails">${icon("copy")}Copy emails</button><button type="button" class="t" data-do="save">${icon("save")}Download list</button></span></div>
    <div id="rows">${all.length ? rows() : empty("All records are complete")}</div>`, {
    find: v => { look.find = v.trim(); document.getElementById("rows").innerHTML = rows().text; },
    filter: (v, el) => { look[el.name] = v; document.getElementById("rows").innerHTML = rows().text; },
    ask: () => copy(ASK, "Message copied. Please also copy the emails and paste them in the Bcc field of your email."),
    async emails() { const to = emails(shown()); await copy(to.join(", "), `${plural(to.length, "address", "addresses")} copied. Please paste them in the Bcc field of your email.`); },
    async save() {
      const people = shown();
      await saveList(missing ? "missing details" : "members", ["Name", "Email", "Phone", "University", "Class", "Committee", "Dues", "Joined", ...(ids ? ["Student ID"] : []), "Missing"],
        people.map(p => [p.name, p.email, p.phone, p.university, p.class, p.committee && shorter(app.board.committees[p.committee]), DUES[p.dues], p.joined.slice(0, 10),
          ...(ids ? [p.student_id] : []), gaps(p, ids).join("; ")]));
      tell(`${plural(people.length, "name")} downloaded. Please delete the file when you no longer need it, because it contains personal details.`);
    },
  });
}

/* ------------------------------------------------------------------- positions */

const WEEK = 7 * 86400000;
const soon = (p, today) => Date.parse(p.ends_on) - Date.parse(today) <= 30 * 86400000;

export async function positions(rest, app) {
  const desk = await call("desk_positions"), here = desk.positions.filter(p => !p.lapsed);
  const seat = (office, committee = null) => desk.positions.filter(p => p.office === office && p.committee === committee);
  const office = id => desk.offices.find(o => o.id === id);
  const title = (id, committee) => committee ? `${office(id).name}, ${shorter(app.board.committees[committee])}` : office(id).name;

  /* One position with everybody who holds it now, held it until last month, or
     starts next term. Red means a decision: nobody there, or a term running out. */
  const row = (id, committee, name) => {
    const people = seat(id, committee), deputies = id === "head" ? seat("deputy_head", committee) : [];
    const live = people.filter(p => p.live), late = [...people, ...deputies].filter(p => p.lapsed || (p.live && soon(p, desk.today)));
    const next = people.filter(p => !p.live && !p.lapsed);
    return html`<li><details data-key="${id}-${committee || ""}"><summary>${square({ done: live.length && !late.length })}
      <span><b>${name}</b>${live.length ? list(live.map(p => p.name)) : html`<em>Vacant${next.length ? ` until ${day(next[0].starts_on)}` : ""}</em>`}${
        deputies.filter(p => p.live).length ? `, deputy: ${list(deputies.filter(p => p.live).map(p => p.name))}` : ""}</span>
      <i>${late.length ? html`<em>${late[0].lapsed ? `Ended ${day(late[0].ends_on)}` : `Ends ${day(late[0].ends_on)}`}</em>` : live.length ? `Until ${dayYear(live[0].ends_on)}` : ""}</i>${icon("down")}</summary>
      <div class="in">${[...people, ...deputies].map(p => html`<div class="holds"><p><b>${p.name}</b>, ${p.office === "deputy_head" ? "deputy head, " : ""}${
          p.lapsed ? `ended ${dayYear(p.ends_on)}` : p.live ? `${dayYear(p.starts_on)} to ${dayYear(p.ends_on)}` : `starts ${dayYear(p.starts_on)}`}<br>
          <span>${p.email}<br>${p.last_seen ? `Last signed in ${ago(p.last_seen)}.` : "Has not signed in yet."} ${p.second_step ? "Two-step sign-in is on." : "Two-step sign-in is off."}</span></p>
          ${p.mine ? html`<p class="hint">This is your own position, so another Executive Committee member has to renew or end it.</p>` : html`<span class="do">
            ${p.lapsed || soon(p, desk.today) ? html`<button type="button" class="t" data-do="renew" data-id="${p.id}">Renew for one year</button>` : ""}
            ${p.lapsed ? "" : html`<button type="button" class="t" data-do="end" data-id="${p.id}">End position</button>`}
            ${p.second_step ? html`<button type="button" class="t" data-do="phone" data-id="${p.id}">Reset two-step sign-in</button>` : ""}</span>`}</div>`)}
        <div class="go"><button type="button" class="${live.length ? "t" : "b"}" data-do="give" data-office="${id}" data-committee="${committee || ""}">${live.length ? "Assign to someone else" : "Assign"}</button>
          ${id === "head" ? html`<button type="button" class="t" data-do="give" data-office="deputy_head" data-committee="${committee}">Add a deputy head</button>` : ""}</div></div></details></li>`;
  };

  const old = seat("executive"), single = desk.offices.filter(o => !o.of_committee);
  const executive = single.filter(o => ["president", "vice_president", "general_secretary", "treasurer", "iads_delegate"].includes(o.id));
  const without = here.filter(p => p.live && !p.second_step).map(p => p.name), names = unique(without);
  const holders = unique(here.filter(p => p.live).map(p => p.person));

  app.show(html`<h1 tabindex="-1">Positions</h1>
    <p class="lead">Each position gives access to its own menu until the end of the term.</p>
    ${old.length ? html`<aside class="note">${icon("badge")}<p><b>${list(old.map(p => p.name))}</b> ${old.length === 1 ? "was an Executive Committee member" : "were Executive Committee members"} on the old page and ${old.length === 1 ? "has" : "have"} full access.
      Please assign the correct position below, then end this one.</p><span class="do">${old.map(p => p.mine ? "" : html`<button type="button" class="b line" data-do="end" data-id="${p.id}">End full access for ${p.name}</button>`)}</span></aside>` : ""}
    <section><h2 class="sub">Executive Committee</h2><ul class="items">${executive.map(o => row(o.id, null, o.name))}</ul></section>
    <section><h2 class="sub">Heads of committee</h2><ul class="items">${desk.committees.map(c => row("head", c.id, shorter(c.name)))}</ul></section>
    <section><h2 class="sub">Programs</h2><ul class="items">${single.filter(o => !executive.includes(o)).map(o => row(o.id, null, o.name))}</ul></section>
    <section><h2 class="sub">Two-step sign-in</h2><div class="offer"><p><b>${holders.length - names.length} of ${holders.length} board members use it.</b> ${!desk.two_step_from ? "It is optional at the moment."
        : desk.two_step_from <= desk.today ? `It has been required since ${dayYear(desk.two_step_from)}.` : `It will be required from ${dayYear(desk.two_step_from)}.`}${names.length ? html`<br>Not set up yet: ${list(names)}` : ""}</p>
      ${app.board.second_step.on ? html`<button type="button" class="b${desk.two_step_from ? " line" : ""}" data-do="require">${desk.two_step_from ? "Change the date" : "Make it required"}</button>`
        : html`<a class="b line" href="#step">Set up your own first</a>`}</div></section>`, {
    give: ({ office: id, committee }) => give(id, committee || null),
    async end({ id }) {
      const p = desk.positions.find(x => x.id === id), first = p.name.split(" ")[0];
      const done = await ask({ title: `End ${first}'s position?`, text: `${p.name} will lose access to this menu today${p.title === "Executive Committee" ? "" : ` and will no longer be ${p.title}`}. Their member account is not affected.`,
        yes: "End position", run: () => call("end_position", { p_id: id }) });
      if (done) { tell(`${p.name}'s position has ended.`); await app.changed(); }
    },
    async renew({ id }) {
      const p = desk.positions.find(x => x.id === id);
      await call("renew_position", { p_id: id });
      tell(`${p.name}'s position has been renewed for one year.`);
      await app.changed();
    },
    async phone({ id }) {
      const p = desk.positions.find(x => x.id === id), first = p.name.split(" ")[0];
      const done = await ask({ title: `Reset two-step sign-in for ${first}?`, text: "Please speak to them before you do this. Until they set it up again, only their password is needed to open the Board page.",
        yes: "Reset", run: () => call("reset_second_step", { p_person: p.person }) });
      if (done) { tell(`Two-step sign-in has been reset for ${p.name}. They can set it up again after signing in.`); await app.again(); }
    },
    async require() {
      const start = new Date(Date.parse(desk.today) + 2 * WEEK).toISOString().slice(0, 10);
      const done = await ask({ title: "Require two-step sign-in for the whole board",
        text: "From this date, board members need a code from their phone to open the Board page. Anyone who has not set it up will be guided through it when they sign in. Leave the date empty to make it optional.",
        fields: field("from", "Required from", desk.two_step_from || start, { type: "date", wide: true }), yes: "Save",
        run: v => call("require_second_step", { p_from: v.from || null }) });
      if (done) { tell("Changes saved."); await app.changed(); }
    },
  });

  // Members sends somebody here by name: #positions-give-<id>.
  if (rest.startsWith("give-")) {
    history.replaceState(null, "", "#positions");
    const person = desk.members.find(m => m.id === rest.slice(5));
    if (person) await give(null, null, person);
  }

  async function give(id, committee, person) {
    const label = m => `${m.name} (${m.email})`;
    const seats = [...desk.offices.filter(o => !o.of_committee).map(o => [o.id, o.name]), ...desk.committees.flatMap(c => [[`head:${c.id}`, title("head", c.id)], [`deputy_head:${c.id}`, title("deputy_head", c.id)]])];
    const term = Date.parse(desk.term_end) - Date.parse(desk.today) < 100 * 86400000;
    let chosen = person, office_id = id, of = committee;
    const done = await ask({
      title: id ? `Assign the position of ${title(id, committee)}` : `Assign a position to ${person.name}`,
      text: "They will have access to the menu of this position from the start date to the end date.",
      fields: html`${id ? html`${field("who", "Name or email", "", { wide: true, hint: "They need a LADS account with a confirmed email address.", attrs: html`list="members"` })}
          <datalist id="members">${desk.members.map(m => html`<option value="${label(m)}">`)}</datalist>` : choice("seat", "Position", [["", "Choose"], ...seats], "", { wide: true })}
        ${field("from", "Start date", desk.today, { type: "date" })}${field("until", "End date", desk.term_end, { type: "date", hint: term ? "" : "Positions normally end on 30 September, after the handover." })}`,
      yes: "Assign",
      run: async v => {
        if (id) {
          const wanted = v.who.toLowerCase(), found = desk.members.filter(m => label(m).toLowerCase() === wanted || m.email.toLowerCase() === wanted || m.name.toLowerCase() === wanted);
          if (found.length !== 1) throw new Error(found.length ? "More than one member has this name. Please choose one from the list." : "Please choose a member from the list. Type the first letters of their name.");
          chosen = found[0];
        } else {
          if (!v.seat) throw new Error("Please choose a position.");
          [office_id, of = null] = v.seat.split(":");
        }
        return call("give_position", { p_person: chosen.id, p_office: office_id, p_committee: of, p_starts: v.from || null, p_ends: v.until || null });
      },
    });
    if (done) { tell(`${chosen.name} has been assigned as ${title(office_id, of)}.`); await app.changed(); }
  }
}

/* --------------------------------------------------------------------- numbers */

export async function numbers(_, app) {
  const d = await call("desk_numbers");
  const sum = (rows, k) => rows.reduce((n, r) => n + Number(r[k]), 0);
  const accounts = sum(d.faculties, "accounts"), paid = sum(d.faculties, "paid"), held = sum(d.activities, "held"), came = sum(d.activities, "came");
  const faculty = { BAU: "Beirut Arab University", LU: "Lebanese University", USJ: "Université Saint-Joseph", Other: "Other faculties" };
  // Whoever has not said comes last, not between the fifth year and the postgraduates.
  d.classes.sort((x, y) => (x.name === "Not given") - (y.name === "Not given"));
  const both = rows => rows.map(r => ({ name: faculty[r.name] || r.name, is: r.paid, of: r.accounts }));
  const report = () => [`LADS statistics, ${dayYear(app.board.today)}`, "",
    `Paid members ${d.year}: ${paid}`, `Accounts: ${accounts}`, "",
    "Paid members by faculty", ...d.faculties.map(r => `${faculty[r.name] || r.name}: ${r.paid}`), "",
    "Paid members by year of study", ...d.classes.map(r => `${r.name}: ${r.paid}`), "",
    `Activities since ${dayYear(d.since)}: ${held}, with ${came} participants`, ...d.activities.map(r => `${shorter(r.name)}: ${r.held}, ${plural(r.came, "participant")}`)].join("\n");

  app.show(html`<h1 tabindex="-1">Statistics</h1>
    <p class="lead">Totals without names, for reports and the general assembly.</p>
    <ul class="big"><li><b>${paid}</b>paid members</li><li><b>${accounts}</b>accounts</li><li><b>${held}</b>${held === 1 ? "activity" : "activities"} this term</li><li><b>${came}</b>participants</li></ul>
    <div class="tools"><p class="hint">The black bar shows members who have paid for ${d.year}. The outline shows all accounts.</p><span class="more">
      <button type="button" class="t" data-do="report">${icon("copy")}Copy report</button></span></div>
    <section><h2 class="sub">By faculty</h2>${bars(both(d.faculties))}</section>
    <section><h2 class="sub">By year of study</h2>${bars(both(d.classes))}</section>
    <section><h2 class="sub">Activities since ${day(d.since)}</h2>${d.activities.length ? bars(d.activities.map(r => ({ name: shorter(r.name), is: r.held, more: plural(r.came, "participant") })))
      : html`<p class="hint">No activities have taken place this term yet.${d.coming ? ` ${d.coming} ${d.coming === 1 ? "is" : "are"} planned.` : ""}</p>`}</section>`, {
    report: () => copy(report(), "Report copied."),
  });
}

/* ------------------------------------------------------------------------- log */

const AREAS = [["", "All"], ["money", "Payments"], ["committees", "Applications and ideas"], ["activities", "Activities"], ["positions", "Positions"],
  ["idrp", "IDRP"], ["people", "Downloaded lists"], ["security", "Sign-in"]];
const OFFICE = { president: "President", vice_president: "Vice-President", general_secretary: "General Secretary", treasurer: "Treasurer", iads_delegate: "Delegate to IADS",
  head: "Head", deputy_head: "Deputy head", research_officer: "National Research Officer", journal_organiser: "Journal Club organizer", executive: "Executive Committee" };
const CHANGED = { title: "the name", committee_id: "the committee", starts_at: "the start time", ends_at: "the end time", location: "the location", capacity: "the capacity", members_only: "who can attend" };

/* One sentence per line of the log. `who` did it, `them` is who it was about. */
const SAYS = {
  payment_confirmed: (d, who, them) => html`${who} confirmed the dues of ${them}, ${money(d.usd)} by ${method(d.method)}.`,
  payment_refused: (d, who, them) => html`${who} asked ${them} for a new payment screenshot.${quote(d.note)}`,
  payment_reversed: (d, who, them) => html`${who} reversed the payment of ${them}.${quote(d.note)}`,
  paid_account_deleted: d => html`A paid account was deleted: ${money(d.usd)} by ${method(d.method)}, paid on ${day(d.paid_on)}. The payment still counts in the totals.`,
  reminders_sent: (d, who) => html`${who} sent ${plural(d.count, "reminder")} about the ${d.year} dues.`,
  application_accepted: (d, who, them, at) => html`${who} accepted the application of ${them} to ${at}.`,
  application_refused: (d, who, them, at) => html`${who} declined the application of ${them} to ${at}.`,
  team_left: (d, who, them, at) => html`${who} removed ${them} from the ${at} team.`,
  idea_approved: (d, who) => html`${who} approved the idea “${d.title}”.`,
  idea_declined: (d, who) => html`${who} declined the idea “${d.title}”.`,
  idea_implemented: (d, who) => html`${who} marked the idea “${d.title}” as done.`,
  activity_sent: (d, who) => html`${who} submitted “${d.title}” for approval.`,
  activity_published: (d, who) => html`${who} published “${d.title}”.`,
  activity_returned: (d, who) => html`${who} returned “${d.title}” for changes.`,
  activity_taken_down: (d, who) => html`${who} unpublished “${d.title}”.${quote(d.note)}`,
  activity_changed: (d, who) => html`${who} changed ${list(Object.keys(d.changes || {}).map(k => CHANGED[k] || k))} of “${d.title}”.`,
  position_given: (d, who, them, at) => html`${who} assigned ${them} as ${OFFICE[d.office]}${at ? `, ${at}` : ""}, from ${dayYear(d.from)} to ${dayYear(d.until)}.`,
  position_ended: (d, who, them, at) => html`${who} ended the position of ${them} as ${OFFICE[d.office]}${at ? `, ${at}` : ""}.`,
  position_renewed: (d, who, them, at) => html`${who} renewed the position of ${them} as ${OFFICE[d.office]}${at ? `, ${at}` : ""} until ${dayYear(d.until)}.`,
  second_step_required: (d, who) => d.from ? html`${who} made two-step sign-in required for the board from ${dayYear(d.from)}.` : html`${who} made two-step sign-in optional.`,
  second_step_reset: (d, who, them) => html`${who} reset ${them}'s two-step sign-in.`,
  list_downloaded: (d, who) => html`${who} downloaded the list “${d.list}” with ${plural(d.rows, "name")}.`,
  edition_opened: (d, who) => html`${who} created the edition ${d.name}.`,
  edition_closed: (d, who) => html`${who} closed the edition ${d.name} and deleted its contact details.`,
  step_ethics: (d, who) => html`${who} recorded the ethics approval for “${d.topic}”.`,
  step_published: (d, who) => html`${who} marked “${d.topic}” as published.`,
  people_imported: (d, who) => html`${who} added ${plural(d.added, "participant")} to the IDRP from an imported list.`,
  idrp_fees_changed: (d, who) => html`${who} set the fees for ${d.name}: ${money(d.local, d.currency)} for local participants and ${money(d.international, d.currency)} for international participants.`,
  idrp_fee_paid: (d, who) => html`${who} confirmed ${a(d.seat)} participant's fee for ${d.edition}, ${money(d.amount, d.currency)}.`,
  idrp_fee_waived: (d, who) => html`${who} waived ${a(d.seat)} participant's fee for ${d.edition}.`,
  idrp_fee_sent: (d, who) => html`${who} marked ${a(d.seat)} participant's fee for ${d.edition} as “to verify” again.`,
  idrp_fee_owed: (d, who) => html`${who} marked ${a(d.seat)} participant's fee for ${d.edition} as “not paid” again.`,
};
const quote = note => note ? html` <q>${note}</q>` : "";
const a = seat => seat === "local" ? "a local" : "an international";

export async function log(rest, app) {
  const all = app.opens("log");
  if (rest && !AREAS.some(([id]) => id === rest)) throw new Error("This page does not exist.");
  const area = all ? rest : "money", lines = await call("desk_log", { p_area: area || null });
  let more = lines.length === 60;

  const rows = () => {
    const days = [];
    for (const l of lines) {
      const on = weekday(l.at);
      if (days.at(-1)?.on !== on) days.push({ on, at: l.at, lines: [] });
      days.at(-1).lines.push(l);
    }
    return html`${days.map(d => html`<section><h2 class="sub">${d.on}</h2><ul class="log">${d.lines.map(l => {
      const who = html`<b>${l.by || (l.by_sql ? "The database" : "A deleted account")}</b>`, them = html`<b>${l.person || "a deleted account"}</b>`;
      const says = SAYS[l.what];
      return html`<li><time datetime="${l.at}">${clock(l.at)}</time><span>${says ? says(l.detail || {}, who, them, l.committee && shorter(app.board.committees[l.committee]))
        : html`${who}: ${l.what.replace(/_/g, " ")}.`}</span></li>`; })}</ul></section>`)}
      ${more ? html`<div class="go"><button type="button" class="b line" data-do="older">Show older entries</button></div>` : ""}`;
  };

  app.show(html`<header class="top"><h1 tabindex="-1">${all ? "Log" : "Payments log"}</h1>${all ? html`<label class="yr"><span class="vh">Show</span><span class="sel"><select data-on="area" data-key="area">${AREAS.map(([id, name]) =>
      html`<option value="${id}"${id === area ? html` selected` : ""}>${name}</option>`)}</select>${icon("down")}</span></label>` : ""}</header>
    <p class="lead">Actions taken by board members. Entries cannot be edited.</p>
    ${lines.length ? html`<div id="rows">${rows()}</div>` : empty("No entries yet")}`, {
    area: v => app.go(v ? `#log-${v}` : "#log"),
    async older() {
      const next = await call("desk_log", { p_area: area || null, p_before: lines.at(-1).id });
      more = next.length === 60;
      lines.push(...next);
      document.getElementById("rows").innerHTML = rows().text;
    },
  });
}
