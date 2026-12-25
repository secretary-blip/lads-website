/* =============================================================================
   LADS Board page: dues
   The Treasurer's desk. Check what was sent, chase what was not, and read the
   year month by month. The Vice-President and General Secretary see the same
   lists without the screenshots and without the buttons.
   ========================================================================== */

import { call, proof } from "./board-data.js";
import { html, square, icon, tabs, facts, empty, reach, field, area, choice, ask, tell, copy, emails, saveList, inkIn,
         bigShape, plural, money, method, METHOD, studies, dayYear, monthName, ago } from "./board-ui.js";
import { HALF } from "./board-ink.js";

/* Kept while moving between the tabs. */
let year = null, find = "";

/* ---------------------------------------------------- one square per member */

/* The outline of a whole tooth: LADS's half, and the same half turned over.
   A curve is walked in short steps, which is plenty at this size. */
const OUTLINE = (() => {
  const n = HALF.outer.match(/-?\d+(\.\d+)?/g).map(Number), left = [];
  for (let i = 2; i + 5 < n.length; i += 6) {
    const [x0, y0, x1, y1, x2, y2, x3, y3] = n.slice(i - 2, i + 6);
    for (let t = 0; t < 1; t += .1) {
      const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
      left.push([a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3]);
    }
  }
  return [...left, ...left.map(([x, y]) => [1000 - x, y]).reverse()];
})();

function inside(x, y) {
  let hit = false;
  for (let i = 0, j = OUTLINE.length - 1; i < OUTLINE.length; j = i++) {
    const [xi, yi] = OUTLINE[i], [xj, yj] = OUTLINE[j];
    if (yi > y !== yj > y && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/* Exactly n squares inside the tooth. Shrinks the grid until they fit, trying
   a few places to start it, and takes the first size that holds them all. */
const packed = {};
function pack(n) {
  if (packed[n]) return packed[n];
  let best = null;
  for (let size = Math.sqrt(430000 / Math.max(n, 6)) * 1.15; !best || best.cells.length !== n; size *= .985) {
    for (const from of [0, .25, .5, .75]) {
      const cells = [];
      for (let x = 500 - Math.ceil(400 / size) * size + from * size; x < 900; x += size)
        for (let y = 90 + size / 2; y < 940; y += size) if (inside(x, y)) cells.push([x, y]);
      if (cells.length >= n && (!best || cells.length < best.cells.length)) best = { size, cells };
    }
    if (best && size < best.size * .93) break;
  }
  // The roots fill first, so the ink rises as the year goes on. Anything over
  // is taken off the top.
  best.cells.sort((a, b) => b[1] - a[1] || Math.abs(a[0] - 500) - Math.abs(b[0] - 500));
  best.cells.length = Math.min(n, best.cells.length);
  return packed[n] = best;
}

const count = (desk, ...states) => desk.rows.filter(r => states.includes(r.status)).length;

/** The year as a tooth: black has paid, solid red is waiting, the rest is open. */
export function duesPicture(desk) {
  const order = { paid: 0, pending: 1, rejected: 2, unpaid: 3 };
  const rows = [...desk.rows].sort((a, b) => order[a.status] - order[b.status] || String(a.paid_on).localeCompare(String(b.paid_on)));
  if (!rows.length) return html``;
  const { size, cells } = pack(rows.length), k = (size * .86 / 124).toFixed(3);
  const paid = count(desk, "paid"), sent = count(desk, "pending"), open = rows.length - paid - sent;
  return html`<figure class="year"><svg viewBox="100 80 800 870" role="img" aria-label="${paid} of ${rows.length} members have paid for ${desk.year}.">
    ${rows.map((r, i) => html`<path class="${r.status === "paid" ? "in" : r.status === "pending" ? "sent" : "open"}" d="${bigShape(i)}"
      transform="translate(${(cells[i][0] - size * .43).toFixed(1)} ${(cells[i][1] - size * .43).toFixed(1)}) scale(${k})"><title>${r.name}</title></path>`)}</svg>
    <figcaption><b>${paid} of ${rows.length}</b> members have paid for ${desk.year}.<ul><li class="in">${paid} paid</li>${sent
      ? html`<li class="sent">${sent} to verify</li>` : ""}<li class="open">${open} not paid</li></ul></figcaption></figure>`;
}

/* ------------------------------------------------------------------ the desk */

const matches = r => !find || `${r.name} ${r.email} ${r.phone} ${r.university}`.toLowerCase().includes(find.toLowerCase());
const HEAD = ["Name", "Email", "Phone", "University", "Class"];
const person = r => [r.name, r.email, r.phone, r.university, r.class];

export async function dues(tab, app) {
  const desk = await call("desk_money", { p_year: year });
  const sent = desk.rows.filter(r => r.status === "pending").sort((a, b) => String(a.sent_at).localeCompare(String(b.sent_at)));
  const owing = desk.rows.filter(r => ["unpaid", "rejected"].includes(r.status));
  const paid = desk.rows.filter(r => r.status === "paid").sort((a, b) => String(b.paid_on).localeCompare(String(a.paid_on)));
  const inAll = [...paid, ...desk.deleted].reduce((sum, r) => sum + Number(r.usd || 0), 0);
  const at = { "": sent.length || desk.may_decide ? "check" : "unpaid" }[tab] ?? tab;
  const view = { check: checkTab, unpaid: unpaidTab, paid: paidTab, months: monthsTab }[at];
  if (!view) throw new Error("This page does not exist.");

  const lists = { sent, owing, paid, inAll };
  const body = view(desk, lists);
  app.show(html`
    <header class="top"><h1 tabindex="-1">Dues</h1>${desk.years.length > 1 ? html`<label class="yr"><span class="vh">Year</span><span class="sel"><select
      data-on="year" data-key="year">${desk.years.map(y => html`<option${y === desk.year ? html` selected` : ""}>${y}</option>`)}</select>${icon("down")}</span></label>`
      : html`<p class="yr">${desk.year}</p>`}</header>
    <div class="money">${duesPicture(desk)}<p class="sum"><b>${money(inAll)}</b>collected for ${desk.year}. Dues are ${money(desk.price)} per member.</p></div>
    ${tabs("Dues", [
      // Their own dues are in the list, and are not theirs to do.
      { href: "#dues-check", name: "To verify", n: sent.filter(r => !r.mine).length, red: true, on: at === "check" },
      { href: "#dues-unpaid", name: "Not paid", n: owing.length, on: at === "unpaid" },
      { href: "#dues-paid", name: "Paid", n: paid.length, on: at === "paid" },
      { href: "#dues-months", name: "By month", on: at === "months" }])}
    ${body.markup}`, {
    year: v => { year = v; return app.again(); },
    find: v => { find = v.trim(); document.getElementById("rows").innerHTML = body.rows().text; },
    ...actions(desk, lists, app),
  });
  // The one that has waited longest is already open.
  if (at === "check") document.querySelector(".items details")?.setAttribute("open", "");
}

/* ------------------------------------------------------------------- to check */

function checkTab(desk, { sent }) {
  return { markup: sent.length ? html`<ul class="items">${sent.map(r => html`<li><details data-key="${r.id}"${r.proof ? html` data-opens="proof" data-path="${r.proof}"` : ""}>
    <summary>${square()}<span><b>${r.name}</b>${studies(r)}</span><i>${method(r.method)}, ${ago(r.sent_at)}</i>${icon("down")}</summary>
    <div class="in two"><div class="shot">${r.proof ? html`<p class="wait">Loading the screenshot&hellip;</p>`
      : html`<p class="wait">${r.has_proof ? "The screenshot is visible to the Treasurer and the President." : `${method(r.method)}. No screenshot was attached.`}</p>`}</div>
      <div>${facts([["Amount due", money(r.usd || desk.price)], ["Submitted", `${dayYear(r.sent_at)}, by ${method(r.method)}`],
        ["Phone", r.phone], ["Email", r.email], ["Previous message", r.note]])}
      ${!desk.may_decide ? html`<p class="hint">The Treasurer or the President verifies this payment.</p>`
        : r.mine ? html`<p class="hint">This is your own payment, so another officer has to confirm it.</p>`
        : html`<div class="go"><button type="button" class="b" data-do="confirm" data-id="${r.id}">Confirm payment</button>
          <button type="button" class="t" data-do="refuse" data-id="${r.id}">Ask for a new screenshot</button></div>`}</div></div></details></li>`)}</ul>`
    : empty("No payments to verify", "New payments will appear here, and you will receive an email for each one.") };
}

const WHY = [
  ["", "Choose a reason or write your own message"],
  ["Your screenshot does not show the date or the reference number of the transfer. Please send a new one that shows both.", "Date or reference missing"],
  ["We could not read your screenshot because it is too small or blurred. Please send the original image.", "Screenshot not readable"],
  ["The amount you sent does not match this year's dues. Please check it and contact info@ladslb.org if you have a question.", "Wrong amount"],
  ["We could not find this transfer in our account. Please check the number you sent it to and contact info@ladslb.org if you need help.", "Transfer not found"],
];

/* ---------------------------------------------------------------- not paid yet */

const search = () => html`<label class="find">${icon("search")}<span class="vh">Search by name</span><input type="search" data-on="find" data-key="find"
  value="${find}" placeholder="Search by name" autocomplete="off"></label>`;

const outOf = (rows, name) => html`<div class="tools">${search()}<span class="more"><button type="button" class="t" data-do="emails">${icon("copy")}Copy emails</button>
  <button type="button" class="t" data-do="save" data-list="${name}">${icon("save")}Download list</button></span></div>`;

function unpaidTab(desk, { owing }) {
  const rows = () => {
    const shown = owing.filter(matches);
    return shown.length ? html`<ul class="rows">${shown.map(r => html`<li><span><b>${r.name}</b>${studies(r)}${r.status === "rejected"
      ? html`<em>New screenshot requested: ${r.note}</em>` : ""}</span><i>${r.reminded_at ? `Reminder sent ${ago(r.reminded_at)}` : "No reminder sent"}</i>${reach(r)}
      ${desk.may_decide && !r.mine ? html`<span class="do"><button type="button" class="t" data-do="cash" data-id="${r.id}" data-key="c${r.id}">Mark as paid</button>
        <button type="button" class="t" data-do="remind" data-id="${r.id}" data-key="r${r.id}">Send reminder</button></span>` : ""}</li>`)}</ul>`
      : html`<p class="hint">No member was found with that name.</p>`;
  };
  const due = owing.filter(r => !r.reminded_at || Date.now() - new Date(r.reminded_at) > 7 * 86400000).length;
  return { rows, markup: owing.length ? html`${desk.may_decide && due ? html`<div class="offer"><p><b>${plural(due, "person", "people")}</b>
      ${due === 1 ? "has" : "have"} not received a reminder this week.${due > 40 ? " You can send 40 at a time." : ""}</p><button type="button" class="b" data-do="everybody">Send ${plural(Math.min(due, 40), "reminder")}</button></div>` : ""}
    ${outOf(owing, "not paid")}<div id="rows">${rows()}</div>` : empty("Everyone has paid", `All dues for ${desk.year} have been collected.`) };
}

/* ------------------------------------------------------------------------ paid */

function paidTab(desk, { paid }) {
  const rows = () => {
    const shown = paid.filter(matches);
    return shown.length ? html`<ul class="rows">${shown.map(r => html`<li><span><b>${r.name}</b>${studies(r)}</span><i>${money(r.usd)}, ${method(r.method)}<br>${
      dayYear(r.paid_on)}${r.by ? `, by ${r.by}` : ""}</i>${reach(r)}${desk.may_decide && !r.mine
      ? html`<span class="do"><button type="button" class="t" data-do="undo" data-id="${r.id}">Reverse</button></span>` : ""}</li>`)}</ul>`
      : html`<p class="hint">No member was found with that name.</p>`;
  };
  return { rows, markup: paid.length ? html`${outOf(paid, "paid")}<div id="rows">${rows()}</div>`
    : empty("No payments yet", `Confirmed payments for ${desk.year} will appear here.`) };
}

/* -------------------------------------------------------------------- by month */

function months(desk) {
  const by = {};
  desk.months.forEach(m => { (by[m.month] ??= { people: 0, usd: 0, ways: {} }); const x = by[m.month];
    x.people += m.people; x.usd += Number(m.usd); x.ways[m.method] = (x.ways[m.method] || 0) + Number(m.usd); });
  return Object.entries(by).sort(([a], [b]) => b.localeCompare(a));
}

function monthsTab(desk, { inAll, paid }) {
  const list = months(desk), ways = Object.keys(METHOD).filter(w => list.some(([, m]) => m.ways[w]));
  const more = [...new Set(desk.months.map(m => m.method))].filter(m => !METHOD[m]);
  if (!list.length) return { markup: empty("No payments yet", "The monthly totals will appear after the first payment.") };
  return { markup: html`<div class="tools"><p class="hint">You can use these totals for the monthly report to the Executive Committee.</p><span class="more">
      <button type="button" class="t" data-do="report">${icon("copy")}Copy report</button>
      <button type="button" class="t" data-do="saveMonths">${icon("save")}Download file</button></span></div>
    <div class="scroll" role="region" aria-label="Month by month" tabindex="0"><table><thead><tr><th scope="col">Month</th><th scope="col">Collected</th><th scope="col">Members</th>${[...ways, ...more].map(w => html`<th scope="col">${method(w)}</th>`)}</tr></thead>
    <tbody>${list.map(([m, x]) => html`<tr><th scope="row">${monthName(m)}</th><td><b>${money(x.usd)}</b></td><td>${x.people}</td>${[...ways, ...more].map(w =>
      html`<td>${x.ways[w] ? money(x.ways[w], "") : html`<span class="nil">0</span>`}</td>`)}</tr>`)}</tbody>
    <tfoot>${desk.deleted.length ? html`<tr><th scope="row">Deleted accounts</th><td>${money(desk.deleted.reduce((s, d) => s + Number(d.usd || 0), 0))}</td><td>${desk.deleted.length}</td><td colspan="${ways.length + more.length}"></td></tr>` : ""}
      <tr><th scope="row">Total ${desk.year}</th><td><b>${money(inAll)}</b></td><td>${paid.length + desk.deleted.length}</td><td colspan="${ways.length + more.length}"></td></tr></tfoot></table></div>` };
}

/* ------------------------------------------------------------------ the buttons */

function actions(desk, { sent, owing, paid, inAll }, app) {
  const who = id => desk.rows.find(r => r.id === id);
  const shown = () => ({ unpaid: owing, paid, check: sent }[(location.hash.split("-")[1] || "check")] || desk.rows).filter(matches);

  return {
    async proof({ path }, row) {
      const box = row.querySelector(".shot"), file = await proof(path);
      box.innerHTML = file.pdf
        ? html`<a class="b line" href="${file.url}" target="_blank" rel="noopener noreferrer">${icon("pdf")}Open PDF</a>`.text
        : html`<button type="button" data-do="look" data-url="${file.url}" aria-label="Enlarge the screenshot"><img src="${file.url}" alt="Payment screenshot"></button>`.text;
    },

    look({ url }) {
      const box = document.createElement("dialog");
      box.className = "look";
      box.innerHTML = html`<button type="button" class="b" autofocus>${icon("close")}Close</button><img src="${url}" alt="Payment screenshot">`.text;
      box.addEventListener("click", () => box.close());
      box.addEventListener("close", () => box.remove());
      document.body.append(box);
      box.showModal();
    },

    async confirm({ id }, el) {
      const r = who(id);
      if (r.method) await call("confirm_payment", { p_id: id, p_method: null });
      else if (!await how(r)) return;
      await inkIn(el.closest("li"));
      tell(`Payment confirmed. ${r.name} will receive an email.`);
      await app.changed();
    },

    async refuse({ id }) {
      const r = who(id);
      const done = await ask({ title: `Ask ${r.name.split(" ")[0]} for a new screenshot`, text: "They will receive your message by email and can upload a new screenshot.",
        fields: html`${choice("why", "Reason", WHY, "", { wide: true })}${area("note", "Message", "", { rows: 4 })}`,
        yes: "Send", run: async v => {
          if (!v.note && !v.why) throw new Error("Please choose a reason or write a message.");
          await call("reject_membership", { membership_id: id, member_message: v.note || v.why });
        } });
      if (done) { tell(`${r.name} will receive your message by email.`); await app.changed(); }
    },

    async cash({ id }) { if (await how(who(id))) { tell(`Payment confirmed. ${who(id).name} will receive an email.`); await app.changed(); } },

    async remind({ id }) {
      await call("remind_membership", { membership_id: id });
      tell(`${who(id).name} will receive the reminder by email.`);
      await app.again();
    },

    async everybody() {
      const r = await call("remind_unpaid", { p_year: desk.year });
      tell(r.left ? `${plural(r.sent, "reminder")} sent. The other ${r.left} can be sent tomorrow, because our email plan allows 100 emails per day.` : `${plural(r.sent, "reminder")} sent.`);
      await app.again();
    },

    async undo({ id }) {
      const r = who(id);
      const done = await ask({ title: `Reverse ${r.name.split(" ")[0]}'s payment?`, text: "Their membership will be marked as not paid, and they will receive your reason by email.",
        fields: area("why", "Reason", "", { rows: 3 }), yes: "Reverse payment",
        run: v => call("reverse_membership", { membership_id: id, reason: v.why }) });
      if (done) { tell("Payment reversed."); await app.changed(); }
    },

    async emails() {
      const list = emails(shown());
      await copy(list.join(", "), `${plural(list.length, "address", "addresses")} copied. Please paste them in the Bcc field of your email.`);
    },

    async save({ list }) {
      const rows = shown();
      await saveList(`${list} ${desk.year.replace("/", "-")}`,
        list === "paid" ? [...HEAD, "USD", "Method", "Paid on", "Confirmed by"] : [...HEAD, "Reminders", "Last reminder"],
        rows.map(r => list === "paid" ? [...person(r), r.usd, method(r.method), r.paid_on, r.by] : [...person(r), r.reminders, (r.reminded_at || "").slice(0, 10)]));
      tell(`${plural(rows.length, "name")} downloaded. Please delete the file when you no longer need it, because it contains personal details.`);
    },

    async report() {
      const lines = months(desk).map(([m, x]) => `${monthName(m)}: ${money(x.usd)} from ${plural(x.people, "member")} (${
        Object.entries(x.ways).map(([w, v]) => `${method(w)} ${money(v, "")}`).join(", ")})`);
      await copy([`Dues ${desk.year}, as of ${dayYear(app.board.today)}`, ...lines,
        `Total: ${money(inAll)}. Paid: ${paid.length + desk.deleted.length}. To verify: ${sent.length}. Not paid: ${owing.length}.`].join("\n"), "Report copied.");
    },

    async saveMonths() {
      await saveList(`dues by month ${desk.year.replace("/", "-")}`, ["Month", "Method", "Members", "USD"], desk.months.map(m => [m.month, method(m.method), m.people, m.usd]));
      tell("File downloaded.");
    },
  };

  /* Somebody who paid by hand never told the website how. */
  function how(r) {
    return ask({ title: `Record a payment for ${r.name.split(" ")[0]}`, text: `${money(desk.price)} for ${desk.year}. They will receive a confirmation email.`,
      fields: choice("way", "Payment method", Object.entries(METHOD), "Cash", { wide: true }), yes: "Mark as paid",
      run: v => call("confirm_payment", { p_id: r.id, p_method: v.way }) });
  }
}
