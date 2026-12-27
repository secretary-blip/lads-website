# LADS Digital Infrastructure, Handover

Everything the Association runs on, who controls it, and how to keep it working.
Written for the General Secretary. Hand this to your successor.

---

## 1. What we own

| Thing | Where | Cost | Renews |
|---|---|---|---|
| Domain, ladslb.org | Namecheap | ~$14/year | Yearly, auto-renew ON |
| Website hosting | Cloudflare | Free | Never expires |
| Membership database | Supabase | Free | Never expires |
| Email + Drive | Google Workspace for Nonprofits | Free | Yearly re-verification |

Only real cost is the domain. **If the domain lapses, the website, the email, and
the Workspace account all break at once.** Keep auto-renew on and keep a working
card on the Namecheap account.

---

## 2. Accounts and who holds them

All of them should be under the LADS Google account, not a personal one.
When the board changes, transfer these before anything else.

- Namecheap, holds the domain
- Cloudflare, hosts the site
- GitHub, holds the files the site is made of
- Supabase, holds member data
- Google Workspace admin, admin.google.com

These are the keys to everything. What each board member may do on the website is
separate, and is given on the Board page: `docs/BOARD_SETUP.md`.

Store the passwords in one place the Executive Committee can reach.

---

## 3. Updating the website

### The safe way
Tell Claude what to change. It opens a pull request on GitHub, with a trial copy of
the site to look at. Press **Merge** and Cloudflare publishes it within two minutes.

If something breaks: open the same pull request, press **Revert**, and merge that.

### Edits you can make yourself
Open the file on GitHub, press the pencil, change text between `>` and `<`, commit.

| Want to change | File | Look for |
|---|---|---|
| Add a news item | news.html | copy a `<div class="news-item">` block |
| Committee head changed | committees.html and about.html | the person's name |
| Whish number | join.html | "Not available at this moment" |
| Contact email | all pages | info@ladslb.org |

### Do not edit without help
- `css/style.css`, controls the whole look of every page
- the `<script>` block at the bottom of `join.html`, this is the registration form

---

## 4. Supabase, checking it works

### Monthly, two minutes
1. supabase.com, open the LADS project
2. **SQL Editor**, run `select * from public.verify_architecture();`
3. `PASS` means the check is fine and `INFO` is for information. `FAIL` and `WARN`
   describe a problem that needs attention.

### After any change to the website, test it end to end
1. Create an account with an address you control and confirm it
2. On **Pay your dues**, attach any image and submit
3. The Treasurer gets an email and finds it on the Board page under **To verify**
4. The Treasurer asks for a new screenshot, and you get the email with the reason

If the form errors: press F12, open the **Console** tab, screenshot the red text,
send it to Claude. That message says exactly what broke.

### Watch the free-tier limits
**Project Settings, Usage.** Free tier gives 500MB database and 1GB file storage.
Payment screenshots are what fill it up. A few thousand registrations is fine.
If storage climbs past ~800MB, download old screenshots to Drive and delete them
from the bucket.

**Important:** Supabase pauses free projects after 7 days with zero activity.
The pause is reversible, one click to restore, but the form stops accepting
submissions while paused. Opening the dashboard counts as activity, so the monthly
check also prevents this.

### Security, do not undo these
- Every table has Row Level Security on. Members can only read their
  own rows, and the Board page uses functions that check a person's position. If
  you ever see "Unrestricted" next to a table or view in the dashboard, that data
  is publicly readable. Fix it before continuing.
- Never run an old file from `db/` again. It would restore older rules.
- Never create database **views** on member data. Views bypass Row Level Security
  by default. This exact mistake exposed our data once and was caught before launch.
- The key in the website code is the **publishable** key. That one is safe in public.
  The **secret** key must never appear on the website or in any shared file.

### Adding the Treasurer or another board member
On the Board page, open **Positions**, choose the position and press **Assign**.
Their access starts and ends automatically with the term.

**Do not invite them to Supabase.** Anyone in the project's team there can read
and change every member's record, whatever position they hold. Only two people need
that access: the General Secretary and one other person.

### Exporting the member list
On the Board page, open **Members** and press **Download list**. The log records who
downloaded it and when.

---

## 5. Google Workspace

- Admin console: admin.google.com, signed in as vicepresident@ladslb.org
- Nonprofit status must be re-verified yearly. Google emails a reminder. Ignoring
  it means the account reverts to paid.
- **The account has recovery phone and recovery email set. Keep them current.**
  It was locked out for days once because neither was configured. Do not remove them.
- Creating an address for a board member: Directory, Users, Add new user.

---

## 6. If something breaks

| Symptom | Likely cause | Fix |
|---|---|---|
| Site shows "Not Found" | The last change broke it | GitHub, open that pull request, **Revert**, merge |
| Whole site is down | Domain expired | Namecheap, renew immediately |
| Signing in or paying gives an error | Supabase paused | Open the Supabase dashboard, check the project is active |
| A board member sees "Board members only" | They have no position, or it has ended | `docs/BOARD_SETUP.md`, last table |
| Email stops arriving | MX records changed | Namecheap, Advanced DNS, MX must be smtp.google.com priority 1 |
| Site loads unstyled | The last change broke it | GitHub, open that pull request, **Revert**, merge |

---

## 7. Still outstanding

- Real photos. Homepage uses six grey placeholders at `assets/photo1.jpg` to `photo6.jpg`.
  Replace with real files of the same names, no code change needed.
- Whish number, goes into join.html when the account is ready.
- Whish Pay merchant account, Treasurer's task. Once approved, the manual
  screenshot step can be replaced with a real payment button.
- Registration opens September. The join page says so; update that notice when it does.
