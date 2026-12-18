-- The owner's kashrut queue is filled after each nightly price load
-- (kashrut_queue_fill, called through the API as service_role). The API stops
-- any statement after 8 seconds; with ~124k products and ~334k prices the
-- fill takes longer while the load is still busy, and it was cut off
-- ("canceling statement due to statement timeout") on 2026-12-07 and every
-- night since 2026-12-14: new products stopped joining the queue.
-- This function alone may run for up to a minute (PostgREST applies a
-- function's own statement_timeout).
alter function public.kashrut_queue_fill() set statement_timeout = '60s';
