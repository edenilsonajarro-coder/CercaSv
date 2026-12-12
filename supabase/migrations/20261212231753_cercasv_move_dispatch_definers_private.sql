-- Keep privileged dispatch implementations outside the exposed Data API schema.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

alter function public.cercasv_publish_delivery_offer(uuid, numeric) set schema private;
alter function public.cercasv_claim_delivery_offer(uuid) set schema private;
alter function public.cercasv_cancel_delivery_offer(uuid) set schema private;

revoke all on function private.cercasv_publish_delivery_offer(uuid, numeric) from public, anon;
revoke all on function private.cercasv_claim_delivery_offer(uuid) from public, anon;
revoke all on function private.cercasv_cancel_delivery_offer(uuid) from public, anon;
grant execute on function private.cercasv_publish_delivery_offer(uuid, numeric) to authenticated;
grant execute on function private.cercasv_claim_delivery_offer(uuid) to authenticated;
grant execute on function private.cercasv_cancel_delivery_offer(uuid) to authenticated;

create or replace function public.cercasv_publish_delivery_offer(
  p_order_id uuid,
  p_estimated_distance_km numeric default null
)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.cercasv_publish_delivery_offer(p_order_id, p_estimated_distance_km);
$function$;

create or replace function public.cercasv_claim_delivery_offer(p_offer_id uuid)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.cercasv_claim_delivery_offer(p_offer_id);
$function$;

create or replace function public.cercasv_cancel_delivery_offer(p_offer_id uuid)
returns void
language sql
security invoker
set search_path = ''
as $function$
  select private.cercasv_cancel_delivery_offer(p_offer_id);
$function$;

revoke all on function public.cercasv_publish_delivery_offer(uuid, numeric) from public, anon;
revoke all on function public.cercasv_claim_delivery_offer(uuid) from public, anon;
revoke all on function public.cercasv_cancel_delivery_offer(uuid) from public, anon;
grant execute on function public.cercasv_publish_delivery_offer(uuid, numeric) to authenticated;
grant execute on function public.cercasv_claim_delivery_offer(uuid) to authenticated;
grant execute on function public.cercasv_cancel_delivery_offer(uuid) to authenticated;
