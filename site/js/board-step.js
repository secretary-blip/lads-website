/* =============================================================================
   LADS Board page: the second step at sign-in
   A code from an app on the phone, asked for after the password. Setting it up
   is three lines: get an app, scan the square, type what it shows.
   ========================================================================== */

import { step as factor } from "./board-data.js";
import { html, icon, square, ask, tell, copy, dayYear } from "./board-ui.js";

export async function step(_, app) {
  const now = app.board.second_step, [on] = await factor.list();
  if (on) return already(on, now, app);

  const made = await factor.begin();
  app.show(html`<h1 tabindex="-1">Two-step sign-in</h1>
    <p class="lead">After your password, you will enter a code from your phone. This protects members' details if someone learns your password.${now.from ? ` It is required for the whole board from ${dayYear(now.from)}.` : ""}</p>
    <ol class="three">
      <li><h2>Install an authenticator app</h2><p>You can use Google Authenticator, Microsoft Authenticator or the Passwords app on an iPhone.</p></li>
      <li><h2>Scan this code with the app</h2><div class="scan"><img src="${made.picture}" width="200" height="200" alt="QR code to scan with the authenticator app"><div>
        <p>If you are reading this on your phone:</p><a class="b line" href="${made.link}">Open the app</a>
        <p>You can also type this key into the app:</p><p class="secret">${made.secret.replace(/(.{4})/g, "$1 ").trim()}</p><button type="button" class="t" data-do="copy">${icon("copy")}Copy the key</button></div></div></li>
      <li><h2>Enter the 6-digit code from the app</h2><form class="code" data-do="finish" novalidate><label class="vh" for="f-code">6-digit code</label>
        <input id="f-code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000"><button type="submit" class="b">Turn on</button></form></li>
    </ol>
    <p class="hint">If you lose your phone, the President, the Vice-President or the General Secretary can reset this, and you can set it up again.</p>`, {
    copy: () => copy(made.secret, "Key copied."),
    async finish({ code }) {
      const digits = code.replace(/\D/g, "");
      if (digits.length !== 6) throw new Error("Please enter all 6 digits of the code.");
      await factor.finish(made.id, digits);
      tell("Two-step sign-in is on. You have been signed out on your other devices.");
      await app.refresh();
      if (now.ok) await app.again(); else app.go("#today");
    },
  });
}

function already(on, now, app) {
  app.show(html`<h1 tabindex="-1">Two-step sign-in</h1>
    <div class="none">${square({ done: true })}<p><b>Two-step sign-in is on</b>It has been on since ${dayYear(on.created_at)}. You enter a code from your phone each time you sign in.</p></div>
    <p class="hint">If you are changing your phone, turn it off here while you still have the old phone. Then set it up again with the new one.</p>
    <div class="go"><button type="button" class="t" data-do="off">Turn off</button></div>`, {
    async off() {
      const done = await ask({ title: "Turn off two-step sign-in?", yes: "Turn off", run: () => factor.remove(on.id),
        text: now.from ? `It is required for the whole board from ${dayYear(now.from)}, so you will be asked to set it up again.` : "After this, only your password will be needed to open the Board page." });
      if (done) { tell("Two-step sign-in is off."); await app.refresh(); await app.again(); }
    },
  });
}
