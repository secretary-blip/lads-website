/* =============================================================================
   LADS Board page: the committees
   A head's own desk: who applied, what members suggested, the activities, the
   team, and who offered to help. The Executive Committee sees the same desk
   for all nine, a smile of nine teeth to get there, and what waits for its
   approval.
   ========================================================================== */

import { call } from "./board-data.js";
import { html, square, tooth, icon, tabs, facts, empty, reach, field, area, choice, seg, typed, ask, tell, copy, emails,
         saveList, inkIn, plural, list, studies, shorter, day, dayYear, when, weekday, clock, dateBox, ago,
         toInput, fromInput } from "./board-ui.js";

const first = name => name.split(" ")[0];
const open = x => ["submitted", "under_review"].includes(x.status);
const total = waiting => Object.values(waiting || {}).reduce((sum, n) => sum + Number(n), 0);
const slug = id => id.replace(/_/g, "-");
/* The general assembly and a few others belong to no committee. */
const named = (app, id) => id ? shorter(app.board.committees[id]) : "All of LADS";

/* What the last tab of each committee's desk is about. */
const HELP = {
  scientific: "Researchers", fundraising: "Sponsor contacts", exchange: "Interested in exchange",
  training: "Interested in training", public_health: "Campaign volunteers", voluntary: "Volunteers",
  activities: "Event helpers", editorial: "Designers and writers", social_media: "Content creators",
};
export const helpers = id => HELP[id] || "Interested members";

/* ------------------------------------------------------------ all nine at once */

/** Nine teeth in a smile. A red number waits, and a tooth in black is clear. */
export function smile(all) {
  return html`<ul class="smile">${all.map(c => { const n = total(c.waiting); return html`<li><a href="#committee-${slug(c.id)}">
    ${tooth(c.id, { clear: !n, n })}<span>${shorter(c.name)}<i class="vh">${n ? `, ${n} waiting` : ", nothing waiting"}</i></span></a></li>`; })}</ul>`;
}

export async function committees(_, app) {
  const { committees: all, general } = await call("desk_committees"), n = all.reduce((sum, c) => sum + total(c.waiting), 0);
  const without = all.filter(c => !c.heads.length);
  app.show(html`<h1 tabindex="-1">Committees</h1>
    <p class="lead">${n ? `${plural(n, "item")} ${n === 1 ? "is" : "are"} waiting for the heads of committee.` : "Nothing is waiting for the heads of committee."}</p>
    ${smile(all)}
    ${without.length ? html`<aside class="note">${icon("badge")}<p><b>No head of committee: ${list(without.map(c => shorter(c.name)))}.</b>
      You can answer their applications and ideas until the position is filled.</p>${app.opens("positions") ? html`<a class="b line" href="#positions">Assign a head</a>` : ""}</aside>` : ""}
    <ul class="rows nine">${all.map(c => { const waits = total(c.waiting); return html`<li><span><b><a href="#committee-${slug(c.id)}">${shorter(c.name)}</a></b>${
      c.heads.length ? list(c.heads) : html`<em>No head of committee</em>`}</span>
      <i>${waits ? html`<strong>${waits} waiting</strong>` : "Nothing waiting"}${c.late ? html`<em>${c.late} for more than two weeks</em>` : ""}</i>
      <i>${plural(c.team, "team member")}<br>${plural(c.this_term, "activity", "activities")} this term</i>
      <i>${c.next ? html`Next: ${c.next.title}<br>${day(c.next.starts_at)}` : "No upcoming activity"}</i></li>`; })}</ul>
    <section><h2 class="sub">General activities</h2><div class="tools"><p class="hint">Activities that are not run by one committee, such as the general assembly.</p>
      <span class="more"><a class="t" href="#activity-new-lads">${icon("plus")}New activity</a></span></div>
      ${general.length ? html`<ul class="up">${general.map(a => line(a, a.state !== "published" ? STATE[a.state] : held(a) ? came(a) : going(a)))}</ul>` : ""}</section>`);
}

/* ---------------------------------------------------------------- one committee */

const DRAFTED = ["draft", "returned", "waiting"];
const held = a => new Date(a.ends_at || a.starts_at) < new Date();
/* The same rule as committee_waiting() in the database. */
const unmarked = a => a.state === "published" && a.going && !a.marked && new Date(a.starts_at) < new Date()
  && Date.now() - new Date(a.starts_at) < 45 * 86400000;

/* Kept while moving between the tabs of one desk. */
let chosen = {}, idea = null;

export async function committee({ id, tab }, app) {
  if (!id) throw new Error("This committee does not exist.");
  const desk = await call("desk_committee", { p_committee: id }), at = `#committee-${slug(id)}-`, w = desk.waiting;
  const view = { applications, ideas, activities, team, help }[tab || "applications"];
  if (!view) throw new Error("This page does not exist.");
  if (chosen.of !== id) chosen = { of: id };

  const lists = [
    { href: at + "applications", name: "Applications", n: w.applications, red: true, on: view === applications },
    { href: at + "ideas", name: "Ideas", n: w.ideas, red: true, on: view === ideas },
    { href: at + "activities", name: "Activities", n: w.returned + w.attendance || undefined, red: true, on: view === activities },
    { href: at + "team", name: "Team", n: desk.team.length, on: view === team },
    { href: at + "help", name: helpers(id), n: desk.interested.length, on: view === help }];
  const made = view(desk, app);
  app.show(html`<header class="top mine">${tooth(id, { clear: !total(w) })}<div><h1 tabindex="-1">${shorter(desk.name)}</h1>
      <p>${desk.heads.length ? list(desk.heads.map(h => h.office === "Head" ? h.name : `${h.name} (deputy)`)) : "This committee has no head at the moment."}</p></div></header>
    <h2 class="vh">${lists.find(l => l.on).name}</h2>
    ${tabs(desk.name, lists)}
    ${made.markup}`, made.actions);
  // The one that has waited longest is already open.
  if (view === applications || view === ideas) document.querySelector(".items details")?.setAttribute("open", "");
}

const oldest = rows => [...rows].sort((a, b) => a.at.localeCompare(b.at));

/* --------------------------------------------------------------- applications */

function applications(desk, app) {
  const waiting = oldest(desk.applications.filter(open)), answered = desk.applications.filter(a => !open(a));
  const who = id => desk.applications.find(a => a.id === id);

  const answer = async (a, preset, row) => {
    const deputy = a.kind === "workforce" && desk.may_deputy;
    const done = await ask({
      title: preset === "accepted" ? `Accept ${first(a.name)}'s application?` : preset === "rejected" ? `Decline ${first(a.name)}'s application?` : `Change your answer to ${first(a.name)}`,
      text: "Your answer appears on their account page. The website does not send an email about it, so please let them know as well.",
      fields: html`${preset ? "" : seg("answer", "Your answer", [["accepted", "Accept"], ["rejected", "Decline"]], a.status === "accepted" ? "rejected" : "accepted")}
        ${preset === "accepted" && deputy ? seg("as", "Role in the committee", [["deputy", "Deputy head"], ["team", "Team member"]], "deputy") : ""}
        ${area("note", "Message to the applicant (optional)", a.note || "", { rows: 3 })}`,
      yes: preset === "accepted" ? "Accept" : preset === "rejected" ? "Decline" : "Save",
      run: async v => {
        const p_answer = preset || v.answer;
        await call("decide_application", { p_id: a.id, p_answer, p_note: v.note || null });
        if (p_answer !== "accepted") return "sent";
        if (v.as !== "deputy") return "joined";
        // The answer already stands, so a refusal here is said and not undone.
        try { await call("give_position", { p_person: a.person, p_office: "deputy_head", p_committee: desk.id }); return "deputy"; }
        catch (x) { return x.message; }
      },
    });
    if (!done) return;
    await inkIn(row);
    if (["sent", "joined", "deputy"].includes(done)) tell({ sent: "Answer saved.", joined: `${a.name} has been added to the team.`,
      deputy: `${a.name} is now your deputy head and can open this page.` }[done]);
    else tell(`${a.name} has been added to the team, but could not be made deputy head. ${done}`, true);
    await app.changed();
  };

  return {
    markup: html`${waiting.length ? html`<ul class="items">${waiting.map(a => html`<li><details data-key="${a.id}">
      <summary>${square()}<span><b>${a.name}</b>${studies(a)}</span><i>${a.kind === "workforce" ? "Deputy head, " : ""}${ago(a.at)}</i>${icon("down")}</summary>
      <div class="in"><h3>Motivation</h3><p class="words">${a.why || "Not provided"}</p>
        ${a.experience ? html`<h3>Experience</h3><p class="words">${a.experience}</p>` : ""}
        ${facts([["Applied for", `${a.kind === "workforce" ? "Deputy head" : "Team member"}, ${a.cycle}`], ["Dues", a.member ? "Paid" : "Not paid"],
          ["Phone", a.phone], ["Email", a.email], ["Your message", a.note]])}
        ${a.mine ? html`<p class="hint">This is your own application, so another officer has to answer it.</p>` : html`<div class="go">
          <button type="button" class="b" data-do="accept" data-id="${a.id}">Accept</button>
          <button type="button" class="t" data-do="refuse" data-id="${a.id}">Decline</button>
          ${a.status === "submitted" ? html`<button type="button" class="t" data-do="reading" data-id="${a.id}">Mark as under review</button>` : html`<span class="hint">Marked as under review</span>`}</div>`}
      </div></details></li>`)}</ul>` : empty("No applications waiting", "New applications will appear here.")}
      ${answered.length ? html`<details class="old" data-key="answered"><summary>Answered in the last 12 months<i>${answered.length}</i>${icon("down")}</summary>
        <ul class="rows">${answered.map(a => html`<li><span><b>${a.name}</b>${studies(a)}${a.note ? html`<q>${a.note}</q>` : ""}</span>
          <i>${a.status === "accepted" ? "Accepted" : "Declined"}${a.decided_at ? html`<br>${dayYear(a.decided_at)}` : ""}</i>
          ${a.mine ? "" : html`<span class="do"><button type="button" class="t" data-do="again" data-id="${a.id}">Change</button></span>`}</li>`)}</ul></details>` : ""}`,
    actions: {
      accept: ({ id }, el) => answer(who(id), "accepted", el.closest("li")),
      refuse: ({ id }, el) => answer(who(id), "rejected", el.closest("li")),
      again: ({ id }) => answer(who(id)),
      async reading({ id }) {
        await call("decide_application", { p_id: id, p_answer: "under_review" });
        tell(`${first(who(id).name)}'s application is marked as under review. They can see this on their account page.`);
        await app.again();
      },
    },
  };
}

/* ---------------------------------------------------------------------- ideas */

const ideaItem = i => html`<li><details data-key="${i.id}">
  <summary>${square()}<span><b>${i.title}</b>${i.name}${i.university ? `, ${i.university}` : ""}</span><i>${ago(i.at)}</i>${icon("down")}</summary>
  <div class="in"><p class="words">${i.summary}</p>${i.needs ? html`<h3>What is needed</h3><p class="words">${i.needs}</p>` : ""}
    ${facts([["Email", i.email], ["Your message", i.note]])}
    ${i.mine ? html`<p class="hint">This is your own idea, so another officer has to answer it.</p>` : html`<div class="go">
      <button type="button" class="b" data-do="take" data-id="${i.id}">Approve</button>
      <button type="button" class="t" data-do="decline" data-id="${i.id}">Decline</button>
      ${i.status === "submitted" ? html`<button type="button" class="t" data-do="readingIdea" data-id="${i.id}">Mark as under review</button>` : html`<span class="hint">Marked as under review</span>`}</div>`}
  </div></details></li>`;

function ideaActions(all, app, then = "Idea approved.") {
  const which = id => all.find(i => i.id === id);
  const answer = async (id, p_answer, row) => {
    const i = which(id), done = await ask({
      title: p_answer === "approved" ? "Approve this idea?" : "Decline this idea?",
      text: `${first(i.name)} will see your answer on their account page.`,
      fields: area("note", p_answer === "approved" ? "Next steps (optional)" : "Message to the member (optional)", i.note || "", { rows: 3 }),
      yes: p_answer === "approved" ? "Approve" : "Decline",
      run: v => call("decide_idea", { p_id: id, p_answer, p_note: v.note || null }),
    });
    if (!done) return;
    await inkIn(row);
    tell(p_answer === "approved" ? then : "Answer saved.");
    await app.changed();
  };
  return {
    take: ({ id }, el) => answer(id, "approved", el.closest("li")),
    decline: ({ id }, el) => answer(id, "declined", el.closest("li")),
    async readingIdea({ id }) {
      await call("decide_idea", { p_id: id, p_answer: "under_review" });
      tell(`${first(which(id).name)}'s idea is marked as under review. They can see this on their account page.`);
      await app.again();
    },
    async finished({ id }) {
      await call("decide_idea", { p_id: id, p_answer: "implemented" });
      tell(`The idea is marked as done. ${first(which(id).name)} can see this on their account page.`);
      await app.again();
    },
    plan({ id, at }) { idea = which(id); app.go(`#activity-new-${at}`); },
  };
}

const takenOn = (taken, at) => taken.length ? html`<section><h2 class="sub">Approved ideas</h2><ul class="rows">${taken.map(i => html`<li>
  <span><b>${i.title}</b>Suggested by ${i.name}</span><span class="do"><button type="button" class="t" data-do="plan" data-id="${i.id}" data-at="${at}">Create an activity</button>
  <button type="button" class="t" data-do="finished" data-id="${i.id}">Mark as done</button></span></li>`)}</ul></section>` : "";

function ideas(desk, app) {
  const waiting = oldest(desk.ideas.filter(open)), taken = desk.ideas.filter(i => i.status === "approved");
  const rest = desk.ideas.filter(i => ["declined", "implemented"].includes(i.status));
  return {
    markup: html`${waiting.length ? html`<ul class="items">${waiting.map(ideaItem)}</ul>` : empty("No new ideas", "Ideas that members suggest for this committee will appear here.")}
      ${takenOn(taken, slug(desk.id))}
      ${rest.length ? html`<details class="old" data-key="answered"><summary>Answered in the last 12 months<i>${rest.length}</i>${icon("down")}</summary>
        <ul class="rows">${rest.map(i => html`<li><span><b>${i.title}</b>Suggested by ${i.name}${i.note ? html`<q>${i.note}</q>` : ""}</span><i>${i.status === "declined" ? "Declined" : "Done"}</i></li>`)}</ul></details>` : ""}`,
    actions: ideaActions(desk.ideas, app, "Idea approved. You can create an activity from it under Approved ideas."),
  };
}

/* ----------------------------------------------------------------- activities */

const line = (a, says) => html`<li><a href="#activity-${a.id}">${dateBox(a.starts_at)}<span><b>${a.title}</b>${weekday(a.starts_at)}, ${clock(a.starts_at)}${
  a.location ? `, ${a.location}` : ""}${a.state === "returned" && a.note ? html`<em>${a.note}</em>` : ""}</span><i>${says}</i></a></li>`;
const going = a => `${a.going}${a.capacity ? ` of ${a.capacity}` : ""} registered`;
const came = a => a.marked ? `${a.came} attended` : a.going ? "Attendance not recorded" : "No registrations";

function activities(desk) {
  const soonest = rows => rows.sort((a, b) => a.starts_at.localeCompare(b.starts_at)), all = desk.activities;
  const parts = [
    ["Returned for changes", soonest(all.filter(a => a.state === "returned")), () => "Edit it and submit it again"],
    ["Attendance to record", all.filter(unmarked), a => `${a.going} registered`],
    ["Drafts", soonest(all.filter(a => a.state === "draft")), () => "Not submitted yet"],
    ["Waiting for approval", soonest(all.filter(a => a.state === "waiting")), a => `Submitted ${ago(a.sent_at)}`],
    ["Upcoming", soonest(all.filter(a => a.state === "published" && !held(a) && !unmarked(a))), going],
    ["Past activities, last 12 months", all.filter(a => a.state === "published" && held(a) && !unmarked(a)), came],
  ].filter(([, rows]) => rows.length);
  return { markup: html`<div class="tools"><p class="hint">${desk.may_publish ? "Activities you publish appear on the website immediately."
      : "The Executive Committee approves each activity before it appears on the website. Changes to a published activity appear immediately."}</p><span class="more"><a class="b" href="#activity-new-${slug(desk.id)}">${icon("plus")}New activity</a></span></div>
    ${parts.length ? parts.map(([name, rows, says]) => html`<section><h2 class="sub">${name}</h2><ul class="up">${rows.map(a => line(a, says(a)))}</ul></section>`)
      : empty("No activities yet", "Create one with a name and a date. It is not visible on the website until it is published.")}` };
}

/* ----------------------------------------------------------------------- team */

function team(desk, app) {
  const who = id => desk.team.find(p => p.id === id);
  const rank = p => p.head ? 0 : p.deputy ? 1 : 2;
  const rows = [...desk.team].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  return {
    markup: rows.length ? html`<div class="tools"><p class="hint">New team members come from the applications you accept.</p><span class="more">
        <button type="button" class="t" data-do="emails">${icon("copy")}Copy emails</button><button type="button" class="t" data-do="save">${icon("save")}Download list</button></span></div>
      <ul class="rows">${rows.map(p => html`<li><span><b>${p.name}${p.head ? html`<mark>Head</mark>` : p.deputy ? html`<mark>Deputy</mark>` : ""}</b>${studies(p)}</span>
        <i>${p.member ? "Dues paid" : "Dues not paid"}</i>${reach(p)}
        ${p.mine || p.head ? "" : html`<span class="do">${desk.may_deputy ? html`<button type="button" class="t" data-do="${p.deputy ? "undeputy" : "deputy"}" data-id="${p.id}">${
          p.deputy ? "Remove as deputy" : "Make deputy head"}</button>` : ""}${p.deputy ? "" : html`<button type="button" class="t" data-do="out" data-id="${p.id}">Remove from team</button>`}</span>`}</li>`)}</ul>`
      : empty("No team members yet", "Members appear here when you accept their application."),
    actions: {
      async emails() { const all = emails(rows); await copy(all.join(", "), `${plural(all.length, "address", "addresses")} copied. Please paste them in the Bcc field of your email.`); },
      async save() {
        await saveList(`${shorter(desk.name)} team`, ["Name", "Email", "Phone", "University", "Class", "Position", "Dues"],
          rows.map(p => [p.name, p.email, p.phone, p.university, p.class, p.head ? "Head" : p.deputy ? "Deputy head" : "", p.member ? "Paid" : "Not paid"]));
        tell(`${plural(rows.length, "name")} downloaded. Please delete the file when you no longer need it, because it contains personal details.`);
      },
      async deputy({ id }) {
        const p = who(id), done = await ask({ title: `Make ${first(p.name)} deputy head?`,
          text: "They will be able to open this page and see the same lists as you until the end of your term. You can remove them at any time.",
          yes: "Make deputy head", run: () => call("give_position", { p_person: id, p_office: "deputy_head", p_committee: desk.id }) });
        if (done) { tell(`${p.name} is now deputy head.`); await app.changed(); }
      },
      async undeputy({ id }) {
        const p = who(id), done = await ask({ title: `Remove ${first(p.name)} as deputy head?`, text: "They stay in the team, but they can no longer open this page.",
          yes: "Remove", run: () => call("end_position", { p_id: p.deputy }) });
        if (done) { tell(`${p.name} is no longer deputy head.`); await app.changed(); }
      },
      async out({ id }) {
        const p = who(id), done = await ask({ title: `Remove ${first(p.name)} from the team?`, text: "They keep their account and their membership, and they can apply again.",
          yes: "Remove", run: () => call("leave_team", { p_person: id, p_committee: desk.id }) });
        if (done) { tell(`${p.name} has been removed from the team.`); await app.again(); }
      },
    },
  };
}

/* -------------------------------------------------------------- who can help */

/* The survey's questions as a head needs them: the name to show, and whether
   it is worth choosing by. The choices come from the answers themselves, so a
   new option in the survey appears here without a change. */
const ASKED = {
  volunteering: [["regions", "Region", 1], ["transport", "Own transport", 1], ["can_help", "Can help with", 1], ["area", "Lives in"], ["before", "Previous LADS experience"]],
  public_health: [["availability", "Available", 1], ["kinds", "Interested in", 1]],
  exchange: [["clinical", "Clinical years", 1], ["passport", "Passport", 1], ["languages", "Languages"]],
  fundraising: [["contacts", "Contacts", 1], ["comfort", "Comfortable contacting sponsors", 1]],
  content: [["skills", "Skills", 1], ["portfolio", "Portfolio"]],
  research: [["experience", "Research experience", 1]],
};
const many = v => Array.isArray(v) ? v : v ? [v] : [];
/* Somebody who would travel anywhere belongs in every region's list. */
const fits = (have, want) => !want || have.includes(want) || have.includes("Anywhere");
const link = v => /^https?:\/\//i.test(v) ? html`<a href="${v}" target="_blank" rel="noopener noreferrer">${v.replace(/^https?:\/\/(www\.)?/i, "")}</a>` : v;

function help(desk, app) {
  const questions = Object.keys(ASKED).flatMap(key => ASKED[key].map(([name, label, choose]) => ({ key, name, label, choose })))
    .filter(q => desk.interested.some(p => many(p.answers[q.key]?.[q.name]).length));
  const said = (p, q) => many(p.answers[q.key]?.[q.name]);
  const filters = questions.filter(q => q.choose).map(q => ({ ...q, options: [...new Set(desk.interested.flatMap(p => said(p, q)))].sort() }))
    .filter(q => q.options.length > 1);
  const shown = () => desk.interested.filter(p => filters.every(q => fits(said(p, q), chosen[q.name])));
  const rows = () => {
    const people = shown();
    return html`<p class="count" role="status">${plural(people.length, "person", "people")}</p>${people.length ? html`<ul class="items people">${people.map(p => html`<li><details data-key="${p.email}">
      <summary>${square({ done: p.in_team })}<span><b>${p.name}${p.in_team ? html`<mark>In your team</mark>` : ""}</b>${studies(p)}</span><i>${questions.length ? said(p, questions[0]).join(", ") : ""}</i>${icon("down")}</summary>
      <div class="in">${facts([...questions.map(q => { const v = said(p, q); return [q.label, v.length ? (q.name === "portfolio" ? link(v[0]) : v.join(", ")) : ""]; }), ["Phone", p.phone], ["Email", p.email]])}
        <div class="go">${reach(p)}</div></div></details></li>`)}</ul>` : html`<p class="hint">No members match these filters.</p>`}`;
  };
  return {
    markup: desk.interested.length ? html`<p class="hint">These members chose this subject in the interests survey. Please contact them only about it.</p>
      <div class="tools"><div class="filters">${filters.map(q => choice(q.name, q.label, [["", "Any"], ...q.options.map(o => [o, o])], chosen[q.name] || "", { on: "filter" }))}</div>
        <span class="more"><button type="button" class="t" data-do="emails">${icon("copy")}Copy emails</button><button type="button" class="t" data-do="save">${icon("save")}Download list</button></span></div>
      <div id="rows">${rows()}</div>` : empty("No members yet", "Members who choose this subject in the interests survey will appear here."),
    actions: {
      filter: (value, el) => { chosen[el.name] = value; document.getElementById("rows").innerHTML = rows().text; },
      async emails() { const all = emails(shown()); await copy(all.join(", "), `${plural(all.length, "address", "addresses")} copied. Please paste them in the Bcc field of your email.`); },
      async save() {
        const people = shown();
        await saveList(`${shorter(desk.name)} ${helpers(desk.id).toLowerCase()}`, ["Name", "Email", "Phone", "University", "Class", ...questions.map(q => q.label)],
          people.map(p => [p.name, p.email, p.phone, p.university, p.class, ...questions.map(q => said(p, q).join("; "))]));
        tell(`${plural(people.length, "name")} downloaded. Please delete the file when you no longer need it, because it contains personal details.`);
      },
    },
  };
}

/* --------------------------------------------------------------- one activity */

const CATEGORY = ["Free care", "Prevention & education", "Student development", "Community & humanitarian", "Governance & internal"];
const STATE = { draft: "Draft", returned: "Returned for changes", waiting: "Waiting for approval", published: "Published" };

export async function activity(rest, app) {
  if (rest.startsWith("new-")) {
    const id = Object.keys(app.board.committees).find(c => slug(c) === rest.slice(4)) || null;
    if (!id && rest !== "new-lads") throw new Error("This committee does not exist.");
    const from = idea || {}; idea = null;
    return form({ committee: id, title: from.title, summary: from.summary, members_only: true, state: "draft", may_publish: app.opens("approvals") }, app);
  }
  if (rest.startsWith("edit-")) return form(await call("desk_activity", { p_id: rest.slice(5) }), app);

  const a = await call("desk_activity", { p_id: rest }), live = a.state === "published";
  const [back, home] = !a.committee ? ["#committees", "Committees"]
    : a.state === "waiting" && a.may_publish && !app.leads(a.committee) ? ["#approvals", "Approvals"]
    : [`#committee-${slug(a.committee)}-activities`, named(app, a.committee)];
  const there = () => a.people.filter(p => p.attended).length;
  const count = () => `${there()} of ${a.people.length} attended`;

  app.show(html`<p class="crumb"><a href="${back}">${icon("back")}${home}</a></p>
    <header class="top"><h1 class="long" tabindex="-1">${a.title}</h1><p class="state ${a.state}">${STATE[a.state]}</p></header>
    ${a.note && ["returned", "draft"].includes(a.state) ? html`<aside class="note">${icon("edit")}<p><b>${a.state === "returned" ? "Requested changes:" : "Reason for unpublishing:"}</b> ${a.note}</p></aside>` : ""}
    ${facts([["When", when(a.starts_at, a.ends_at)], ["Location", a.location || "Not set"], ["Organized by", named(app, a.committee)],
      ["Capacity", a.capacity ? `${a.capacity} (${a.going} registered)` : `No limit${a.going ? ` (${a.going} registered)` : ""}`], ["Open to", a.members_only ? "Paid members only" : "Everyone"],
      ["Registration", [a.registration_opens && `opens ${weekday(a.registration_opens)}, ${clock(a.registration_opens)}`,
        a.registration_closes && `closes ${weekday(a.registration_closes)}, ${clock(a.registration_closes)}`].filter(Boolean).join(", ")],
      ["Category", a.category], ["Submitted by", a.sent_at && `${a.sent_by || "A deleted account"}, ${ago(a.sent_at)}`]])}
    ${a.summary ? html`<p class="words">${a.summary}</p>` : html`<p class="hint">There is no description yet.</p>`}
    <div class="go">${live ? html`<a class="b line" href="event.html?e=${encodeURIComponent(a.slug)}" target="_blank" rel="noopener">View on the website${icon("away")}</a>`
        : a.may_publish ? html`<button type="button" class="b" data-do="publish">Publish</button>`
        : a.state === "returned" ? html`<a class="b" href="#activity-edit-${a.id}">Edit</a><button type="button" class="t" data-do="send">Submit again without changes</button>`
        : a.state === "waiting" ? "" : html`<button type="button" class="b" data-do="send">Submit for approval</button>`}
      ${a.state === "returned" && !a.may_publish ? "" : html`<a class="t" href="#activity-edit-${a.id}">Edit</a>`}
      ${live ? html`<button type="button" class="t" data-do="down">Unpublish</button>`
        : a.may_publish && a.state === "waiting" ? html`<button type="button" class="t" data-do="back">Return for changes</button>`
        : a.state !== "waiting" && !a.going ? html`<button type="button" class="t" data-do="drop">Delete</button>` : ""}
      ${a.state === "waiting" && !a.may_publish ? html`<span class="hint">This activity is waiting for approval by the Executive Committee. You can still edit it.</span>` : ""}</div>
    ${a.people.length ? html`<section><h2 class="sub">${a.attendance_open ? "Attendance" : "Registrations"}</h2>
      <div class="tools"><p class="hint" id="count" role="status">${a.attendance_open ? html`${count()}. Tick everyone who attended.` : `${plural(a.people.length, "person", "people")}. You can record attendance from the day of the activity.`}</p>
        <span class="more"><button type="button" class="t" data-do="emails">${icon("copy")}Copy emails</button><button type="button" class="t" data-do="save">${icon("save")}Download list</button></span></div>
      <ul class="rows ticks">${a.people.map(p => html`<li>${a.attendance_open ? html`<button type="button" class="tick" data-do="there" data-id="${p.id}" data-key="t${p.id}"
        aria-pressed="${p.attended ? "true" : "false"}" aria-label="${p.name} attended">${square({ done: true })}</button>` : ""}<span><b>${p.name}</b>${studies(p)}</span>${reach(p)}</li>`)}</ul></section>`
      : live ? html`<p class="hint">No one has registered yet.</p>` : ""}`, {
    async send() { await call("send_activity", { p_id: a.id }); tell("Submitted to the Executive Committee for approval."); await app.changed(); },
    async publish() {
      const done = await ask({ title: "Publish this activity?", text: `“${a.title}” will appear on the website immediately, and members will be able to register.`, yes: "Publish",
        run: () => call("decide_activity", { p_id: a.id, p_publish: true }) });
      if (done) { tell("The activity is published."); await app.changed(); }
    },
    back: () => sendBack(a, app),
    async down() {
      const done = await ask({ title: "Unpublish this activity?", text: "Registrations are kept. The website does not notify anyone, so please contact the participants if the activity is cancelled.",
        fields: area("why", "Reason", "", { rows: 2 }), yes: "Unpublish", run: v => call("take_down_activity", { p_id: a.id, p_reason: v.why }) });
      if (done) { tell("The activity is unpublished and saved as a draft."); await app.changed(); }
    },
    async drop() {
      const done = await ask({ title: "Delete this draft?", text: "This cannot be undone.", yes: "Delete", run: () => call("drop_draft", { p_id: a.id }) });
      if (done) { tell("Draft deleted."); app.refresh(); app.go(back); }
    },
    async there({ id }, el) {
      const p = a.people.find(x => x.id === id);
      await call("mark_attendance", { p_registration: id, p_there: !p.attended });
      p.attended = !p.attended;
      el.setAttribute("aria-pressed", String(p.attended));
      document.getElementById("count").textContent = count() + ".";
      if (there() === 1) app.refresh();
    },
    async emails() { const all = emails(a.people); await copy(all.join(", "), `${plural(all.length, "address", "addresses")} copied. Please paste them in the Bcc field of your email.`); },
    async save() {
      await saveList(a.title, ["Name", "Email", "Phone", "University", "Class", "Attended"], a.people.map(p => [p.name, p.email, p.phone, p.university, p.class,
        p.attended ? "Yes" : p.attended === false ? "No" : ""]));
      tell(`${plural(a.people.length, "name")} downloaded. Please delete the file when you no longer need it, because it contains personal details.`);
    },
  });
}

async function sendBack(a, app) {
  const done = await ask({ title: "Return this activity for changes?", text: `${a.sent_by ? first(a.sent_by) : "The head of committee"} will see your message, edit the activity and submit it again.`,
    fields: area("note", "What should change", "", { rows: 4 }), yes: "Return", run: v => call("decide_activity", { p_id: a.id, p_publish: false, p_note: v.note }) });
  if (done) { tell("The activity has been returned for changes."); await app.changed(); }
}

/* Everything about one activity on one page, so nothing is asked twice. */
function form(a, app) {
  const live = a.state === "published";
  const home = a.id ? `#activity-${a.id}` : a.committee ? `#committee-${slug(a.committee)}-activities` : "#committees";
  app.show(html`<p class="crumb"><a href="${home}">${icon("back")}${a.id ? a.title : a.committee ? named(app, a.committee) : "Committees"}</a></p>
    <h1 tabindex="-1">${a.id ? "Edit activity" : "New activity"}</h1>
    ${live ? html`<p class="hint">This activity is published. Your changes will appear on the website immediately.</p>` : ""}
    <form class="form" data-do="keep" novalidate>
      ${field("title", "Name", a.title, { wide: true, attrs: html`maxlength="160"` })}
      ${field("starts_at", "Starts", toInput(a.starts_at), { type: "datetime-local" })}
      ${field("ends_at", "Ends", toInput(a.ends_at), { type: "datetime-local" })}
      ${field("location", "Location", a.location, { wide: true, attrs: html`maxlength="300"` })}
      ${area("summary", "Description", a.summary, { rows: 5, hint: "Who can attend, what will happen and what to bring." })}
      ${a.may_publish ? choice("committee_id", "Organized by", [["", "All of LADS"], ...Object.entries(app.board.committees).map(([id, name]) => [id, shorter(name)])], a.committee || "", { wide: true }) : ""}
      ${field("capacity", "Capacity", a.capacity, { type: "number", hint: "Leave empty for no limit.", attrs: html`min="1" inputmode="numeric"` })}
      ${choice("category", "Category", [["", "Choose"], ...CATEGORY.map(c => [c, c])], a.category)}
      ${seg("members_only", "Open to", [["true", "Paid members only"], ["false", "Everyone"]], String(a.members_only))}
      <details class="fd wide old"${a.registration_opens || a.registration_closes ? html` open` : ""}><summary>Registration opening and closing times (optional)${icon("down")}</summary><div class="form">
        ${field("registration_opens", "Registration opens", toInput(a.registration_opens), { type: "datetime-local", hint: "If empty, registration opens when the activity is published." })}
        ${field("registration_closes", "Registration closes", toInput(a.registration_closes), { type: "datetime-local", hint: "If empty, registration closes when the activity starts." })}</div></details>
      <div class="go wide"><button type="submit" class="b">${live ? "Save changes" : "Save draft"}</button>
        ${live || a.state === "waiting" ? "" : html`<button type="button" class="t" data-do="on">${a.may_publish ? "Save and publish" : "Save and submit for approval"}</button>`}</div>
    </form>`, {
    async keep(v) { const id = await save(v); tell(live ? "Changes saved and published." : a.state === "waiting" ? "Changes saved." : "Draft saved."); app.refresh(); app.go(`#activity-${id}`); },
    async on(_, el) {
      const id = await save(typed(el.form));
      // Saved already, so what follows opens the page it was saved to even if
      // the next step is refused.
      try {
        if (a.may_publish) await call("decide_activity", { p_id: id, p_publish: true });
        else await call("send_activity", { p_id: id });
        tell(a.may_publish ? "The activity is published." : "Submitted to the Executive Committee for approval.");
      } catch (x) { tell(x.message, true); }
      app.refresh(); app.go(`#activity-${id}`);
    },
  });

  async function save(v) {
    if (!v.title) throw new Error("Please give the activity a name.");
    if (!v.starts_at) throw new Error("Please set a start date and time.");
    const dates = Object.fromEntries(["starts_at", "ends_at", "registration_opens", "registration_closes"].map(k => [k, fromInput(v[k])]));
    a.id = await call("save_activity", { p: { committee_id: a.committee || "", ...v, ...dates, id: a.id || "", members_only: v.members_only !== "false" } });
    return a.id;
  }
}

/* ------------------------------------------------------------------- approvals */

/* What moved on an activity after it was published, field by field. */
const MOVED = { title: "Name", committee_id: "Committee", starts_at: "Starts", ends_at: "Ends", location: "Location", capacity: "Capacity", members_only: "Open to" };
function moved(key, v, names) {
  if (key === "members_only") return v ? "paid members only" : "everyone";
  if (v === null || v === undefined || v === "") return key === "capacity" ? "no limit" : "nothing";
  if (/_at$/.test(key)) return `${weekday(v)}, ${clock(v)}`;
  return key === "committee_id" ? shorter(names[v]) || "all of LADS" : String(v);
}

export async function approvals(_, app) {
  const desk = await call("desk_approvals"), names = app.board.committees;
  const fresh = desk.ideas.filter(open), n = desk.activities.length + fresh.filter(i => !i.mine).length;
  const which = id => desk.activities.find(a => a.id === id);
  app.show(html`<h1 tabindex="-1">Approvals</h1>
    <p class="lead">${n ? "Activities appear on the website after you publish them." : "There is nothing to approve at the moment."}</p>
    ${desk.activities.length ? html`<section><h2 class="sub">Activities waiting for approval</h2><ul class="items">${desk.activities.map(a => html`<li><details data-key="${a.id}">
      <summary>${square()}<span><b>${a.title}</b>${named(app, a.committee)}</span><i>${a.sent_by || "Head of committee"}, ${ago(a.sent_at)}</i>${icon("down")}</summary>
      <div class="in">${facts([["When", when(a.starts_at, a.ends_at)], ["Location", a.location || "Not set"], ["Capacity", a.capacity || "No limit"], ["Open to", a.members_only ? "Paid members only" : "Everyone"]])}
        ${a.summary ? html`<p class="words">${a.summary}</p>` : html`<p class="hint">No description was provided.</p>`}
        ${new Date(a.starts_at) < new Date() ? html`<p class="hint warn">The date of this activity has passed.</p>` : ""}
        <div class="go"><button type="button" class="b" data-do="publish" data-id="${a.id}">Publish</button>
          <button type="button" class="t" data-do="back" data-id="${a.id}">Return for changes</button><a class="t" href="#activity-edit-${a.id}">Edit</a></div></div></details></li>`)}</ul></section>`
      : fresh.length ? "" : empty("Nothing to approve", "Activities that the heads of committee submit will appear here.")}
    ${fresh.length ? html`<section><h2 class="sub">General ideas</h2><ul class="items">${fresh.map(ideaItem)}</ul></section>` : ""}
    ${takenOn(desk.ideas.filter(i => i.status === "approved"), "lads")}
    ${desk.changed.length ? html`<section><h2 class="sub">Edited after publishing</h2><ul class="rows">${desk.changed.map(c => html`<li><span><b>${c.title}</b>${Object.entries(c.changes || {})
      .filter(([k]) => MOVED[k]).map(([k, [was, is]]) => html`<span class="moved">${MOVED[k]}: <s>${moved(k, was, names)}</s> ${moved(k, is, names)}</span>`)}</span>
      <i>${named(app, c.committee)}<br>${c.by || "A deleted account"}, ${ago(c.at)}</i></li>`)}</ul></section>` : ""}`, {
    async publish({ id }, el) {
      await call("decide_activity", { p_id: id, p_publish: true });
      await inkIn(el.closest("li"));
      tell(`“${which(id).title}” is published.`);
      await app.changed();
    },
    back: ({ id }) => sendBack(which(id), app),
    ...ideaActions(desk.ideas, app, "Idea approved. It is listed under Approved ideas below."),
  });
  document.querySelector(".items details")?.setAttribute("open", "");
}
