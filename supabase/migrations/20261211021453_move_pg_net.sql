-- pg_net cannot be relocated in place, so it is recreated in the extensions schema.
-- Its functions stay in the net schema, so scheduled jobs calling net.http_post are unaffected.
-- Only the queue of in flight web requests is cleared.
drop extension if exists pg_net;
create extension pg_net with schema extensions;
