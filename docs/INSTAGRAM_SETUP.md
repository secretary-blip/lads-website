# The website updates itself from Instagram

Every evening the website reads the new posts from @lads.ngo and sorts each one:

| The post is | What the website does |
|---|---|
| An activity that took place | Adds it to the archive under its committee, with the photographs |
| An announcement | Adds it to the News page |
| A greeting, a reminder or a quiz | Shows it on the Instagram wall only |
| Unclear | Keeps it for the Social Media Committee to decide, and sends them an email |

The newest posts of every kind also appear on the Instagram wall, on the homepage and
the News page.

The website understands a post best when the caption gives the date, the place and the
committee. If there is no date, it looks for one in the ten posts before it, for
example in the announcement. If it finds none, the post waits for a decision.

Posts that need a decision are in the portal, under **Instagram posts**. The page is
for the Social Media Committee, and everyone else who manages the archive photographs
can open it too. They can also edit, move or take down anything the website published
by itself.

If the photographs show children, the post waits until somebody confirms that their
parents agreed. Without that, the website leaves those photographs out.

If a post is about an activity that is already in the archive, the website only adds
the photographs and does not change the text. It never fills in the impact of an
activity, because that figure has to come from someone who has the records.

The setup takes about 45 minutes, and everything is done in the browser. Visitors see
no change until the last step.

| Who | What they do |
|---|---|
| Social Media Committee | "Before you start" and step 2, because they have the login to @lads.ngo. They also check the trial in step 6 |
| General Secretary | Steps 3 and 4 |
| The person who looks after the website | Steps 1, 5 and 7 |

---

## Before you start

**@lads.ngo has to be a professional account.** In the Instagram app, open Settings,
then Account type and tools. If you see "Switch to professional account", please
switch. This is free, and both Business and Creator accounts work.

**It also has to be in a Meta business portfolio**, which is free too. Go to
business.facebook.com and open Settings, Business settings, Accounts, Instagram
accounts. If @lads.ngo is not in the list, press **Add**. An account can only be in
one portfolio, so if Meta says that it is already taken, please find that portfolio
first.

Please give two board members full control of the portfolio, so that LADS can still
open it when one of them leaves.

---

## 1. Add the tables

1. Open `db/34_instagram_sync.sql` on GitHub and copy all of it.
2. In Supabase, open the **SQL Editor**, create a new snippet, paste the text and
   press **Run**.

This adds the tables and does not switch anything on. This file and file 35 can be run
at any time, also after files with a higher number.

---

## 2. Create the Meta app and its token

This step needs the login to @lads.ngo and a Facebook account with full control of the
LADS portfolio. Meta shows the token only once. It is easiest to do this step together
with the person who does step 4, so that the token goes straight into Supabase. Please
never send it in a chat or an email.

1. Open developers.facebook.com/apps and press **Create app**. Call it `LADS website`.
2. Choose the use case **Manage messaging & content on Instagram**.
3. Choose the LADS portfolio as the business.
4. In the finished app, open **Use cases**, then **Customize**, then **API setup with
   Unified login**. If you do not see that tab, the app is not connected to the
   portfolio.
5. Under **Configure your app**, press **Create new configuration** and open its
   preview:
   - Press **Edit permissions** and remove everything you can except
     `instagram_basic`. The website only reads our posts.
   - Check that the token never expires.
   - Press **Use this configuration**. If it asks for a redirect URL, enter
     `https://ladslb.org/`.
6. Under **Generate access tokens**, press **Add account** and invite `lads.ngo` as an
   **Instagram Tester**.
7. Sign in to instagram.com as @lads.ngo and accept the invitation. It is under
   Settings, Website permissions, Apps and websites, **Tester invites**.
8. Go back to the app and press **Generate token** next to the account. When Meta asks
   what to share, choose @lads.ngo only. Copy the token now, because Meta shows it
   once.

Please leave the app in development mode. This is enough for our own account, and Meta
does not need to review the app.

---

## 3. Get a Claude key

Claude reads each new post, looks at its photographs and decides what it is. This costs
about eight cents (USD) for each post, and more if it has many photographs.

1. Sign in at platform.claude.com with an address that belongs to the board, so that
   the next board can still use it.
2. Add credit under **Billing**. The smallest amount is 5 USD. It is enough for about
   sixty posts, and it expires after a year. If LADS already pays for a Claude
   Team plan, or if you have a Max plan, the plan includes monthly API credits. You can
   link them in your Claude billing settings and do not need to buy any. Please leave
   auto-reload off, so that the website cannot spend more than the credit.
3. Open the Supabase page for secrets (see step 4 below) in another tab, so that you
   can paste the key as soon as you have it.
4. Open **API keys** (platform.claude.com/keys/api-keys) and press **Create key**. If
   you are first asked how you want to connect, press **Somewhere else**. Then fill in:
   - The name: `lads-website`.
   - **Expires**: **Never**. If you do not see it, choose the latest date you can and
     write it in the handover notes.
   - **Linked account**: your own name. The key stops working when your account is
     removed, so please create a new one before that. If LADS has a service account in
     the list, choose it instead, because it stays when a board member leaves.
   - **Scope**: the **Default** workspace. Please do not choose **Organization**,
     because Claude refuses the website's requests with such a key.
5. Copy the key now, because the page shows it once.

---

## 4. Add the secrets

In Supabase, open **Edge Functions**, then **Secrets**. Put the name in the field
**Key** and the secret in the field **Value**, and press **Save**. Adding them does not
switch anything on.

| Name | Value |
|---|---|
| `INSTAGRAM_TOKEN` | The token from step 2 |
| `ANTHROPIC_API_KEY` | The key from step 3 |
| `INSTAGRAM_ALERTS` | Optional. The addresses that get the emails, with commas between them. If you leave it out, they go to social@ladslb.org and info@ladslb.org |

`WEBHOOK_SECRET` and `RESEND_API_KEY` are already there, from `docs/EMAIL_SETUP.md`.
You need the value of `WEBHOOK_SECRET` again in steps 6 and 7. If nobody has it, you
can find it in Supabase under Database, Functions, in the function
`notify_membership_change`.

Please do not save any of these in the repository, because it is public.

---

## 5. Create the function

1. In Supabase, open **Edge Functions**, then **Deploy a new function**, then **Via
   Editor**.
2. Name it exactly `instagram-sync`.
3. Delete the sample code, paste all of `supabase/functions/instagram-sync/index.ts`
   and press **Deploy**.
4. Open the function's **Details** and switch **Verify JWT** off. The function checks
   the webhook secret itself, and the daily check is refused if this stays on.

---

## 6. Try it without publishing anything

Open the function and press **Test**:

- Method: `POST`
- Header: `x-webhook-secret`, with your secret as its value
- Body: `{"trial": true}`

The answer should start with `"account": "lads.ngo"` and show the last eight posts.
Next to each post, `would` says what the website would do with it. The trial does not
save, publish or email anything.

Please compare the eight posts with Instagram. It is fine if the website holds a post
that it could have published. If it would publish something that is wrong, or if it
missed a photograph that shows children, please stop here and have the instructions in
`index.ts` corrected first.

---

## 7. Switch it on

Open `db/35_instagram_schedule.sql` and copy it to the SQL Editor. Replace
`WEBHOOK_SECRET_HERE` with your secret and press **Run**. Please do not save the copy
with the secret in the repository.

If you do not want to wait until the evening for the first check, run this too:

```sql
do $$ begin
  execute (select command from cron.job where jobname = 'instagram-sync');
end $$;
```

After about two minutes, **Instagram posts** in the portal should say when the last
check was, and the homepage should show the wall. The first check takes the twelve
newest posts.

Posts from before this moment only appear on the wall, because their activities were
already entered by hand. The ones that show children wait for a decision first. If you
want to publish one of the others, you can find it under **Other posts**.

---

## Switch it off

```sql
select cron.unschedule('instagram-sync');
```

Everything that is already on the website stays there. To switch it on again, repeat
step 7.

---

## When it stops working

You can read the reason at the top of **Instagram posts** in the portal, and in an
email to social@ladslb.org and info@ladslb.org.

| What it says | What to do |
|---|---|
| "Instagram said", with something about the access token | The token no longer works. This happens when the app is removed from the portfolio, or when @lads.ngo moves to another portfolio or becomes a personal account again. Create a new token as in step 2 and replace `INSTAGRAM_TOKEN` |
| "The Instagram token covers 0 accounts", or 2 | Create a new token and share @lads.ngo only |
| "Claude said", with something about credit | Add credit as in step 3 |
| "Claude said", with something about the key | The key has expired, was deleted or has the wrong scope. Create a new one as in step 3 and replace `ANTHROPIC_API_KEY` |
| "There has been no check since then" | Repeat step 7. If that does not help, open Edge Functions, `instagram-sync`, **Logs**. `401` means that the secret in step 7 is wrong, or that Verify JWT is switched on |

Nothing is lost if it stops for a few days. Each check reads the last 25 posts, so the
website catches up by itself.

---

## Videos, privacy and timing

**Videos.** The website keeps one picture of a video and links to Instagram, so that
the free storage is enough.

**Privacy.** No information about members is sent to Claude. It receives the caption
and the pictures of a post that is already public, the captions of the ten posts before
it, and the titles, dates and committees of the activities of the last year.
Anthropic deletes them within 30 days.

**Timing.** The website checks Instagram once a day, in the evening. This leaves some
time to correct a mistake on Instagram before the website copies the post.
