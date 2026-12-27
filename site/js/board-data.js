/* =============================================================================
   LADS Board page: the only door to the database
   Every desk goes through call(). Nothing else on this page may talk to
   Supabase, so there is one place to read when asking what the page can do.
   ========================================================================== */

import { sb, requireAuth, proofUrl } from "./portal.js";

/* Set when the database has no my_board() yet, so the page can say what to do
   about it instead of "something went wrong". */
export class NotReady extends Error {}

/**
 * Run one database function and give back its answer.
 *
 * The database checks the position of whoever is asking before it answers, and
 * refuses in a sentence written for them ("Attendance opens on the day"). Those
 * are passed on as they are. Everything else is put into words here.
 */
export async function call(name, args = {}) {
  const { data, error } = await sb.rpc(name, args);
  if (!error) return data;
  if (error.code === "P0001") throw new Error(error.message);
  console.error(name, error);
  if (["PGRST202", "42883"].includes(error.code)) throw new NotReady("The database update for this page has not been run yet.");
  if (error.code === "42501") throw new Error("Your position does not have access to this.");
  if (/^PGRST30/.test(error.code || "")) throw new Error("Your session has expired. Please reload the page and sign in again.");
  if (/^22/.test(error.code || "")) throw new Error("One of the dates or numbers is not valid. Please check them.");
  if (/fetch|network|load failed/i.test(error.message || ""))
    throw new Error("The connection was lost. Please reload the page and check whether the change was saved before you try again.");
  throw new Error("The change could not be saved: " + error.message);
}

/* ------------------------------------------------------ coming in and leaving */

const RETURN = "lads-board-at";

/**
 * Nobody gets past this without a session, and without the second step if they
 * have one. An email about a payment links to #dues, and the way through the
 * sign-in page drops everything after the #, so it is put aside here.
 */
export async function start() {
  try {
    if (location.hash) sessionStorage.setItem(RETURN, location.hash);
    if (!(await requireAuth())) return false;
    const at = sessionStorage.getItem(RETURN);
    sessionStorage.removeItem(RETURN);
    if (at && !location.hash) history.replaceState(null, "", at);
  } catch { return Boolean(await requireAuth()); }
  return true;
}

export async function leave(to = "index.html") {
  await sb.auth.signOut({ scope: "local" });
  location.replace(to);
}

/* ---------------------------------------------------------------------- files */

/** A payment screenshot: a link that stops working after five minutes. */
export async function proof(path) {
  const url = await proofUrl(path);
  if (!url) throw new Error("The file could not be opened.");
  return { url, pdf: /\.pdf$/i.test(path) };
}

export function saveFile(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/* ------------------------------------------------- the second step at sign-in */

function must({ data, error }) {
  if (error) throw new Error(/code|challenge/i.test(error.message)
    ? "The code is not correct. Please wait for a new code and try again." : error.message);
  return data;
}

export const step = {
  /** Finished ones only. Half of a set-up protects nothing. */
  async list() { return must(await sb.auth.mfa.listFactors()).totp; },

  /** Starts a set-up. Gives the picture to scan and the same secret as text. */
  async begin() {
    // Supabase keeps the leftovers of a set-up that was closed half way, and
    // refuses a second one under the same name.
    for (const f of must(await sb.auth.mfa.listFactors()).all)
      if (f.status !== "verified") await sb.auth.mfa.unenroll({ factorId: f.id });
    const f = must(await sb.auth.mfa.enroll({ factorType: "totp", friendlyName: "Phone", issuer: "LADS" }));
    // The picture comes as an address with a bare <svg> in it, and the first #
    // inside would end it.
    const [head, ...svg] = f.totp.qr_code.split(","), drawing = svg.join(",");
    return { id: f.id, secret: f.totp.secret, link: f.totp.uri,
             picture: drawing.startsWith("<") ? `${head},${encodeURIComponent(drawing)}` : f.totp.qr_code };
  },

  /** The first code finishes a set-up. Every other device is signed out. */
  async finish(factorId, code) {
    must(await sb.auth.mfa.challengeAndVerify({ factorId, code }));
    await sb.auth.signOut({ scope: "others" });
  },

  async remove(factorId) {
    must(await sb.auth.mfa.unenroll({ factorId }));
    await sb.auth.refreshSession();
  },
};
