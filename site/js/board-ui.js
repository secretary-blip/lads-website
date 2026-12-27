/* =============================================================================
   LADS Board page: what every desk shares
   How a value gets into the page safely, the hand-drawn squares and teeth,
   dates on the Beirut clock, dialogs, and lists that leave as a file.
   ========================================================================== */

import { HALF, MARKS, PEN, ICONS } from "./board-ink.js";
import { saveFile, call } from "./board-data.js";

/* --------------------------------------------------- putting text on a page */

/* Names, notes and ideas are typed by anybody with an account, and the board
   reads them while signed in with every power it has. So nothing on this page
   is glued together by hand: a value inside html`...` is escaped unless it came
   out of html`...` itself. */
class Markup {
  constructor(text) { this.text = text; }
  toString() { return this.text; }
}

export function html(parts, ...values) {
  let out = parts[0];
  values.forEach((v, i) => { out += put(v) + parts[i + 1]; });
  return new Markup(out);
}

function put(v) {
  if (v === null || v === undefined || v === true || v === false) return "";
  if (v instanceof Markup) return v.text;
  if (Array.isArray(v)) return v.map(put).join("");
  return String(v).replace(/[&<>"']/g, c => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* For the drawings in board-ink.js and nothing else. */
const raw = text => new Markup(text);

/* ------------------------------------------------------------- the drawings */

export function icon(name) {
  return raw(`<svg class="ic" viewBox="0 0 256 256" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`);
}

/* Black ink is done and red ink is to do, everywhere on this page. */
export function square({ n = 0, done = false, sign = "" } = {}) {
  const inside = n ? raw(`<text x="29" y="39"${n > 99 ? ' class="long"' : ""}>${Number(n)}</text>`)
    : done ? raw(`<path class="sq-t" d="${PEN.tick}"/>`)
    : sign ? raw(`<svg x="14" y="14" width="30" height="30" viewBox="0 0 256 256"><path class="sq-i" d="${ICONS[sign]}"/></svg>`)
    : "";
  return html`<svg class="sq${n ? " todo" : done ? " done" : ""}" viewBox="0 0 58 58" aria-hidden="true"><path
    class="sq-b" d="${raw(PEN.box)}"/>${inside}</svg>`;
}

/* One committee's tooth. With nothing waiting the whole tooth is inked in. */
export function tooth(committee, { clear = false, n = 0 } = {}) {
  const mine = (MARKS[committee] || []).map(m => typeof m === "string"
    ? `<path d="${m}"/>` : `<path class="hide" d="${m.solid}"/><path d="${m.line}"/>`).join("");
  return raw(`<svg class="tooth${clear ? " clear" : ""}" viewBox="90 40 830 920" aria-hidden="true">
    <g class="ours"><path d="${HALF.outer}"/><path class="thin" d="${HALF.crown}"/><path class="thin" d="${HALF.root}"/></g>
    <g class="theirs">${mine}</g>${n ? `<text x="318" y="452">${Number(n)}</text>` : ""}</svg>`);
}

export function under() {
  return raw(`<svg class="u" viewBox="0 0 120 9" preserveAspectRatio="none" aria-hidden="true"><path d="${PEN.under}"/></svg>`);
}

/* The big squares on the first screen. Each one is a job, and it is inked in
   by hand once there is nothing left in it. */
export function bigSquare({ n, name, href, i = 0 }) {
  return html`<a class="job${n ? "" : " done"}" href="${href}">
    <svg viewBox="0 0 124 124" aria-hidden="true"><path class="job-b" d="${raw(PEN.big[i % 3])}"/>
      ${n ? "" : raw(`<path class="job-s" pathLength="100" d="${PEN.scribble}"/><path class="job-t" d="${PEN.bigTick}"/>`)}</svg>
    ${n ? html`<b>${n}</b>` : ""}<span>${name}${n ? "" : html`<i class="vh">, nothing waiting</i>`}</span></a>`;
}

export const bigShape = i => PEN.big[i % 3];

/* -------------------------------------------------- dates, on Beirut's clock */

/* The laptop may be set to anything, and so may a phone at an IADS congress.
   What the board types and reads is always the clock on the wall in Beirut. */
const TZ = "Asia/Beirut";
const fmt = {};
function show(value, options) {
  const key = JSON.stringify(options);
  fmt[key] = fmt[key] || new Intl.DateTimeFormat("en-GB", { timeZone: TZ, ...options });
  return fmt[key].format(new Date(value));
}

export const day = v => v ? show(v, { day: "numeric", month: "long" }) : "";
export const dayYear = v => v ? show(v, { day: "numeric", month: "long", year: "numeric" }) : "";
export const weekday = v => v ? show(v, { weekday: "long", day: "numeric", month: "long" }) : "";
export const clock = v => v ? show(v, { hour: "numeric", minute: "2-digit", hourCycle: "h23" }) : "";
export const monthName = v => show(v + "-15", { month: "long", year: "numeric" });

export function when(from, to) {
  if (!from) return "No date set";
  const first = `${weekday(from)}, ${clock(from)}`;
  if (!to) return first;
  return day(from) === day(to) ? `${first} to ${clock(to)}` : `${first}, to ${weekday(to)}, ${clock(to)}`;
}

export function dateBox(v) {
  return html`<span class="day" aria-hidden="true"><b>${show(v, { day: "numeric" })}</b>${show(v, { month: "short" })}</span>`;
}

export function ago(v) {
  if (!v) return "";
  const minutes = Math.round((Date.now() - new Date(v)) / 60000);
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  if (minutes < 60 * 24) return plural(Math.round(minutes / 60), "hour") + " ago";
  const days = Math.round(minutes / 60 / 24);
  return days === 1 ? "yesterday" : days < 60 ? `${days} days ago` : "on " + dayYear(v);
}

/* A moment as the value of <input type="datetime-local">, and back. */
export function toInput(v) {
  if (!v) return "";
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(v)).map(p => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
export function fromInput(value) {
  if (!value) return "";
  const wall = Date.parse(value + ":00Z");
  const offset = t => Date.parse(toInput(t) + ":00Z") - t;
  // Twice, so that the night the clocks change comes out right too.
  const first = wall - offset(wall);
  return new Date(wall - offset(first)).toISOString();
}

/* ------------------------------------------------------------ words, numbers */

export const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
export const list = names => names.length < 2 ? names.join("")
  : names.slice(0, -1).join(", ") + " and " + names[names.length - 1];

export function money(n, currency = "USD") {
  const v = Number(n) || 0;
  const figure = v.toLocaleString("en-GB", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  return currency === "EUR" ? `${figure} €` : `${figure} ${currency}`.trim();
}

/* The database keeps some of these in capitals or in code. */
export const METHOD = { whish: "Whish", "Bank transfer": "Bank transfer", OMT: "OMT", Cash: "Cash" };
export const method = m => METHOD[m] || m || "Not given";
export const studies = p => [p.class && (/^\d\w+$/.test(p.class) ? p.class + " year" : p.class), p.university].filter(Boolean).join(", ");

/** "Head, Voluntary" for a position as my_board() and desk_positions() give it. */
export const office = p => p.committee_name ? `${p.title}, ${shorter(p.committee_name)}` : p.title;
export const shorter = committee => String(committee || "").replace(/ Committee$/, "");

/* ---------------------------------------------------------- pieces of a page */

export const facts = rows => html`<dl class="facts">${rows.filter(r => r && r[1]).map(([k, v]) =>
  html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}</dl>`;

export const empty = (title, text = "") => html`<div class="none">${square({ done: true })}<p><b>${title}</b>${text}</p></div>`;

export const tabs = (label, items) => html`<nav class="tabs" aria-label="${label}">${items.map(t => html`<a
  href="${t.href}"${t.on ? html` aria-current="page"` : ""}>${t.name}${t.n === undefined ? "" : html` <i${t.red && t.n ? html` class="red"` : ""}>${t.n}</i>`}${under()}</a>`)}</nav>`;

/* Where to write to somebody. The address and number are always readable as
   text too, because a mailto link does nothing on a shared computer. */
export function whatsapp(phone) {
  const typed = String(phone || "").trim();
  let digits = typed.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (!typed.startsWith("+") && digits.length <= 8) digits = "961" + digits.replace(/^0/, "");
  return digits.length >= 10 ? "https://wa.me/" + digits : "";
}
export function reach(p) {
  const chat = whatsapp(p.phone);
  return html`<span class="reach">${chat ? html`<a href="${chat}" target="_blank" rel="noopener noreferrer"
      aria-label="WhatsApp ${p.name}">${icon("whatsapp")}</a>` : ""}${p.email ? html`<a
      href="mailto:${encodeURI(p.email)}" aria-label="Email ${p.name}">${icon("mail")}</a>` : ""}</span>`;
}

export const field = (name, label, value = "", { type = "text", hint = "", wide = false, required = false, attrs = "" } = {}) =>
  html`<div class="fd${wide ? " wide" : ""}"><label for="f-${name}">${label}</label><input id="f-${name}" name="${name}" type="${type}"
    value="${value ?? ""}" autocomplete="off"${required ? html` required` : ""} ${attrs}>${hint ? html`<small>${hint}</small>` : ""}</div>`;

export const area = (name, label, value = "", { hint = "", rows = 4 } = {}) =>
  html`<div class="fd wide"><label for="f-${name}">${label}</label><textarea id="f-${name}" name="${name}"
    rows="${rows}">${value ?? ""}</textarea>${hint ? html`<small>${hint}</small>` : ""}</div>`;

export const choice = (name, label, options, value = "", { hint = "", wide = false, on = "" } = {}) =>
  html`<div class="fd${wide ? " wide" : ""}"><label for="f-${name}">${label}</label><span class="sel"><select id="f-${name}" name="${name}"${on ? html` data-on="${on}" data-key="${name}"` : ""}>${options.map(([v, t]) =>
    html`<option value="${v}"${String(v) === String(value ?? "") ? html` selected` : ""}>${t}</option>`)}</select>${icon("down")}</span>${hint ? html`<small>${hint}</small>` : ""}</div>`;

export const seg = (name, label, options, value) =>
  html`<fieldset class="fd wide seg"><legend>${label}</legend><div>${options.map(([v, t], i) => html`<label><input type="radio"
    name="${name}" value="${v}"${v === value ? html` checked` : ""} id="f-${name}-${i}"><span>${t}</span></label>`)}</div></fieldset>`;

/* A bar per row, on one baseline: how many of the whole. The figure is written
   beside it, so nothing has to be read off the length. */
export function bars(rows, most = Math.max(1, ...rows.map(r => r.of ?? r.is))) {
  const w = n => (100 * n / most).toFixed(2);
  return html`<ul class="bars">${rows.map(r => html`<li><span>${r.name}</span>
    <svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">${r.of === undefined ? "" : html`<rect
      class="of" width="${w(r.of)}" height="10"/>`}<rect class="is" width="${w(r.is)}" height="10"/></svg>
    <span class="bar-n"><b>${r.is}</b>${r.of === undefined ? "" : ` of ${r.of}`}${r.more ? html` <i>${r.more}</i>` : ""}</span></li>`)}</ul>`;
}

/* ------------------------------------------------------------------- dialogs */

/** What somebody typed in a form, by field name. */
export function typed(form) {
  const out = {};
  new FormData(form).forEach((v, k) => { out[k] = typeof v === "string" ? v.trim() : v; });
  form.querySelectorAll('input[type="checkbox"][name]').forEach(c => { out[c.name] = c.checked; });
  return out;
}

/**
 * A question that covers the page. `run` does the work and the dialog only
 * closes once it has worked: a refusal is shown in it, with everything that
 * was typed still there. Resolves to false when somebody thinks better of it.
 */
export function ask({ title, text, fields = "", yes = "Yes", no = "Cancel", run = async () => {} }) {
  return new Promise(done => {
    const box = document.createElement("dialog");
    box.className = "ask";
    box.innerHTML = html`<form novalidate><h2 tabindex="-1">${title}</h2>${text ? html`<p>${text}</p>` : ""}
      ${fields ? html`<div class="form">${fields}</div>` : ""}<p class="err" role="alert"></p>
      <div class="go"><button type="submit" class="b">${yes}</button><button type="button" class="t" data-no>${no}</button></div></form>`.text;
    document.body.append(box);
    const form = box.firstElementChild, err = box.querySelector(".err"), go = box.querySelector(".b");
    const back = document.activeElement;
    let answer = false;
    box.addEventListener("close", () => { box.remove(); if (back && back.isConnected) back.focus(); done(answer); });
    box.querySelector("[data-no]").addEventListener("click", () => box.close());
    box.addEventListener("click", e => { if (e.target === box && !form.querySelector("input, textarea")) box.close(); });
    form.addEventListener("submit", async e => {
      e.preventDefault();
      go.disabled = true; err.textContent = "";
      try { answer = (await run(typed(form), form)) ?? true; box.close(); }
      catch (x) { err.textContent = x.message; go.disabled = false; }
    });
    box.showModal();
    const first = form.querySelector("input:not([type=radio]), textarea, select");
    (first || form.firstElementChild).focus();
  });
}

let quiet;
/** One line at the bottom of the screen, read out by a screen reader. */
export function tell(text, wrong = false) {
  const at = document.getElementById("said");
  at.textContent = text;
  at.classList.add("on");
  at.classList.toggle("wrong", wrong);
  clearTimeout(quiet);
  quiet = setTimeout(() => at.classList.remove("on"), wrong ? 9000 : 5000);
}

/* ------------------------------------------------- lists that leave the page */

export async function copy(text, what) {
  try {
    await navigator.clipboard.writeText(text);
    tell(what);
  } catch {
    await ask({ title: "Copy the text below", yes: "Done", no: "Close",
      text: "Your browser blocked automatic copying. Please select the text and copy it.", fields: area("text", "Text", text, { rows: 8 }) });
  }
}

export const emails = people => people.map(p => p.email).filter(Boolean);

/* A spreadsheet runs whatever starts with = or @, and a member chooses their
   own name. A mark in front turns it back into text. A phone number may keep
   its plus sign. */
const cell = v => {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  const safe = /^[=@]/.test(s) || (/^[+-]/.test(s) && !/^[+-][\d\s().-]*$/.test(s)) ? "'" + s : s;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** Every list that is saved as a file is noted in the board's log. */
export async function saveList(name, head, rows) {
  await call("note_download", { p_list: name, p_rows: rows.length });
  const lines = [head, ...rows].map(r => r.map(cell).join(",")).join("\r\n");
  // The mark at the start makes Excel read accents and Arabic correctly.
  saveFile(`LADS ${name} ${toInput(new Date()).slice(0, 10)}.csv`, "\uFEFF" + lines);
}

/** Resolves once a finished row has been inked in, or at once without motion. */
export function inkIn(row) {
  if (!row || matchMedia("(prefers-reduced-motion: reduce)").matches) return Promise.resolve();
  row.classList.add("inked");
  return new Promise(done => setTimeout(done, 700));
}
