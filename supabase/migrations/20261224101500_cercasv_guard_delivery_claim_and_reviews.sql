create or replace function private.cercasv_claim_delivery_offer(p_offer_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_offer public.delivery_offers%rowtype;
  v_order public.pedidos%rowtype;
  v_dispatch_mode text;
  v_is_business_courier boolean;
  v_assignment_id uuid;
begin
  perform public.cercasv_require_active_account();

  if not exists (
    select 1
    from public.perfiles pf
    join public.courier_presence cp on cp.user_id = pf.id
    where pf.id = auth.uid()
      and 'repartidor' = any(coalesce(pf.roles, array[]::text[]))
      and cp.is_available = true
  ) then
    raise exception 'Activa tu disponibilidad y verifica que tu cuenta tenga rol de repartidor';
  end if;

  select * into v_offer
  from public.delivery_offers
  where id = p_offer_id;

  if not found or v_offer.status <> 'open' then
    raise exception 'Esta entrega ya no está disponible';
  end if;

  select * into v_order
  from public.pedidos
  where id = v_offer.order_id
  for update;

  if not found
     or v_order.metodo_entrega <> 'delivery'
     or v_order.estado <> 'preparando' then
    raise exception 'El pedido ya no está disponible para reparto';
  end if;

  select n.delivery_dispatch_mode into v_dispatch_mode
  from public.negocios n
  where n.id = v_offer.business_id;

  select exists (
    select 1
    from public.business_memberships bm
    where bm.business_id = v_offer.business_id
      and bm.user_id = auth.uid()
      and bm.active = true
      and bm.role = 'courier'
  ) into v_is_business_courier;

  if v_dispatch_mode = 'team' and not v_is_business_courier then
    raise exception 'Este negocio solo acepta repartidores de su propio equipo';
  end if;

  if v_dispatch_mode = 'mixed'
     and not v_is_business_courier
     and (v_offer.public_after is null or now() < v_offer.public_after) then
    raise exception 'Primero se dará prioridad al equipo de repartidores del negocio';
  end if;

  update public.delivery_offers
  set status = 'claimed',
      claimed_by = auth.uid(),
      claimed_at = now(),
      updated_at = now()
  where id = p_offer_id
    and status = 'open'
  returning * into v_offer;

  if not found then
    raise exception 'Otro repartidor ya aceptó esta entrega';
  end if;

  insert into public.delivery_assignments (
    business_id, order_id, courier_id, assigned_by, status
  ) values (
    v_offer.business_id, v_offer.order_id, auth.uid(), auth.uid(), 'accepted'
  )
  returning id into v_assignment_id;

  insert into public.audit_logs (
    business_id, actor_id, action, entity_type, entity_id, details
  ) values (
    v_offer.business_id, auth.uid(), 'delivery_claimed',
    'delivery_assignment', v_assignment_id::text,
    jsonb_build_object('order_id', v_offer.order_id, 'offer_id', v_offer.id)
  );

  return v_assignment_id;
end;
$function$;

create or replace function private.cercasv_rate_delivery_courier(
  p_assignment_id uuid,
  p_rating smallint,
  p_comment text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_assignment public.delivery_assignments%rowtype;
  v_review_id uuid;
begin
  perform public.cercasv_require_active_account();

  if p_rating is null or p_rating < 1 or p_rating > 5 then
    raise exception 'La puntuación debe estar entre 1 y 5 estrellas';
  end if;

  if p_comment is not null and length(trim(p_comment)) > 600 then
    raise exception 'El comentario no puede superar 600 caracteres';
  end if;

  select * into v_assignment
  from public.delivery_assignments da
  where da.id = p_assignment_id
    and da.status = 'delivered';

  if not found then
    raise exception 'Solo puedes calificar una entrega completada';
  end if;

  if not exists (
    select 1 from public.pedidos p
    where p.id = v_assignment.order_id
      and p.comprador_id = auth.uid()
      and p.metodo_entrega = 'delivery'
      and p.estado = 'entregado'
  ) then
    raise exception 'No puedes calificar una entrega que no pertenece a tu cuenta';
  end if;

  insert into public.delivery_reviews (
    assignment_id, order_id, business_id, reviewer_id, courier_id, rating, comment
  ) values (
    v_assignment.id, v_assignment.order_id, v_assignment.business_id,
    auth.uid(), v_assignment.courier_id, p_rating, nullif(trim(p_comment), '')
  )
  returning id into v_review_id;

  return v_review_id;
exception
  when unique_violation then
    raise exception 'Ya calificaste esta entrega';
end;
$function$;