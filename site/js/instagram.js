/* =============================================================================
   LADS, what the public pages show from Instagram

   Loaded by index.html and news.html. Plain fetch, not supabase-js, so a
   visitor downloads no client library for it.

   Everything here is an addition. If the request fails, or the sync has not
   been turned on yet, the page stays exactly as it is written in the HTML.
   ========================================================================== */

/* The same two values as in portal.js, which cannot be imported here because it
   starts the full client. The key is meant to be public, see README. */
const SUPABASE_URL = "https://fazswkdinsbqymgwlebr.supabase.co";
const SUPABASE_KEY = "sb_publishable_O36-PFnAMT9-E_tlXtdYBQ_tISXojd6";

async function read(path) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_KEY } });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

const esc = s => String(s ?? "").replace(/[&<>"]/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const day = iso => new Date(iso).toLocaleDateString("en-GB",
  { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Beirut" });

/* Cloudflare shrinks a photograph to the width it is shown at, which turns a few
   hundred kilobytes into a few dozen. wrangler.jsonc turns that on and says which
   address it may read from. Where that service does not exist, on localhost for
   one, the image falls back to the original file. */
function photo(path, sizes) {
  const full = `${SUPABASE_URL}/storage/v1/object/public/media/${path}`;
  const at = w => `/cdn-cgi/image/width=${w},fit=scale-down,quality=75,format=auto/${full}`;
  return `<img src="${esc(at(640))}" srcset="${esc(at(320))} 320w, ${esc(at(640))} 640w"` +
    ` sizes="${sizes}" data-full="${esc(full)}" alt="" loading="lazy" decoding="async">`;
}
document.addEventListener("error", e => {
  const img = e.target;
  if (img.tagName !== "IMG" || !img.dataset.full) return;
  const full = img.dataset.full;
  delete img.dataset.full;
  img.removeAttribute("srcset");
  img.src = full;
}, true);

/* The start of a caption, without its hashtags. The post is one tap away. */
function gist(caption) {
  const words = caption.replace(/#[\p{L}\p{M}\p{N}_]+/gu, "").replace(/\s+/g, " ").trim();
  const end = words.length > 140 ? words.lastIndexOf(" ", 140) : -1;
  return end > 0 ? words.slice(0, end) + "\u2026" : words;
}

const BADGE = {
  VIDEO: '<svg class="ig-badge" viewBox="0 0 24 24" aria-hidden="true"><path d="M7.5 4.8v14.4L19 12z"/></svg>',
  CAROUSEL_ALBUM: '<svg class="ig-badge" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h11a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M3 8v11a2 2 0 0 0 2 2h11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
};

/**
 * Fill the page's #wall section with the latest posts and show it.
 * If the section names another one in data-replaces, that one steps aside.
 */
export async function showWall(count) {
  const wall = document.getElementById("wall");
  let posts;
  try { posts = await read(`rpc/instagram_wall?p_limit=${count}`); }
  catch (err) { console.error(err); return; }

  // Rows are four wide on a computer and two on a phone. Only full rows.
  posts = posts.slice(0, posts.length - posts.length % 4);
  if (!posts.length) return;

  wall.querySelector(".ig-wall").innerHTML = posts.map(p => `
    <li><a href="${esc(p.permalink)}" target="_blank" rel="noopener">
      <span class="ig-shot">${photo(p.image, "(min-width:760px) 270px, 46vw")}${BADGE[p.media_type] || ""}</span>
      <span class="ig-date">${esc(day(p.posted_at))}</span>
      <span class="ig-cap" dir="auto">${esc(gist(p.caption) || "See this post on Instagram")}</span>
    </a></li>`).join("");
  wall.hidden = false;
  const old = document.getElementById(wall.dataset.replaces);
  if (old) old.hidden = true;
}

/** Put the news items above the ones written into news.html. */
export async function showNews() {
  let items;
  try {
    items = await read("news?select=title,body,published_on,image_url,permalink" +
      "&published=is.true&order=published_on.desc,created_at.desc");
  } catch (err) { console.error(err); return; }
  if (!items.length) return;

  document.getElementById("news-when").textContent = "Latest";
  document.querySelector(".timeline").insertAdjacentHTML("afterbegin", items.map(n => `
    <article class="entry">
      ${n.image_url ? `<span class="entry-shot">${photo(n.image_url, "(min-width:820px) 190px, 28vw")}</span>` : ""}
      <span class="date">${esc(day(n.published_on))}</span>
      <h3 dir="auto">${esc(n.title)}</h3>
      ${n.body ? `<p dir="auto">${esc(n.body)}</p>` : ""}
      ${n.permalink ? `<p class="entry-link"><a href="${esc(n.permalink)}" target="_blank" rel="noopener"
        aria-label="See the post on Instagram: ${esc(n.title)}">See the post on Instagram</a></p>` : ""}
    </article>`).join(""));
}
