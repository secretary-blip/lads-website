/* =============================================================================
   LADS Board page: the International Dental Research Program
   The National Research Officer's desk. Every team on its road from proposal
   to paper, who takes part and from where, the sessions, and the fees, which
   the Treasurer confirms. The Delegate to IADS follows it without anybody's
   contact details.
   ========================================================================== */

import { call } from "./board-data.js";
import { html, square, icon, tabs, facts, empty, reach, field, area, choice, seg, ask, tell, copy, emails, saveList,
         plural, list, money, method, METHOD, day, dayYear, weekday, clock, dateBox, toInput, fromInput } from "./board-ui.js";

const STEP = { proposal: "Proposal", ethics: "Ethics approval", fieldwork: "Fieldwork", analysis: "Analysis",
  manuscript: "Manuscript", submitted: "Submitted", published: "Published" };
const SEAT = { local: "Local", international: "International" };
const FEE = { owed: "Not paid", sent: "To verify", paid: "Paid", waived: "Waived" };

/* Which edition is open, kept while moving between the tabs. */
let edition = null, find = "";

/* ------------------------------------------------------------------- the road */

const next = (desk, t) => desk.steps.find(s => !t.steps[s]);
/* Two weeks is about what an ethics committee needs to answer. The same rule
   puts the number in the menu. */
const late = (desk, t) => !t.steps.ethics && Date.parse(t.field_from || desk.edition.starts_on) - Date.now() < 14 * 86400000;

/** The small picture on the first screen: one line of seven squares a team. */
export function roads(desk) {
  if (!desk.edition || !desk.teams.length) return html``;
  const waits = desk.teams.filter(t => late(desk, t)).length;
  return html`<figure class="roads">${desk.teams.map(t => html`<a href="#idrp-teams"><b>${t.topic}</b><span>${desk.steps.map(s =>
      square({ done: Boolean(t.steps[s]), sign: "" }))}</span><i>${t.steps.published ? "Published" : `Next: ${STEP[next(desk, t)].toLowerCase()}`}</i></a>`)}
    <figcaption><b>${desk.edition.name}</b>${span(desk.edition)}${waits ? html`. <em>${plural(waits, "ethics approval")} missing.</em>` : ""}</figcaption></figure>`;
}

const span = e => {
  const same = e.starts_on.slice(0, 7) === e.ends_on.slice(0, 7);
  return `${same ? Number(e.starts_on.slice(8)) : day(e.starts_on)} to ${dayYear(e.ends_on)}`;
};

/* ------------------------------------------------------------------- the desk */

export async function idrp(rest, app) {
  const desk = await call("desk_idrp", { p_edition: edition }), runs = desk.may_run, e = desk.edition;
  const [name, ...more] = (rest || "teams").split("-"), id = more.join("-");
  if (name === "edition" && id === "new" || (!e && runs)) return settings(null, desk, app);
  if (!e) { app.show(html`<h1 tabindex="-1">IDRP</h1>${empty("No edition yet", "The research officer can create one.")}`); return; }

  const views = { teams, people, ...(runs ? { sessions } : {}), ...(runs || desk.may_money ? { fees } : {}), ...(runs ? { edition: settings } : {}) };
  const view = views[name];
  if (!view) throw new Error("Your position does not have access to this part.");
  if (id && !["import"].includes(id) && view !== sessions) throw new Error("This page does not exist.");
  if (view === people && id === "import") return importing(desk, app);
  if (view === sessions && id) return oneSession(desk, desk.sessions.find(s => s.id === id), app);
  if (view === settings) return settings(e, desk, app);

  const here = desk.people.filter(p => !p.left), sent = here.filter(p => p.fee === "sent").length;
  const seats = ["international", "local"].map(s => { const n = here.filter(p => p.seat === s).length, of = e[`seats_${s}`];
    return n || of ? `${n}${of ? ` of ${of}` : ""} ${SEAT[s].toLowerCase()}` : ""; }).filter(Boolean);
  const made = view(desk, app, here);
  app.show(html`${top(desk)}
    <p class="lead">${span(e)}${e.host ? `, ${e.host}` : ""}. ${seats.length ? `${list(seats)} seats are taken.` : ""}${e.closed_at ? html` <em>This edition is closed.</em>` : ""}</p>
    ${tabs("IDRP", [
      { href: "#idrp-teams", name: "Teams", n: desk.teams.length, on: view === teams },
      { href: "#idrp-people", name: "Participants", n: here.length, on: view === people },
      runs && { href: "#idrp-sessions", name: "Sessions", n: desk.sessions.length, on: view === sessions },
      views.fees && { href: "#idrp-fees", name: "Fees", n: desk.may_money && sent || undefined, red: true, on: view === fees },
      runs && { href: "#idrp-edition", name: "Edition" }].filter(Boolean))}
    ${made.markup}`, { edition: v => { edition = v; return app.again(); }, ...made.actions });
}

const top = desk => html`<header class="top"><h1 tabindex="-1">IDRP</h1>${desk.editions.length > 1 ? html`<label class="yr"><span class="vh">Edition</span><span class="sel"><select
  data-on="edition" data-key="edition">${desk.editions.map(x => html`<option value="${x.id}"${x.id === desk.edition.id ? html` selected` : ""}>${x.name}</option>`)}</select>${icon("down")}</span></label>`
  : html`<p class="yr">${desk.edition.name}</p>`}</header>`;

/* ----------------------------------------------------------------------- teams */

function teams(desk, app, here) {
  const may = desk.may_run && !desk.edition.closed_at, which = id => desk.teams.find(t => t.id === id);
  const team = async t => {
    const done = await ask({ title: t ? "Edit team" : "Add a team", fields: html`${area("topic", "Topic", t?.topic, { rows: 2 })}
        ${field("mentor", "Mentor", t?.mentor, { wide: true })}${field("field_from", "Fieldwork starts", t?.field_from, { type: "date" })}
        ${field("irb_ref", "Ethics approval reference", t?.irb_ref, { hint: "The reference number on the approval letter. Please do not enter patient information." })}`,
      yes: "Save", run: v => call("save_idrp_team", { p: { ...v, id: t?.id || "", edition_id: desk.edition.id } }) });
    if (done) { tell("Team saved."); await app.changed(); }
  };
  return {
    markup: html`${desk.teams.length ? html`<ul class="roadmap">${desk.teams.map(t => {
        const now = next(desk, t), last = [...desk.steps].reverse().find(s => t.steps[s]), who = here.filter(p => p.team_id === t.id);
        return html`<li><header><h2>${t.topic}</h2><p>${who.length ? list(who.map(p => p.name)) : "No members in this team yet"}${t.mentor ? html`<br>Mentor: ${t.mentor}` : ""}</p></header>
          ${late(desk, t) ? html`<p class="warn">Fieldwork ${Date.parse(t.field_from || desk.edition.starts_on) < Date.now() ? "was due to start" : "starts"} on ${day(t.field_from || desk.edition.starts_on)}, but ethics approval has not been recorded.</p>` : ""}
          <ol class="steps">${desk.steps.map(s => {
            const on = t.steps[s], label = html`${square({ done: Boolean(on), sign: "" })}<b>${STEP[s]}</b><i>${on ? day(on) : s === now ? "Next" : ""}</i>`;
            return html`<li class="${on ? "done" : s === now ? "now" : ""}">${may && (s === now || s === last)
              ? html`<button type="button" data-do="${on ? "untick" : "tick"}" data-id="${t.id}" data-step="${s}" data-key="${t.id}${s}"><span class="vh">${on ? "Mark as not done:" : "Mark as done:"} </span>${label}</button>`
              : html`<span>${label}</span>`}</li>`; })}</ol>
          ${may ? html`<div class="do"><button type="button" class="t" data-do="team" data-id="${t.id}">Edit</button>${!who.length && !last ? html`<button type="button" class="t" data-do="drop" data-id="${t.id}">Remove</button>` : ""}</div>` : ""}</li>`; })}</ul>`
      : empty("No teams yet", may ? "Add a team for each topic and mentor." : "")}
      ${may ? html`<div class="go"><button type="button" class="b" data-do="team">${icon("plus")}Add a team</button></div>` : ""}
      <p class="hint keep">${icon("lock")}Please do not enter patient information on this page. Study data stays with the faculty that approved the study.</p>`,
    actions: {
      team: ({ id }) => team(which(id)),
      async tick({ id, step }) {
        const t = which(id), today = app.board.today;
        const done = await ask({ title: `Mark ${STEP[step].toLowerCase()} as done`, text: t.topic, fields: html`${field("on", "Date", today, { type: "date", attrs: html`max="${today}"` })}
            ${step === "ethics" ? field("irb_ref", "Reference number on the approval letter", t.irb_ref) : ""}`, yes: "Mark as done",
          run: async v => {
            if (step === "ethics" && v.irb_ref !== (t.irb_ref || ""))
              await call("save_idrp_team", { p: { id, topic: t.topic, mentor: t.mentor || "", field_from: t.field_from || "", irb_ref: v.irb_ref } });
            await call("tick_idrp_step", { p_team: id, p_step: step, p_on: v.on || today });
          } });
        if (done) { tell(`${STEP[step]} is marked as done.`); await app.changed(); }
      },
      async untick({ id, step }) {
        const done = await ask({ title: `Mark ${STEP[step].toLowerCase()} as not done?`, text: which(id).topic, yes: "Mark as not done", run: () => call("tick_idrp_step", { p_team: id, p_step: step, p_on: null }) });
        if (done) { tell(`${STEP[step]} is marked as not done.`); await app.changed(); }
      },
      async drop({ id }) {
        const done = await ask({ title: "Remove this team?", text: which(id).topic, yes: "Remove", run: () => call("drop_idrp_team", { p_id: id }) });
        if (done) { tell("Team removed."); await app.again(); }
      },
    },
  };
}

/* ---------------------------------------------------------------- participants */

const person = (p, desk) => html`${field("full_name", "Name", p?.name, { wide: true })}${field("email", "Email", p?.email, { type: "email" })}${field("phone", "Phone", p?.phone, { type: "tel", hint: "Please include the country code." })}
  ${field("country", "Country", p?.country)}${field("faculty", "University", p?.faculty)}${field("class", "Year of study", p?.class)}
  ${choice("team_id", "Team", [["", "No team yet"], ...desk.teams.map(t => [t.id, t.topic])], p?.team_id)}${seg("seat", "Type of seat", Object.entries(SEAT), p?.seat || "international")}`;

function people(desk, app, here) {
  const may = desk.may_run && !desk.edition.closed_at, held = desk.sessions.filter(s => new Date(s.held_at) < new Date()).length;
  const topic = id => desk.teams.find(t => t.id === id)?.topic, which = id => desk.people.find(p => p.id === id);
  const gone = desk.people.filter(p => p.left);
  const shown = () => here.filter(p => !find || `${p.name} ${p.country} ${p.faculty} ${p.email || ""}`.toLowerCase().includes(find.toLowerCase()));
  const rows = () => shown().length ? html`<ul class="items people">${shown().map(p => html`<li><details data-key="${p.id}"><summary>${square({ done: Boolean(p.team_id) })}<span><b>${p.name}</b>${
      [p.faculty, p.country].filter(Boolean).join(", ")}</span><i>${SEAT[p.seat]}${p.team_id ? "" : html`<em>No team yet</em>`}</i>${icon("down")}</summary><div class="in">
      ${facts([["Team", topic(p.team_id)], ["Year of study", p.class], ["Email", p.email], ["Phone", p.phone], ["Fee", FEE[p.fee]], ["Sessions", held ? `${p.came} of ${held}` : ""]])}
      <div class="go">${p.email || p.phone ? reach(p) : ""}${may ? html`<button type="button" class="t" data-do="edit" data-id="${p.id}">Edit</button><button type="button" class="t" data-do="left" data-id="${p.id}">Mark as withdrawn</button>` : ""}</div></div></details></li>`)}</ul>`
    : html`<p class="hint">No participant was found with that name.</p>`;
  const save = async (p, title) => {
    const done = await ask({ title, fields: person(p, desk), yes: "Save", run: v => call("save_idrp_person", { p: { ...v, id: p?.id || "", edition_id: desk.edition.id } }) });
    if (done) { tell("Participant saved."); await app.again(); }
  };
  return {
    markup: html`${here.length ? html`<div class="tools"><label class="find">${icon("search")}<span class="vh">Search by name, country or university</span><input type="search" data-on="find" data-key="find" value="${find}" placeholder="Name, country or university" autocomplete="off"></label>
        ${desk.may_run ? html`<span class="more"><button type="button" class="t" data-do="emails">${icon("copy")}Copy emails</button><button type="button" class="t" data-do="save">${icon("save")}Download list</button></span>` : ""}</div><div id="rows">${rows()}</div>`
      : empty("No participants yet", may ? "Import the list from the registration form or add participants one by one." : "")}
      ${may ? html`<div class="go"><a class="b" href="#idrp-people-import">${icon("load")}Import list</a><button type="button" class="t" data-do="add">Add participant</button></div>` : ""}
      ${gone.length ? html`<details class="old" data-key="gone"><summary>Withdrawn<i>${gone.length}</i>${icon("down")}</summary><ul class="rows">${gone.map(p => html`<li><span><b>${p.name}</b>${[p.faculty, p.country].filter(Boolean).join(", ")}</span>
        <i>${FEE[p.fee]}</i>${may ? html`<span class="do"><button type="button" class="t" data-do="back" data-id="${p.id}">Restore</button></span>` : ""}</li>`)}</ul></details>` : ""}`,
    actions: {
      find: v => { find = v.trim(); document.getElementById("rows").innerHTML = rows().text; },
      add: () => save(null, "Add a participant"),
      edit: ({ id }) => save(which(id), `Edit ${which(id).name}`),
      async left({ id }) {
        const p = which(id), done = await ask({ title: `Mark ${p.name} as withdrawn?`, text: "Their seat and their place in the team will become available. You can restore them later.", yes: "Mark as withdrawn", run: () => call("idrp_person_left", { p_id: id, p_left: true }) });
        if (done) { tell(`${p.name} is marked as withdrawn.`); await app.changed(); }
      },
      async back({ id }) { await call("idrp_person_left", { p_id: id, p_left: false }); tell(`${which(id).name} has been restored. Please assign a team.`); await app.changed(); },
      async emails() { const to = emails(shown()); await copy(to.join(", "), `${plural(to.length, "address", "addresses")} copied. Please paste them in the Bcc field of your email.`); },
      async save() {
        await saveList(`IDRP participants ${desk.edition.name}`, ["Name", "Email", "Phone", "Country", "University", "Class", "Seat", "Team", "Fee", "Sessions"],
          shown().map(p => [p.name, p.email, p.phone, p.country, p.faculty, p.class, SEAT[p.seat], topic(p.team_id), FEE[p.fee], p.came]));
        tell(`${plural(shown().length, "name")} downloaded. Please delete the file when you no longer need it, because it contains personal details.`);
      },
    },
  };
}

/* --------------------------------------------------- a list from the sign-up form */

/* What we need, and how a form is likely to call it. The first heading that
   fits is taken, and the page shows every guess before anything is saved. */
const COLUMNS = [["full_name", "Name", /^(?!.*(team|mentor|file|user)).*\bname\b/i], ["email", "Email", /mail/i], ["phone", "Phone", /phone|whats|mobile/i],
  ["country", "Country", /countr|national/i], ["faculty", "University", /universit|facult|school|institut/i], ["class", "Year of study", /year|class|level|semester/i],
  ["seat", "Seat", /local|international|seat|participation/i]];

/* A file from Excel or Google Forms, or cells pasted from either. */
function table(text) {
  const from = text.replace(/^\uFEFF/, ""), head = from.split(/\r?\n/, 1)[0];
  const comma = ["\t", ";", ","].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const rows = [[""]];
  let quoted = false;
  for (let i = 0; i < from.length; i++) {
    const c = from[i], row = rows.at(-1);
    if (quoted) { if (c !== '"') row[row.length - 1] += c; else if (from[i + 1] === '"') { row[row.length - 1] += '"'; i++; } else quoted = false; }
    else if (c === '"' && !row.at(-1)) quoted = true;
    else if (c === comma) row.push("");
    else if (c === "\n") rows.push([""]);
    else if (c !== "\r") row[row.length - 1] += c;
  }
  return rows.map(r => r.map(v => v.trim())).filter(r => r.some(Boolean));
}

function importing(desk, app) {
  let rows = [], use = {}, seat = "international";
  const seatOf = v => /local|leban/i.test(v) ? "local" : /inter|abroad|online/i.test(v) ? "international" : seat;
  const read = r => Object.fromEntries(COLUMNS.map(([key]) => [key, key === "seat" ? seatOf(use.seat >= 0 ? r[use.seat] || "" : "") : use[key] >= 0 ? r[use[key]] || "" : ""]));
  const preview = () => {
    if (rows.length < 2) return html`<p class="hint">${rows.length ? "The list has only one line. The first line should contain the column headings." : ""}</p>`;
    const body = rows.slice(1), ready = use.full_name >= 0 && use.email >= 0;
    return html`<h2 class="sub">${plural(body.length, "participant")} in the list</h2><p class="hint">Please check that each column is matched correctly.</p>
      <div class="filters">${COLUMNS.map(([key, name]) => choice(key, name, [[-1, "Not in the list"], ...rows[0].map((h, i) => [i, h || `Column ${i + 1}`])], use[key], { on: "column" }))}
        ${choice("rest", "Default type of seat", Object.entries(SEAT), seat, { on: "column", hint: "Used when the list does not give the type of seat." })}</div>
      <div class="scroll" role="region" aria-label="First lines of the list" tabindex="0"><table><thead><tr>${COLUMNS.map(([, name]) => html`<th scope="col">${name}</th>`)}</tr></thead><tbody>${body.slice(0, 5).map(r => { const p = read(r);
        return html`<tr>${COLUMNS.map(([key]) => html`<td>${key === "seat" ? SEAT[p.seat] : p[key] || html`<span class="nil">empty</span>`}</td>`)}</tr>`; })}</tbody></table></div>
      <div class="go">${ready ? html`<button type="button" class="b" data-do="load">Import ${plural(body.length, "participant")}</button>` : html`<p class="hint">Please choose the columns that contain the names and the emails.</p>`}</div>`;
  };
  const show = () => { document.getElementById("found").innerHTML = preview().text; };
  const take = text => {
    rows = table(text); use = {};
    const taken = new Set();
    COLUMNS.forEach(([key, , like]) => { const i = (rows[0] || []).findIndex((h, n) => !taken.has(n) && like.test(h)); use[key] = i; if (i >= 0) taken.add(i); });
    show();
  };
  app.show(html`<p class="crumb"><a href="#idrp-people">${icon("back")}Participants</a></p><h1 tabindex="-1">Import a list</h1>
    <p class="lead">Upload the spreadsheet from the registration form. Participants who are already listed are not changed.</p>
    <div class="form"><div class="fd wide"><label for="f-file">CSV file</label><input type="file" id="f-file" accept=".csv,.tsv,.txt,text/csv,text/plain" data-on="file"><small>In Google Sheets, choose File, Download, then Comma-separated values.</small></div>
      <div class="fd wide"><label for="f-paste">Or paste the cells here, including the headings</label><textarea id="f-paste" rows="4" data-on="paste"></textarea></div></div>
    <div id="found"></div>`, {
    async file(_, el) { if (el.files[0]) take(await el.files[0].text()); },
    paste: v => take(v),
    column(v, el) { if (el.name === "rest") seat = v; else use[el.name] = Number(v); show(); document.getElementById(el.id)?.focus(); },
    async load() {
      const r = await call("import_idrp_people", { p_edition: desk.edition.id, p_rows: rows.slice(1).map(read) });
      const said = `${plural(r.added, "participant")} added${r.known ? `, ${r.known} already in the list` : ""}`;
      if (r.wrong.length) await ask({ title: said, text: "These lines were not imported:", fields: html`<ul class="fd wide">${r.wrong.map(x => html`<li><b>${x.name || "No name"}</b>: ${x.why}</li>`)}</ul>`, yes: "OK", no: "Close" });
      else tell(said + ".");
      app.go("#idrp-people");
    },
  });
}

/* -------------------------------------------------------------------- sessions */

const count = (s, here) => { const n = here.filter(p => s.there[p.id]).length; return Object.keys(s.there).length ? `${n} of ${here.length} attended` : new Date(s.held_at) < new Date() ? "Attendance not recorded" : ""; };

const sessionForm = s => html`${field("title", "Name", s?.title, { wide: true })}${field("held_at", "Date and time", toInput(s?.held_at), { type: "datetime-local" })}
  ${seg("mode", "Location", [["online", "Online"], ["on_site", "On site"]], s?.mode || "online")}`;
const saveSession = async (s, desk, app) => {
  const done = await ask({ title: s ? "Edit session" : "Add a session", fields: sessionForm(s), yes: "Save",
    run: v => call("save_idrp_session", { p: { ...v, held_at: fromInput(v.held_at), id: s?.id || "", edition_id: desk.edition.id } }) });
  if (done) { tell("Session saved."); await app.changed(); }
};

function sessions(desk, app, here) {
  const may = !desk.edition.closed_at;
  return {
    markup: html`${desk.sessions.length ? html`<ul class="up">${desk.sessions.map(s => { const said = count(s, here); return html`<li><a href="#idrp-sessions-${s.id}">${dateBox(s.held_at)}<span><b>${s.title}</b>${
        weekday(s.held_at)}, ${clock(s.held_at)}, ${s.mode === "online" ? "online" : "on site"}</span><i>${said === "Attendance not recorded" ? html`<em>${said}</em>` : said}</i></a></li>`; })}</ul>`
      : empty("No sessions yet", "Add the opening meeting, workshops and field days here, then record the attendance.")}
      ${may ? html`<div class="go"><button type="button" class="b" data-do="add">${icon("plus")}Add a session</button></div>` : ""}`,
    actions: { add: () => saveSession(null, desk, app) },
  };
}

function oneSession(desk, s, app) {
  if (!s) throw new Error("This session does not exist.");
  const here = desk.people.filter(p => !p.left), started = toInput(s.held_at).slice(0, 10) <= app.board.today, may = !desk.edition.closed_at;
  const total = () => `${here.filter(p => s.there[p.id]).length} of ${here.length} attended.`;
  app.show(html`<p class="crumb"><a href="#idrp-sessions">${icon("back")}Sessions</a></p><h1 class="long" tabindex="-1">${s.title}</h1>
    ${facts([["When", `${weekday(s.held_at)}, ${clock(s.held_at)}`], ["Location", s.mode === "online" ? "Online" : "On site"]])}
    ${may ? html`<div class="go"><button type="button" class="t" data-do="edit">Edit</button>${Object.keys(s.there).length ? "" : html`<button type="button" class="t" data-do="drop">Delete</button>`}</div>` : ""}
    <section><h2 class="sub">Attendance</h2><p class="hint" id="count" role="status">${started ? `${total()} Tick everyone who attended.` : "You can record attendance from the day of the session."}</p>
      <ul class="rows ticks">${here.map(p => html`<li>${started && may ? html`<button type="button" class="tick" data-do="there" data-id="${p.id}" data-key="t${p.id}" aria-pressed="${s.there[p.id] ? "true" : "false"}"
        aria-label="${p.name} attended">${square({ done: true })}</button>` : ""}<span><b>${p.name}</b>${[p.country, desk.teams.find(t => t.id === p.team_id)?.topic].filter(Boolean).join(", ")}</span></li>`)}</ul></section>`, {
    edit: () => saveSession(s, desk, app),
    async drop() {
      const done = await ask({ title: "Delete this session?", text: "This cannot be undone.", yes: "Delete", run: () => call("drop_idrp_session", { p_id: s.id }) });
      if (done) { tell("Session deleted."); app.refresh(); app.go("#idrp-sessions"); }
    },
    async there({ id }, el) {
      const is = !s.there[id], first = !Object.keys(s.there).length;
      await call("mark_idrp_attendance", { p_session: s.id, p_person: id, p_there: is });
      s.there[id] = is;
      el.setAttribute("aria-pressed", String(is));
      document.getElementById("count").textContent = total();
      if (first) app.refresh();
    },
  });
}

/* ------------------------------------------------------------------------ fees */

function fees(desk, app, here) {
  const e = desk.edition, may = !e.closed_at, which = id => desk.people.find(p => p.id === id), due = p => Number(e[`fee_${p.seat}`]) || 0;
  const of = state => here.filter(p => p.fee === state), inAll = desk.people.reduce((sum, p) => sum + Number(p.fee_amount || 0), 0);
  const priced = Number(e.fee_local) || Number(e.fee_international), wait = [...of("owed")].reduce((sum, p) => sum + due(p), 0);
  const set = (id, p_fee, v = {}) => call("set_idrp_fee", { p_id: id, p_fee, p_method: v.way || null, p_ref: v.ref || null });
  const paidBy = (p, title, yes, state) => ask({ title, text: `${p.name}, ${SEAT[p.seat].toLowerCase()}: ${money(due(p), e.currency)}.`, yes,
    fields: html`${choice("way", "Payment method", Object.entries(METHOD), p.fee_method || "Bank transfer")}${field("ref", "Transfer number (optional)", p.fee_ref)}`, run: v => set(p.id, state, v) });
  const about = p => html`<span><b>${p.name}</b>${[SEAT[p.seat], p.country].filter(Boolean).join(", ")}</span>`;
  const tail = p => [p.fee_method && method(p.fee_method), p.fee_ref].filter(Boolean).join(", ");
  return {
    markup: html`${priced ? html`<ul class="big"><li><b>${money(inAll, e.currency)}</b>collected</li><li><b>${of("sent").length}</b>to verify</li><li><b>${money(wait, e.currency)}</b>not paid</li></ul>`
        : html`<p class="hint warn">The fees for this edition have not been set yet.${desk.may_run ? html` <a href="#idrp-edition">Set the fees</a>` : " The research officer can set them."}</p>`}
      ${of("sent").length ? html`<section><h2 class="sub">To verify</h2><ul class="rows">${of("sent").map(p => html`<li>${about(p)}<i>${money(due(p), e.currency)}${tail(p) ? html`<br>${tail(p)}` : ""}</i>
        ${may ? html`<span class="do">${desk.may_money ? html`<button type="button" class="b" data-do="confirm" data-id="${p.id}">Confirm payment</button>` : html`<span class="hint">Waiting for the Treasurer</span>`}<button type="button" class="t" data-do="missing" data-id="${p.id}">${desk.may_money ? "Transfer not found" : "Undo"}</button></span>` : ""}</li>`)}</ul></section>` : ""}
      ${of("owed").length ? html`<section><h2 class="sub">Not paid</h2><div class="tools"><p class="hint">${plural(of("owed").length, "participant")}</p><span class="more"><button type="button" class="t" data-do="emails">${icon("copy")}Copy emails</button></span></div>
        <ul class="rows">${of("owed").map(p => html`<li>${about(p)}<i>${money(due(p), e.currency)}</i>${may ? html`<span class="do">${desk.may_money ? html`<button type="button" class="t" data-do="paid" data-id="${p.id}">Mark as paid</button>
          <button type="button" class="t" data-do="waive" data-id="${p.id}">Waive fee</button>` : html`<button type="button" class="t" data-do="sent" data-id="${p.id}">Report payment</button>`}</span>` : ""}</li>`)}</ul></section>` : ""}
      ${of("paid").length + of("waived").length ? html`<section><h2 class="sub">Paid and waived</h2><ul class="rows">${[...of("paid"), ...of("waived")].map(p => html`<li>${about(p)}<i>${p.fee === "waived" ? "Waived" : html`${money(p.fee_amount, e.currency)}, ${dayYear(p.fee_on)}`}${
        tail(p) ? html`<br>${tail(p)}` : ""}</i>${may && desk.may_money ? html`<span class="do"><button type="button" class="t" data-do="undo" data-id="${p.id}">Reverse</button></span>` : ""}</li>`)}</ul></section>` : ""}
      ${here.length ? "" : empty("No participants yet")}`,
    actions: {
      async confirm({ id }) { await set(id, "paid"); tell(`${which(id).name}'s payment is confirmed.`); await app.changed(); },
      async missing({ id }) {
        const p = which(id), done = await ask({ title: `Mark ${p.name}'s fee as not paid?`, text: "The website does not send an email about this, so please contact them.", yes: "Mark as not paid", run: () => set(id, "owed") });
        if (done) { tell(`${p.name}'s fee is marked as not paid.`); await app.changed(); }
      },
      async sent({ id }) { if (await paidBy(which(id), "Report a payment", "Send to the Treasurer", "sent")) { tell("Sent to the Treasurer for verification."); await app.changed(); } },
      async paid({ id }) { if (await paidBy(which(id), "Mark as paid", "Mark as paid", "paid")) { tell(`${which(id).name}'s payment is confirmed.`); await app.changed(); } },
      async waive({ id }) {
        const p = which(id), done = await ask({ title: `Waive ${p.name}'s fee?`, text: "They will take part without paying. Your name and the date are recorded in the log.", yes: "Waive fee", run: () => set(id, "waived") });
        if (done) { tell("Fee waived."); await app.changed(); }
      },
      async undo({ id }) {
        const p = which(id), done = await ask({ title: `Reverse ${p.name}'s fee?`, text: "The fee will be marked as not paid. Both entries stay in the log.", yes: "Reverse", run: () => set(id, "owed") });
        if (done) { tell("The fee is marked as not paid."); await app.changed(); }
      },
      async emails() { const to = emails(of("owed")); await copy(to.join(", "), `${plural(to.length, "address", "addresses")} copied. Please paste them in the Bcc field of your email.`); },
    },
  };
}

/* ----------------------------------------------------------- opening and closing */

function settings(e, desk, app) {
  const over = e && !e.closed_at && e.ends_on <= app.board.today;
  app.show(html`${e ? html`<p class="crumb"><a href="#idrp-teams">${icon("back")}IDRP</a></p>` : ""}<h1 tabindex="-1">${e ? "Edition" : "New edition"}</h1>
    ${e?.closed_at ? html`<p class="lead">This edition was closed on ${dayYear(e.closed_at)}. Names, teams and results are kept. Email addresses and phone numbers were deleted.</p>` : html`<form class="form" data-do="keep" novalidate>
      ${field("name", "Name", e?.name, { wide: true, hint: "For example: IDRP January 2027" })}${field("host", "Hosted by", e?.host, { wide: true })}
      ${field("starts_on", "First day", e?.starts_on, { type: "date" })}${field("ends_on", "Last day", e?.ends_on, { type: "date" })}
      ${field("seats_international", "International seats", e?.seats_international, { type: "number", attrs: html`min="0" inputmode="numeric"` })}${field("seats_local", "Local seats", e?.seats_local, { type: "number", attrs: html`min="0" inputmode="numeric"` })}
      ${field("fee_international", "International fee", e?.fee_international, { type: "number", attrs: html`min="0" step="0.01" inputmode="decimal"` })}${field("fee_local", "Local fee", e?.fee_local, { type: "number", attrs: html`min="0" step="0.01" inputmode="decimal"` })}
      ${seg("currency", "Currency", [["EUR", "Euro"], ["USD", "US dollars"]], e?.currency || "EUR")}
      <div class="go wide"><button type="submit" class="b">${e ? "Save" : "Create edition"}</button></div></form>`}
    ${over ? html`<section><h2 class="sub">Close this edition</h2><div class="offer"><p>Please close the edition after the papers are published. Names, teams and results are kept, and all email addresses and phone numbers are deleted. This cannot be undone.</p><button type="button" class="b line" data-do="close">Close edition</button></div></section>` : ""}
    ${e && (e.closed_at || over) ? html`<div class="go"><a class="t" href="#idrp-edition-new">${icon("plus")}Create a new edition</a></div>` : ""}`, {
    async keep(v) {
      const id = await call("save_idrp_edition", { p: { ...v, id: e?.id || "" } });
      edition = id;
      tell(e ? "Changes saved." : "Edition created. You can now add the teams.");
      app.refresh(); app.go("#idrp-teams");
    },
    async close() {
      const done = await ask({ title: `Close ${e.name}?`, text: "All email addresses and phone numbers in this edition will be permanently deleted. Please download the list first if you still need it.", yes: "Close edition", run: () => call("close_idrp_edition", { p_id: e.id }) });
      if (done) { tell("Edition closed."); await app.changed(); }
    },
  });
}
