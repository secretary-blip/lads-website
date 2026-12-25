-- =============================================================================
-- LADS PORTAL, STAGE 35: TURN THE INSTAGRAM SYNC ON
--
-- This is the switch. Run it last, after the function is deployed and the trial
-- run in docs/INSTAGRAM_SETUP.md looks right. From then on clear posts publish
-- themselves.
--
-- BEFORE RUNNING: replace WEBHOOK_SECRET_HERE with the same secret the function
-- uses. Do not commit your filled-in copy.
--
-- Safe to run again; the schedule is replaced, not duplicated.
--
-- To turn it off:   select cron.unschedule('instagram-sync');
-- =============================================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- 17:00 UTC is early evening in Beirut all year round.
select cron.schedule('instagram-sync', '0 17 * * *', $$
  select net.http_post(
    url     := 'https://fazswkdinsbqymgwlebr.supabase.co/functions/v1/instagram-sync',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-webhook-secret', 'WEBHOOK_SECRET_HERE'),
    body    := '{}'::jsonb,
    timeout_milliseconds := 150000
  );
$$);
