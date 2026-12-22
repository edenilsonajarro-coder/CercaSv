-- CercaSV Rider · grant read access for RLS-protected work history
-- SELECT is limited to each authenticated rider by the existing own-row RLS policies.
grant select on table public.courier_work_sessions to authenticated;
grant select on table public.courier_work_events to authenticated;
