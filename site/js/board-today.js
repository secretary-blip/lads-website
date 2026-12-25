/* =============================================================================
   LADS Board page: the first screen
   How much is waiting, one square for each job, and a picture of what this
   person looks after: the year's dues, the nine committees, their own
   committee's tooth, or the research program.
   ========================================================================== */

import { call } from "./board-data.js";
import { html, bigSquare, tooth, icon, dateBox, clock, weekday, dayYear, office, shorter } from "./board-ui.js";
import { duesPicture } from "./board-dues.js";
import { smile } from "./board-committee.js";
import { roads } from "./board-idrp.js";

const holds = (board, ...offices) => board.positions.some(p => offices.includes(p.office));

/* The jobs behind the numbers in the menu. A queue stays on the screen when it
   is empty, inked in, because finishing it is worth seeing. Rare things, such
   as an activity that was sent back, only show up when there is one. */
function jobs(board) {
  const out = [], several = board.menu.filter(m => m.id === "committee").length > 1;
  const add = (n, name, href, always = true) => { if (n || always) out.push({ n: n || 0, name, href }); };
  for (const m of board.menu) {
    const p = m.parts || {};
    if (m.id === "approvals") add(m.waiting, "Approvals", "#approvals");
    if (m.id === "money") add(m.waiting, "Payments to verify", "#dues-check", holds(board, "treasurer"));
    if (m.id === "committee") {
      const at = `#committee-${m.committee.replace(/_/g, "-")}`, of = several ? `, ${shorter(m.name)}` : "";
      add(p.applications, "Applications" + of, at + "-applications");
      add(p.ideas, "Ideas" + of, at + "-ideas");
      add(p.returned, "Returned for changes", at + "-activities", false);
      add(p.attendance, "Attendance to record", at + "-activities", false);
    }
    if (m.id === "idrp") {
      add(p.teams, "Ethics approvals", "#idrp-teams", false);
      add(p.sessions, "IDRP attendance", "#idrp-sessions", false);
      add(p.fees, "IDRP fees", "#idrp-fees", holds(board, "treasurer"));
    }
    if (m.id === "instagram") add(m.waiting, "Instagram posts", "admin-instagram.html", false);
    if (m.id === "positions") add(m.waiting, "Positions to update", "#positions", false);
  }
  return out.sort((a, b) => Boolean(b.n) - Boolean(a.n)).slice(0, 6);
}

export async function today(_, app) {
  const b = app.board, list = jobs(b), n = list.reduce((sum, j) => sum + j.n, 0);
  const all = holds(b, "president", "vice_president", "general_secretary", "executive");
  const own = b.menu.find(m => m.id === "committee");

  app.show(html`
    <div class="hi${all ? " wide" : ""}">
      <div>
        <p class="hello">Welcome, ${b.me.name.split(" ")[0]}</p>
        <h1 class="mega${n ? "" : " clear"}" tabindex="-1">${n ? `${n} waiting` : "Nothing waiting"}</h1>
        ${list.length ? html`<div class="jobs">${list.map((j, i) => bigSquare({ ...j, i }))}</div>` : ""}
      </div>
      <div class="pic" id="pic">${own && !all ? tooth(own.committee, { clear: !own.waiting }) : ""}</div>
    </div>
    ${b.second_step.on ? "" : html`<aside class="note">${icon("phone")}<p><b>Please set up two-step sign-in.</b>
      You will enter a code from your phone when you sign in. This protects members' details if someone learns your password.${b.second_step.from
        ? ` It is required for the whole board from ${dayYear(b.second_step.from)}.` : ""}</p>
      <a class="b line" href="#step">Set up</a></aside>`}
    ${b.coming.length ? html`<section><h2 class="sub">Upcoming activities</h2><ul class="up">${b.coming.map(e => html`<li><a href="#activity-${e.id}">
      ${dateBox(e.starts_at)}<span><b>${e.title}</b>${weekday(e.starts_at)}, ${clock(e.starts_at)}${e.location ? `, ${e.location}` : ""}</span>
      <i>${e.going}${e.capacity ? ` of ${e.capacity}` : ""} registered</i></a></li>`)}</ul></section>` : ""}
    <p class="until">${b.positions.map(p => html`<span>${office(p)}: access until ${dayYear(p.ends_on)}${
      ["president", "vice_president", "general_secretary", "executive"].includes(p.office) ? ", and after that until your successor starts" : ""}.</span>`)}</p>`);

  // The picture takes a second question, so the numbers do not wait for it.
  const at = document.getElementById("pic");
  try {
    const picture = holds(b, "treasurer") ? duesPicture(await call("desk_money"))
      : all ? smile((await call("desk_committees")).committees)
      : holds(b, "research_officer", "iads_delegate") ? roads(await call("desk_idrp"))
      : null;
    if (picture && at.isConnected) at.innerHTML = picture.text;
  } catch (x) { console.error(x); }
}
