# The Board page

The Board page, https://ladslb.org/board.html, is for everyone who holds a
position on the LADS board. Each position has its own menu, and access ends
automatically after the term.

| Position | What the menu includes |
|---|---|
| President | Approvals, all nine committees, dues, positions, members, statistics, the log and IDRP |
| Vice-President, General Secretary | The same menu. They can see every payment, but they cannot confirm one |
| Treasurer | Payments to verify, unpaid dues, the monthly report, IDRP fees and members |
| Head, deputy head | Applications, ideas, activities, team members and volunteers of their own committee |
| Delegate to IADS | Statistics, and the IDRP teams and participants without contact details |
| National Research Officer | IDRP and Journal Club |
| Journal Club organizer | Journal Club |

The Scientific Committee also manages IDRP and Journal Club. The Editorial and
Social Media committees also manage the photographs.

The database checks a person's position each time they open a screen or save a
change, so access does not depend on which buttons the page shows.

---

## 1. Update the security rules

This was done on 27 December 2026. `db/36_browser_rules.sql` was run on the live
database, and each of its seven checks said `PASS`. The website looks and works
the same.

The files in section 2 are run in the same way:

1. Open the file on GitHub and copy all of it.
2. In Supabase, open the **SQL Editor**, create a new snippet, paste the text and
   press **Run**.
3. Check the result. Section 2 says what each file should show.

Supabase may warn that the query is destructive, because the files replace old
rules with new ones. You can continue. If you see a red error, nothing has
changed: each file either runs completely or changes nothing.

---

## 2. Switch on the Board page

This takes about 20 minutes. The four older board pages stop working after the
first step and the new page opens after the third, so please do all the steps in
one evening.

**1. Board positions.** Run `db/37_board_positions.sql` as described above. The result
is a list of the board members and their positions. Please find your own line.

If it says General Secretary, continue with step 2. If it says Executive
Committee, or if you are not in the list, the database could not recognize your
position from your email address. Put the address you use to sign in into this text
and run it:

```sql
do $$
declare me uuid := (select id from public.profiles where lower(email) = lower('YOUR ADDRESS HERE'));
begin
  if me is null then
    raise exception 'There is no account with this address';
  end if;
  update public.board_positions set ended_at = now()
   where profile_id = me and ended_at is null;
  insert into public.board_positions (profile_id, office_id, starts_on, ends_on)
  values (me, 'general_secretary', public.beirut_today(), public.term_end(public.beirut_today()));
end $$;
```

**2. IDRP.** Run `db/38_idrp.sql`. The result should say `IDRP is ready`.

**3. The website.** Merge the pull request on GitHub and wait about two minutes.
Then open https://ladslb.org/board.html. Ask a member who is not on the board to
open the same address. They should see "Board members only".

**4. The rest of the board.** Open **Positions** and check the list. Assign the
vacant positions and end the ones that are over. You cannot assign a position to
yourself or end your own position, so please ask the President to do this for you.

**5. Emails.** In Supabase, open **Edge Functions**, then `notify`, then its code.
Delete all of it, paste all of `supabase/functions/notify/index.ts` and press
**Deploy updates**. Payment emails are then sent to the people who can confirm
payments, and the function no longer needs a key that Supabase is retiring.

**6. Access to Supabase.** In Supabase, open your organization, then **Team**.
Anyone in this list can read and change every member's data, whatever position
they hold on the website. Please keep the list to two people.

---

## 3. Require two-step sign-in

With two-step sign-in, board members enter a code from their phone after their
password. This protects members' details if someone learns a password. Please give
the board one week to set it up before you make it required.

1. On the Board page, open **Two-step sign-in**. Scan the code with an
   authenticator app, for example Google Authenticator or the Passwords app on an
   iPhone, and enter the 6-digit code it shows.
2. Ask the board to do the same. You can send this message:

   > Please set up two-step sign-in for the LADS Board page this week. Open
   > https://ladslb.org/board.html, choose Two-step sign-in and follow the steps.
   > You need an authenticator app, and it takes about two minutes. It will be
   > required from next week.

3. Open **Positions**, press **Make it required** and choose the date.

You can only make it required after you have set it up for yourself. It applies to
board members only.

---

## 4. Create an IDRP edition

1. In **Positions**, open National Research Officer and press **Assign**.
2. The research officer opens **IDRP** and enters the name, dates, seats and fees
   of the edition.
3. They add the **Teams** first. Then they open **Participants** and press
   **Import list** to add the participants from a CSV file, which any registration
   form can export.

The Treasurer confirms the fees. A team is marked in red when its fieldwork starts
in less than two weeks and its ethics approval has not been recorded.

After the papers are published, open **Edition** and press **Close edition**. The
names, teams and results are kept. All email addresses and phone numbers are
deleted.

---

## Every September

1. Each new board member creates a LADS account.
2. In **Positions**, open each position and press **Assign to someone else**.

The access of the previous board ends on 30 September. The President, the
Vice-President and the General Secretary keep their access until a successor
starts, so that they can complete the handover.

---

## Common problems

| What you see | What to do |
|---|---|
| "Database update needed" | File 37 or 38 has not been run yet. See section 2 |
| "Board members only" | The account has no position. Anyone who has **Positions** in their menu can assign one |
| No one can open Positions | Run the text in section 2 with your email address |
| A board member has lost their phone | Speak to them first. Then open their position in **Positions** and press **Reset two-step sign-in** |
| An activity is not on the website | It is waiting under **Approvals** for the President, the Vice-President or the General Secretary |

The database can also check its own settings:

```sql
select * from public.verify_architecture();
```

---

## Important rules

**After file 37 has been run, do not run a file with a lower number again.** The
older files contain older rules. If this happens, run 36, 37 and 38 again, in that
order. The only exceptions are 34 and 35, the Instagram files, which can be run
later.

**Do not enter a role in `profiles` by hand.** The database fills in this column
from the board positions and does not use it to decide who has access.

**The access of each position is one line** in the list at the top of
`db/37_board_positions.sql`. If you want to change it, edit the file and run 37 and
38 again, so that the file and the database stay the same.
