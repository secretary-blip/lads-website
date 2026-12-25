# The website updates itself from Instagram

About 45 minutes, all in the browser. No terminal.

Once this is done, the website reads @lads.ngo every evening and sorts each new
post:

| The post is | What the website does |
|---|---|
| An activity that took place | Adds it to the archive under its committee, with the photographs |
| An announcement | Adds it to the News page |
| A greeting, a reminder, a quiz | Shows it on the Instagram wall only |
| Unclear in any way | Holds it, and emails info@ladslb.org |

The newest posts of every kind also show on the Instagram wall, on the homepage and
the News page.

Held posts wait under **Portal → Instagram posts**. The same page corrects, moves
or takes down anything the website published by itself.

If a post is about something already in the archive, only its photographs are added.
What the board wrote there stays as it is. And the website never fills in an
activity's impact figure, because that belongs to a person who has the record.

---

## Before you start

**@lads.ngo must be a professional account.** Instagram app → Settings → Account
type and tools. If it offers "Switch to professional account", switch. It is free,
and Business and Creator both work.

**It must also sit in a Meta business portfolio**, which is free too. Go to
business.facebook.com → Settings → Business settings → Accounts → Instagram
accounts. If @lads.ngo is not listed, choose Add. An account can be in one
portfolio only, so if Meta says it is already taken, find that one first.

Give two board members full control of the portfolio.

---

## 1. Add the tables

Supabase → **SQL Editor** → paste all of `db/34_instagram_sync.sql` → **Run**.

This turns nothing on.

---

## 2. Make the Meta app and its token

1. developers.facebook.com/apps → **Create app**. Call it `LADS website`.
2. Use case: **Manage messaging & content on Instagram**.
3. Business: choose the LADS portfolio.
4. In the finished app: **Use cases** → **Customize** → **API setup with Unified
   login**. If that tab is missing, the app is not connected to the portfolio.
5. Under **Configure your app** → **Create new configuration**. Open its preview:
   - **Edit permissions**, and take away everything it lets you except
     `instagram_basic`. The website only reads our posts.
   - Check that it says the token never expires.
   - **Use this configuration**. If it wants a redirect URL, give it
     `https://ladslb.org/`.
6. Under **Generate access tokens** → **Add account**, and invite `lads.ngo` as an
   **Instagram Tester**.
7. Accept the invitation on instagram.com, signed in as @lads.ngo: Settings →
   Website permissions → Apps and websites → **Tester invites**.
8. Back in the app, **Generate token** next to the account. When it asks what to
   share, choose @lads.ngo and nothing else. Copy the token. Meta shows it once.

Leave the app in development mode. That is enough for our own account, and it
means Meta has nothing to review.

---

## 3. Get a Claude key

Claude reads each new post and decides what it is, for about three cents a post.

1. Sign in at platform.claude.com with an address the board keeps, not a personal
   one.
2. Add credit under **Billing**. The smallest amount, 5 USD, lasts well over a
   hundred posts, and credit expires after a year. If LADS already pays for a
   Claude Team plan, or yours is Max, the plan includes monthly API credits: link
   them from your Claude billing settings and there is nothing to buy.
3. **API keys** → **Create key**. If it offers a service account, choose that, so
   the key does not stop when one person leaves. Pick the longest expiry and write
   the date in the handover notes.

---

## 4. Add the secrets

Supabase → Edge Functions → **Secrets**:

| Name | Value |
|---|---|
| `INSTAGRAM_TOKEN` | the token from step 2 |
| `ANTHROPIC_API_KEY` | the key from step 3 |
| `INSTAGRAM_ALERTS` | optional. Who gets the emails. info@ladslb.org if left out |

`WEBHOOK_SECRET` and `RESEND_API_KEY` are there already, from
`docs/EMAIL_SETUP.md`. You need the value of `WEBHOOK_SECRET` again in steps 6 and
7. If nobody kept it, it is inside the function `notify_membership_change` under
Supabase → Database → Functions.

None of these go in the repository, which is public.

---

## 5. Create the function

Supabase → **Edge Functions** → **Deploy a new function** → **Via Editor**

- Name it exactly `instagram-sync`
- Delete the sample code
- Paste all of `supabase/functions/instagram-sync/index.ts` from the repository
- **Deploy**
- Open the function's **Details** and turn **Verify JWT** off. The function checks
  the webhook secret itself, and the evening call is refused if this stays on.

---

## 6. Try it without publishing anything

On the function's page → **Test**:

- Method `POST`
- Header `x-webhook-secret`, with your secret as its value
- Body `{"trial": true}`

It should answer with `"account": "lads.ngo"` and the last eight posts. Next to
each one is what it `would` do: publish, wall only, or hold and why. Nothing is
saved, published or emailed.

Read the eight against Instagram. Holding a post it could have published is fine.
Publishing something wrong is not, so if you see that, stop here and have the
instructions in `index.ts` corrected first.

---

## 7. Turn it on

Open `db/35_instagram_schedule.sql`, replace `WEBHOOK_SECRET_HERE`, paste it into
the SQL Editor and run it. Do not save the filled-in copy in the repository.

To see it work without waiting for the evening, run this too:

```sql
do $$ begin
  execute (select command from cron.job where jobname = 'instagram-sync');
end $$;
```

A minute later, **Portal → Instagram posts** should say when it last checked, and
the homepage should show the wall. The first check copies twelve posts and the next
evening's takes the rest.

Posts from before this moment go on the wall only, because the activities in them
were entered by hand already. To file one of them anyway, find it under
**Everything else**.

---

## Turning it off

```sql
select cron.unschedule('instagram-sync');
```

The website keeps everything it has. To turn it on again, repeat step 7.

---

## When it stops working

The reason is at the top of **Portal → Instagram posts**, and in an email to
info@ladslb.org.

| What it says | What to do |
|---|---|
| Instagram said, and something about the access token | The token has stopped. This happens if the app is removed from the portfolio, or @lads.ngo moves to another one or goes back to a personal account. Generate a new token, step 2, and replace `INSTAGRAM_TOKEN` |
| The token covers 0 accounts, or 2 | Generate it again and share @lads.ngo alone |
| Claude said, and something about credit | Add credit, step 3 |
| Claude said, and something about the key | It has expired or been deleted. Make a new one, step 3, and replace `ANTHROPIC_API_KEY` |
| No check has run | Run step 7 again. If that changes nothing, look at Edge Functions → `instagram-sync` → **Logs**. `401` means the secret in step 7 does not match, or Verify JWT is on |

A short break loses nothing. Each check looks at the last 25 posts, so it catches up
by itself.

---

## What is deliberately not here

**No video files.** A video keeps one still picture and links to Instagram, so the
free storage lasts.

**No member data.** What goes to Claude is the caption and first picture of a post
that is already public, and the titles and dates of recent activities. Anthropic
deletes them within 30 days. Nothing about members leaves the database.

**No instant updates.** Once an evening leaves time to fix a typo on Instagram
before the website copies it.
