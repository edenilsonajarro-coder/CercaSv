begin;

-- The recovery Edge Function uses service_role to authorize platform admins,
-- resolve account emails, and write the audit trail.
grant select on table public.platform_admins to service_role;
grant select on table public.perfiles to service_role;
grant insert on table public.audit_logs to service_role;

commit;
