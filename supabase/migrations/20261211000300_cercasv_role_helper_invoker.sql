-- The role helper only reads the caller's own RLS-protected memberships.
-- It does not need SECURITY DEFINER privileges.
create or replace function public.cercasv_has_business_role(p_business_id uuid, p_roles text[])
returns boolean
language sql
stable
security invoker
set search_path = public
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.business_memberships bm
    where bm.business_id = p_business_id
      and bm.user_id = auth.uid()
      and bm.active = true
      and bm.role = any(p_roles)
  );
$$;
revoke all on function public.cercasv_has_business_role(uuid,text[]) from public, anon;
grant execute on function public.cercasv_has_business_role(uuid,text[]) to authenticated;
