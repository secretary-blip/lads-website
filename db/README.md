# Migrations

Run by hand in the Supabase SQL Editor, in numbered order, each one once.

## On the live database

- [x] `36_browser_rules.sql`, run on 27 December 2026
- [ ] `37_board_positions.sql`, just before the Board page is merged
- [ ] `38_idrp.sql`, directly after 37

All the steps are in `docs/BOARD_SETUP.md`. The Instagram files, 34 and 35, can be
run before or after these three.

**After file 37 has been run, do not run a file with a lower number again.** The
older files contain older rules. If this happens, run 36, 37 and 38 again, in that
order. These three are safe to repeat and they restore the current rules. If the
file was 12, run 24 first. If it was 20, run 28 first.

This does not repair two of the files, so please never run them on the live
database. After `01_schema.sql`, which restores the original rules, file 37 no
longer runs. `15_email_hooks.sql` contains a placeholder where the live database
has the webhook secret, so running it stops all emails.

The database can also check its own settings:

```sql
select * from public.verify_architecture();
```

## On a brand new project

`01` through `05`, then `07`, then `09`, then `11` onwards. Files 01 to 09 build
the original schema; 11 onwards migrate it to the current architecture. It is a
longer path than a fresh install needs, but it is the path that has actually been
tested, which counts for more.

`11_new_enum_values.sql` needs its own snippet. PostgreSQL does not allow a new
enum value to be *used* in the transaction that *added* it, and the SQL Editor
runs each snippet as one transaction.

## Gaps in the numbering

`06` and `08` were removed rather than renumbered, because renumbering files
somebody has already run is how you end up running one twice.

| Gone | Replaced by | Why |
|---|---|---|
| `06_email_hooks.sql` | `15_email_hooks.sql` | Fired on `registrations`, which no longer exists |
| `08_healthcheck.sql` | `14_verify.sql` | Checked functions that 12 drops |

## What each file does

| File | Purpose |
|---|---|
| `01_schema.sql` | Original tables, roles, RLS |
| `02_dues_bridge.sql` | Connected the old public form to member accounts |
| `03_auth_update.sql` | Password accounts |
| `04_security.sql` | Closed privilege gaps found in the pre-launch audit |
| `05_join_survey.sql` | The interests survey |
| `07_policy_rebuild.sql` | First full policy rebuild |
| `09_membership_lifecycle.sql` | Membership rows created before confirmation |
| `11_new_enum_values.sql` | `admin`, `super_admin`, `pending`, `rejected`, `committee`, `workforce` |
| `12_architecture.sql` | Account / membership / committee split. Archives `registrations` |
| `13_policies.sql` | Every policy for the new roles |
| `14_verify.sql` | `verify_architecture()` |
| `15_email_hooks.sql` | Emails driven by membership status |

## Permissions, from file 36 on

| File | Purpose |
|---|---|
| `36_browser_rules.sql` | What members and visitors can change in each table. Officers cannot decide on their own payments or applications |
| `37_board_positions.sql` | Board positions with an end date, the access of each position, two-step sign-in and the board's log |
| `38_idrp.sql` | The International Dental Research Program: editions, teams, participants, fees and sessions |

Every rule uses one of two functions. `has_power('money')` checks access to one part
of the board's work. The list at the top of 37 says which position has access to
which part. `leads('voluntary')` checks whether someone runs a committee. Each
screen of the Board page is one function with a name that starts with `desk_`, and
each of them checks the person's access before it returns any data.

## Two things that are deliberate

**Nothing is dropped.** `12` renames `registrations` to `registrations_archive`.
Drop it yourself once you have checked the migration, not before.

**Old enum values stay defined.** `treasurer`, `executive`, `pending_verification`
and `waived` still exist and are simply never written. Removing an enum value
means rebuilding the type and every column using it.
