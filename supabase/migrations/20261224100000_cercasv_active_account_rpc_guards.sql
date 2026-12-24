create or replace function public.cercasv_require_active_account()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  if not public.cercasv_account_is_active() then
    raise exception 'La cuenta está suspendida o pendiente de revisión.';
  end if;
end;
$function$;

revoke all on function public.cercasv_require_active_account() from public;
grant execute on function public.cercasv_require_active_account() to authenticated;

create or replace function public.cercasv_has_business_role(
  p_business_id uuid,
  p_roles text[]
)
returns boolean
language sql
stable
set search_path = 'public'
as $function$
  select auth.uid() is not null
    and public.cercasv_account_is_active()
    and exists (
      select 1
      from public.business_memberships bm
      where bm.business_id = p_business_id
        and bm.user_id = auth.uid()
        and bm.active = true
        and bm.role = any(p_roles)
    );
$function$;

create or replace function public.cercasv_can_manage_business_memberships(
  p_business_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select public.cercasv_is_admin()
    or (
      public.cercasv_account_is_active()
      and exists (
        select 1
        from public.business_memberships bm
        where bm.business_id = p_business_id
          and bm.user_id = auth.uid()
          and bm.active = true
          and bm.role in ('owner','admin')
      )
    );
$function$;

create or replace function private.cercasv_is_assigned_courier(p_order_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select auth.uid() is not null
    and public.cercasv_account_is_active()
    and exists (
      select 1
      from public.delivery_assignments da
      where da.order_id = p_order_id
        and da.courier_id = auth.uid()
    );
$function$;
