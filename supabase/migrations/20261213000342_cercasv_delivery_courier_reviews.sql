-- CercaSV: verified customer ratings for completed courier deliveries.
create table if not exists public.delivery_reviews (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.delivery_assignments(id) on delete cascade,
  order_id uuid not null references public.pedidos(id) on delete cascade,
  business_id uuid not null references public.negocios(id) on delete cascade,
  reviewer_id uuid not null references auth.users(id) on delete cascade,
  courier_id uuid not null references auth.users(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text check (comment is null or length(comment) <= 600),
  created_at timestamptz not null default now(),
  constraint delivery_reviews_one_per_assignment unique (assignment_id)
);

alter table public.delivery_reviews enable row level security;
revoke all on table public.delivery_reviews from anon, authenticated;
grant select on table public.delivery_reviews to authenticated;

drop policy if exists delivery_reviews_read_participants on public.delivery_reviews;
create policy delivery_reviews_read_participants
  on public.delivery_reviews for select to authenticated
  using (
    reviewer_id = (select auth.uid())
    or courier_id = (select auth.uid())
    or public.cercasv_is_admin()
    or public.cercasv_has_business_role(
      business_id, array['owner','admin','operator','orders']::text[]
    )
  );

drop policy if exists delivery_assignments_read_buyer_own_completed
  on public.delivery_assignments;
create policy delivery_assignments_read_buyer_own_completed
  on public.delivery_assignments for select to authenticated
  using (
    exists (
      select 1 from public.pedidos p
      where p.id = delivery_assignments.order_id
        and p.comprador_id = (select auth.uid())
        and p.metodo_entrega = 'delivery'
        and p.estado = 'entregado'
        and delivery_assignments.status = 'delivered'
    )
  );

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
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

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

revoke all on function private.cercasv_rate_delivery_courier(uuid, smallint, text) from public, anon;
grant execute on function private.cercasv_rate_delivery_courier(uuid, smallint, text) to authenticated;

create or replace function public.cercasv_rate_delivery_courier(
  p_assignment_id uuid,
  p_rating smallint,
  p_comment text default null
)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.cercasv_rate_delivery_courier(p_assignment_id, p_rating, p_comment);
$function$;

revoke all on function public.cercasv_rate_delivery_courier(uuid, smallint, text) from public, anon;
grant execute on function public.cercasv_rate_delivery_courier(uuid, smallint, text) to authenticated;
