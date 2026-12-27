/* =============================================================================
   LADS Board page: the menu, and getting from one desk to another

   The database says which desks open for whoever is signed in (my_board). This
   file turns that into a menu made for their position and draws the desk they
   pick. It protects nothing: every desk asks the database again, and the
   database is what refuses.
   ========================================================================== */

import { start, call, leave, NotReady } from "./board-data.js";
import { html, icon, square, under, tell, typed, office } from "./board-ui.js";
import { today } from "./board-today.js";
import { dues } from "./board-dues.js";
import { approvals, committees, committee, activity, helpers } from "./board-committee.js";
import { members, positions, numbers, log } from "./board-people.js";
import { idrp } from "./board-idrp.js";
import { step } from "./board-step.js";

const SCREENS = { today, dues, approvals, committees, committee, activity, members, positions, numbers, log, idrp, step };

const $ = id => document.getElementById(id);
const slug = id => id.replace(/_/g, "-");

/* ------------------------------------------------------------------ the menus */

/* Every line a menu can have: its name, its sign, and which desk from the
   database has to be open for it. `part` picks the number beside it. */
const LINES = {
  "approvals":      ["Approvals", "approve", "approvals"],
  "dues":           ["Dues", "coins", "money"],
  "dues-check":     ["To verify", "coins", "money"],
  "dues-unpaid":    ["Not paid", "owing", "money", "none"],
  "dues-paid":      ["Paid", "paid", "money", "none"],
  "dues-months":    ["By month", "months", "money", "none"],
  "committees":     ["Committees", "tooth", "committees"],
  "members":        ["Members", "people", "people"],
  "members-missing": ["Missing details", "missing", "people"],
  "positions":      ["Positions", "badge", "positions"],
  "numbers":        ["Statistics", "numbers", "numbers"],
  "log":            ["Log", "log", "log"],
  "log-money":      ["Payments log", "log", "money", "none"],
  "idrp":           ["IDRP", "flask", "idrp"],
  "idrp-teams":     ["Teams", "flask", "idrp", "teams"],
  "idrp-people":    ["Participants", "globe", "idrp", "none"],
  "idrp-sessions":  ["Sessions", "session", "idrp", "sessions"],
  "idrp-fees":      ["Fees", "coins", "idrp", "fees"],
  "admin-journal.html":   ["Journal Club", "book", "journal"],
  "admin-media.html":     ["Photographs", "photo", "photos"],
  "admin-instagram.html": ["Instagram", "instagram", "instagram"],
};

/* One menu per position, in the order its duties come in the LADS rules. A
   line is left out when the database did not open that desk, so a mistake in
   this table can only ever show too little. */
const PRESIDENT = [
  ["Management", ["approvals", "committees", "dues", "positions"]],
  ["Records", ["members", "numbers", "log"]],
  ["Programs", ["idrp", "admin-journal.html", "admin-media.html", "admin-instagram.html"]],
];
const MENUS = {
  president: PRESIDENT,
  vice_president: PRESIDENT,
  executive: PRESIDENT,
  general_secretary: [
    ["Members", ["members", "members-missing", "positions", "log"]],
    ["Management", ["approvals", "committees", "dues"]],
    ["Programs", ["idrp", "admin-journal.html", "admin-media.html", "admin-instagram.html"]],
    ["Reports", ["numbers"]],
  ],
  treasurer: [
    ["Dues", ["dues-check", "dues-unpaid", "dues-paid", "dues-months"]],
    ["Research program", ["idrp-fees"]],
    ["Records", ["members", "numbers", "log-money"]],
  ],
  iads_delegate: [
    ["Research program", ["idrp-teams", "idrp-people"]],
    ["Reports", ["numbers"]],
  ],
  research_officer: [
    ["Research program", ["idrp-teams", "idrp-people", "idrp-sessions", "idrp-fees"]],
    ["Programs", ["admin-journal.html"]],
  ],
  journal_organiser: [["Programs", ["admin-journal.html"]]],
  // After the lines of their own committee, which committeeLines() adds.
  head: [["Programs", ["idrp", "admin-journal.html", "admin-media.html", "admin-instagram.html"]]],
};
MENUS.deputy_head = MENUS.head;

function committeeLines(desk) {
  const at = `#committee-${slug(desk.committee)}`, w = desk.parts || {};
  return [desk.name.replace(/ Committee$/, ""), [
    { href: at + "-applications", name: "Applications", sign: "tray", n: w.applications, queue: true },
    { href: at + "-ideas", name: "Ideas", sign: "idea", n: w.ideas, queue: true },
    { href: at + "-activities", name: "Activities", sign: "calendar", n: (w.returned || 0) + (w.attendance || 0) },
    { href: at + "-team", name: "Team", sign: "team" },
    { href: at + "-help", name: helpers(desk.committee), sign: "heart" },
  ]];
}

/** Groups of lines for everything this person holds, each line once. */
function menuFor(board) {
  const open = Object.fromEntries(board.menu.map(m => [m.id, m]));
  const seen = new Set(), groups = [];
  const add = (title, lines) => {
    const fresh = lines.filter(l => l && !seen.has(l.href));
    fresh.forEach(l => seen.add(l.href));
    if (fresh.length) groups.push([title, fresh]);
  };
  const line = key => {
    const [name, sign, desk, part] = LINES[key], from = open[desk];
    if (!from) return null;
    const n = part ? (from.parts ? from.parts[part] : part === "none" ? 0 : from.waiting) : from.waiting;
    return { href: key.endsWith(".html") ? key : "#" + key, name, sign, n: n || 0, away: key.endsWith(".html"),
             queue: ["approvals", "dues-check"].includes(key) || (key === "idrp-fees" && board.positions.some(p => p.office === "treasurer")) };
  };
  board.positions.forEach(p => {
    if (p.committee) board.menu.filter(m => m.id === "committee" && m.committee === p.committee)
      .forEach(m => add(...committeeLines(m)));
    (MENUS[p.office] || []).forEach(([title, keys]) => add(title, keys.map(line)));
  });
  return groups;
}

/* ---------------------------------------------------------------- the left side */

let board = null;

function drawSide() {
  $("who").innerHTML = html`<b>${board.me.name}</b>${board.positions.map(p => html`<span>${office(p)}</span>`)}`.text;
  const groups = menuFor(board);
  const safe = board.second_step.on;
  groups.unshift(["", [{ href: "#today", name: "Overview", sign: "today" }]]);
  groups.push(["Your account", [
    { href: "#step", name: "Two-step sign-in", sign: "shield", done: safe, mark: !safe },
    { href: "account.html", name: "Member portal", sign: "me", away: true },
  ]]);
  $("menu").innerHTML = html`${groups.map(([name, lines]) => html`${name ? html`<h2>${name}</h2>` : ""}<ul>${lines.map(l => html`<li><a
    href="${l.href}">${square({ n: l.n, done: l.done ?? (l.queue && !l.n), sign: l.sign })}<span
    >${l.name}${under()}</span>${l.n ? html`<i class="vh">, ${l.n} waiting</i>` : ""}${l.mark ? html`<em>Set up</em>` : ""}${l.away ? icon("away") : ""}</a></li>`)}</ul>`)}`.text;
  lineOf(location.hash || "#today")?.setAttribute("aria-current", "page");
}

/* A desk opened without naming a tab shows its first one. */
const FIRST_TAB = { "#dues": "#dues-check", "#idrp": "#idrp-teams" };

/* #dues-paid belongs to its own line, or to #dues when the menu has no closer
   one. One committee belongs to Committees, for whoever looks after all nine. */
function lineOf(hash) {
  const at = FIRST_TAB[hash] || hash, lines = [...$("menu").querySelectorAll("a")].filter(a => a.hash);
  const own = lines.filter(a => at === a.hash || at.startsWith(a.hash + "-")).sort((a, b) => b.hash.length - a.hash.length)[0];
  return own || (at.startsWith("#committee-") ? lines.find(a => a.hash === "#committees") : undefined);
}

/* --------------------------------------------------------------- the right side */

const panel = $("panel");
let acts = {}, turn = 0, current = { moved: false, drawn: false };

/** Puts a desk on the page. `actions` answers its buttons, by data-do. */
function show(markup, actions = {}) {
  // Rows that were open stay open, and the keyboard stays where it was.
  const open = new Set([...panel.querySelectorAll("details[open][data-key]")].map(d => d.dataset.key));
  const key = document.activeElement?.dataset?.key;
  acts = actions;
  panel.innerHTML = markup.text;
  // On a phone the tabs are wider than the screen, and the one that is open
  // may be past its edge.
  const tab = panel.querySelector(".tabs [aria-current]"), row = tab?.parentElement;
  if (row) row.scrollLeft = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
  if (current.drawn) {
    panel.querySelectorAll("details[data-key]").forEach(d => { if (open.has(d.dataset.key)) d.open = true; });
    if (key) panel.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
    return;
  }
  current.drawn = true;
  const head = panel.querySelector("h1");
  document.title = `${head ? head.textContent : "Board"} | LADS Board`;
  scrollTo(0, 0);
  if (current.moved) arrive(head);
  panel.classList.remove("in"); void panel.offsetWidth; panel.classList.add("in");
}

/* Where the keyboard goes after a move: the new heading. On a phone the menu is
   a screen of its own, so the way back leads to the line somebody left from. */
const phone = matchMedia("(max-width: 959px)");
let here = location.hash, left = "";
function arrive(head) {
  if (!phone.matches || document.body.classList.contains("at-desk")) { head?.focus({ preventScroll: true }); return; }
  const line = lineOf(left);
  (line || $("menu")).focus({ preventScroll: true });
  line?.scrollIntoView({ block: "center" });
}

/* The numbers in the menu, after something was decided. */
async function refresh() {
  board = await call("my_board");
  drawSide();
}

/* The same, and the desk it was decided on. */
const changed = () => Promise.all([refresh(), draw(false)]);

/* #committee-public-health-ideas is a screen, a committee and a tab. The ids
   are put together from letters, digits and hyphens only, so an address can be
   sent in a chat and still work. */
function place() {
  const hash = decodeURIComponent(location.hash.slice(1)) || "today";
  const name = hash.split("-")[0], rest = hash.slice(name.length + 1);
  if (name !== "committee") return [name, rest];
  const id = Object.keys(board.committees).find(c => rest === slug(c) || rest.startsWith(slug(c) + "-"));
  return [name, { id, tab: id ? rest.slice(slug(id).length + 1) : "" }];
}

async function draw(moved) {
  const mine = ++turn;
  current = { moved, drawn: !moved && current.drawn };
  // Everything a desk is given to work with. An answer that arrives after
  // somebody has moved on to another desk is dropped.
  const app = {
    board, changed, refresh,
    opens: desk => board.menu.some(m => m.id === desk),
    leads: id => board.menu.some(m => m.id === "committee" && m.committee === id),
    show: (markup, actions) => { if (turn === mine) show(markup, actions); },
    again: () => draw(false),
    go: hash => { if (location.hash === hash) draw(true); else location.hash = hash; },
  };
  document.body.classList.toggle("at-desk", !["", "#today"].includes(location.hash));
  const slow = setTimeout(() => { if (turn === mine && moved) panel.innerHTML = html`<p class="wait" role="status">Loading&hellip;</p>`.text; }, 350);
  try {
    const [name, rest] = place();
    if (!SCREENS[name]) throw new Error("This page does not exist.");
    await SCREENS[name](rest, app);
  } catch (x) {
    if (turn !== mine) return;
    // With the desk still in front of them, one line at the bottom will do.
    if (current.drawn) { tell(x.message, true); return; }
    app.show(html`<h1 class="long" tabindex="-1">This page could not be opened</h1><p class="lead">${x.message}</p>
      <div class="go"><a class="b line" href="#today">Back to the overview</a></div>`);
    if (x.name !== "Error") console.error(x);
  } finally { clearTimeout(slow); }
}

async function run(name, el, value) {
  if (!acts[name] || el.getAttribute("aria-busy") === "true") return;
  el.setAttribute("aria-busy", "true");
  try { await acts[name](value, el); }
  catch (x) { tell(x.message, true); if (x.name !== "Error") console.error(x); }
  finally { el.removeAttribute("aria-busy"); }
}

panel.addEventListener("click", e => {
  const el = e.target.closest("[data-do]");
  if (el && el.tagName !== "FORM") run(el.dataset.do, el, el.dataset);
});
panel.addEventListener("submit", e => {
  e.preventDefault();
  if (e.target.dataset.do) run(e.target.dataset.do, e.target, typed(e.target));
});
panel.addEventListener("input", e => {
  const el = e.target.closest("[data-on]");
  if (el) acts[el.dataset.on]?.(el.value, el);
});
// Opening a row is the moment its screenshot or its answers are fetched.
panel.addEventListener("toggle", e => {
  if (e.target.open && e.target.dataset.opens) run(e.target.dataset.opens, e.target, e.target.dataset);
}, true);

addEventListener("hashchange", () => { left = here; here = location.hash; drawSide(); draw(true); });

/* ------------------------------------------------------- light, dark and leaving */

const root = document.documentElement, dark = matchMedia("(prefers-color-scheme: dark)");
const isDark = () => (root.dataset.theme || (dark.matches ? "dark" : "light")) === "dark";
function paintTheme() {
  const b = $("light");
  b.innerHTML = icon(isDark() ? "sun" : "moon").text;
  b.setAttribute("aria-label", isDark() ? "Switch to light" : "Switch to dark");
}
$("light").addEventListener("click", () => {
  root.dataset.theme = isDark() ? "light" : "dark";
  try { localStorage.setItem("lads-theme", root.dataset.theme); } catch { /* private window */ }
  paintTheme();
});
dark.addEventListener("change", paintTheme);
paintTheme();

/* The address after the # is a desk, so this link cannot be left to the browser. */
$("skip").addEventListener("click", e => { e.preventDefault(); panel.focus(); });

$("leave").innerHTML = icon("leave").text;
$("leave").addEventListener("click", () => leave());
$("home").insertAdjacentHTML("afterbegin", icon("back").text);

/* A board page left open on a faculty computer is everybody's phone number on
   a faculty computer. An hour without a key or a click signs this browser out. */
const IDLE = 60 * 60 * 1000;
let last = Date.now();
["pointerdown", "keydown"].forEach(t => addEventListener(t, () => { last = Date.now(); }, { passive: true }));
setInterval(() => { if (board && Date.now() - last > IDLE) leave("login.html?next=board.html"); }, 60 * 1000);

/* Coming back to a tab that was left open: the numbers in the menu are asked
   for again. The desk itself is left alone, because somebody may be half way
   through a sentence on it. */
let asked = Date.now();
document.addEventListener("visibilitychange", async () => {
  if (document.hidden || !board || Date.now() - asked < 5 * 60 * 1000) return;
  asked = Date.now();
  try { board = await call("my_board"); drawSide(); } catch { /* the next click will say so */ }
});

/* --------------------------------------------------------------------- starting */

function stop(head, text, link, name) {
  document.body.classList.add("closed");
  current = { moved: false, drawn: false };
  show(html`<h1 tabindex="-1">${head}</h1><p class="lead">${text}</p>
    ${link ? html`<div class="go"><a class="b" href="${link}">${name}</a></div>` : ""}`);
}

async function begin() {
  current = { moved: false, drawn: false };
  try {
    if (!(await start())) return;
    board = await call("my_board");
    if (!board.positions.length)
      return stop("Board members only", "This page is for people who hold a position on the LADS board. If you hold one, please ask the General Secretary to add it to your account.",
        "account.html", "Go to my account");
    if (!board.second_step.ok && board.second_step.on) return location.replace("second-step.html?next=board.html");
    document.body.classList.remove("closed");
    // The board has decided that everybody needs the second step, and this
    // person has not set theirs up. Nothing else opens until they have.
    if (!board.second_step.ok) location.hash = "#step";
    drawSide();
    await draw(false);
  } catch (x) {
    if (x instanceof NotReady)
      stop("Database update needed", "The database has to be updated before this page can open. In Supabase, open the SQL Editor and run files 36, 37 and 38 from the db folder, in that order.");
    else stop("The page could not be loaded", x.message, "board.html", "Try again");
  }
}

await begin();
