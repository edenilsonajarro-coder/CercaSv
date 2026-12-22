-- CercaSV Rider · Work sessions and reasoned state transitions
create table if not exists public.courier_work_sessions (
 id uuid primary key default gen_random_uuid(),
 courier_id uuid not null references auth.users(id) on delete cascade,
 started_at timestamptz not null default now(),
 ended_at timestamptz,
 status text not null default 'active' check (status in ('active','paused','ended')),
 state_changed_at timestamptz not null default now(),
 total_active_seconds bigint not null default 0 check (total_active_seconds >= 0),
 total_pause_seconds bigint not null default 0 check (total_pause_seconds >= 0),
 last_reason text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint courier_work_sessions_end_state check ((status = 'ended' and ended_at is not null) or (status <> 'ended' and ended_at is null))
);
create unique index if not exists courier_work_sessions_one_open_per_rider
 on public.courier_work_sessions(courier_id) where ended_at is null;
create index if not exists courier_work_sessions_rider_started_idx
 on public.courier_work_sessions(courier_id, started_at desc);
create table if not exists public.courier_work_events (
 id uuid primary key default gen_random_uuid(),
 session_id uuid not null references public.courier_work_sessions(id) on delete cascade,
 courier_id uuid not null references auth.users(id) on delete cascade,
 event_type text not null check (event_type in ('started','paused','resumed','ended','auto_paused')),
 reason text,
 created_at timestamptz not null default now()
);
create index if not exists courier_work_events_session_created_idx
 on public.courier_work_events(session_id, created_at);
alter table public.courier_work_sessions enable row level security;
alter table public.courier_work_events enable row level security;
drop policy if exists courier_work_sessions_read_own on public.courier_work_sessions;
create policy courier_work_sessions_read_own on public.courier_work_sessions for select to authenticated using (courier_id = auth.uid());
drop policy if exists courier_work_events_read_own on public.courier_work_events;
create policy courier_work_events_read_own on public.courier_work_events for select to authenticated using (courier_id = auth.uid());

create or replace function public.cercasv_start_courier_work_session()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_session public.courier_work_sessions%rowtype;
begin
 if v_uid is null then raise exception 'Debes iniciar sesión.'; end if;
 if not exists(select 1 from public.perfiles p where p.id=v_uid and 'repartidor'=any(coalesce(p.roles,array[]::text[]))) then raise exception 'Esta función solo está disponible para repartidores.'; end if;
 select * into v_session from public.courier_work_sessions where courier_id=v_uid and ended_at is null for update;
 if not found then
  insert into public.courier_work_sessions(courier_id) values(v_uid) returning * into v_session;
  insert into public.courier_work_events(session_id,courier_id,event_type) values(v_session.id,v_uid,'started');
 end if;
 update public.courier_presence set is_online=true,is_available=(v_session.status='active'),updated_at=now(),last_seen=now() where user_id=v_uid;
 return jsonb_build_object('session_id',v_session.id,'status',v_session.status,'started_at',v_session.started_at,'state_changed_at',v_session.state_changed_at,'total_active_seconds',v_session.total_active_seconds,'total_pause_seconds',v_session.total_pause_seconds,'last_reason',v_session.last_reason);
end $$;

create or replace function public.cercasv_get_courier_work_session()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_session public.courier_work_sessions%rowtype;
begin
 if v_uid is null then raise exception 'Debes iniciar sesión.'; end if;
 if not exists(select 1 from public.perfiles p where p.id=v_uid and 'repartidor'=any(coalesce(p.roles,array[]::text[]))) then raise exception 'Esta función solo está disponible para repartidores.'; end if;
 select * into v_session from public.courier_work_sessions where courier_id=v_uid order by started_at desc limit 1;
 if not found then return jsonb_build_object('status','none','total_active_seconds',0,'total_pause_seconds',0); end if;
 return jsonb_build_object('session_id',v_session.id,'status',v_session.status,'started_at',v_session.started_at,'ended_at',v_session.ended_at,'state_changed_at',v_session.state_changed_at,'total_active_seconds',v_session.total_active_seconds,'total_pause_seconds',v_session.total_pause_seconds,'last_reason',v_session.last_reason);
end $$;

create or replace function public.cercasv_transition_courier_work_session(p_action text,p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
 v_uid uuid := auth.uid(); v_session public.courier_work_sessions%rowtype; v_now timestamptz := now();
 v_reason text := nullif(trim(coalesce(p_reason,'')),''); v_active_assignments integer := 0;
begin
 if v_uid is null then raise exception 'Debes iniciar sesión.'; end if;
 if not exists(select 1 from public.perfiles p where p.id=v_uid and 'repartidor'=any(coalesce(p.roles,array[]::text[]))) then raise exception 'Esta función solo está disponible para repartidores.'; end if;
 if p_action not in ('pause','resume','end') then raise exception 'Acción no válida.'; end if;
 if p_action in ('pause','end') and v_reason is null then raise exception 'Debes indicar un motivo.'; end if;
 select * into v_session from public.courier_work_sessions where courier_id=v_uid and ended_at is null for update;
 if not found then raise exception 'No hay una jornada abierta.'; end if;
 if p_action='pause' then
  if v_session.status<>'active' then raise exception 'La jornada no está activa.'; end if;
  update public.courier_work_sessions set status='paused',total_active_seconds=total_active_seconds+greatest(0,extract(epoch from (v_now-state_changed_at))::bigint),state_changed_at=v_now,last_reason=v_reason,updated_at=v_now where id=v_session.id returning * into v_session;
  insert into public.courier_work_events(session_id,courier_id,event_type,reason) values(v_session.id,v_uid,'paused',v_reason);
  update public.courier_presence set is_online=true,is_available=false,updated_at=v_now,last_seen=v_now where user_id=v_uid;
 elsif p_action='resume' then
  if v_session.status<>'paused' then raise exception 'La jornada no está en pausa.'; end if;
  update public.courier_work_sessions set status='active',total_pause_seconds=total_pause_seconds+greatest(0,extract(epoch from (v_now-state_changed_at))::bigint),state_changed_at=v_now,last_reason=null,updated_at=v_now where id=v_session.id returning * into v_session;
  insert into public.courier_work_events(session_id,courier_id,event_type) values(v_session.id,v_uid,'resumed');
  update public.courier_presence set is_online=true,is_available=true,updated_at=v_now,last_seen=v_now where user_id=v_uid;
 else
  select count(*) into v_active_assignments from public.delivery_assignments where courier_id=v_uid and status in ('assigned','accepted','picked_up');
  if v_active_assignments>0 then raise exception 'No puedes finalizar la jornada mientras tengas entregas pendientes. Resuelve o transfiere tus asignaciones primero.'; end if;
  if v_session.status='active' then
   update public.courier_work_sessions set total_active_seconds=total_active_seconds+greatest(0,extract(epoch from (v_now-state_changed_at))::bigint) where id=v_session.id;
  elsif v_session.status='paused' then
   update public.courier_work_sessions set total_pause_seconds=total_pause_seconds+greatest(0,extract(epoch from (v_now-state_changed_at))::bigint) where id=v_session.id;
  end if;
  update public.courier_work_sessions set status='ended',ended_at=v_now,state_changed_at=v_now,last_reason=v_reason,updated_at=v_now where id=v_session.id returning * into v_session;
  insert into public.courier_work_events(session_id,courier_id,event_type,reason) values(v_session.id,v_uid,'ended',v_reason);
  update public.courier_presence set is_online=false,is_available=false,updated_at=v_now,last_seen=v_now where user_id=v_uid;
 end if;
 return jsonb_build_object('session_id',v_session.id,'status',v_session.status,'started_at',v_session.started_at,'ended_at',v_session.ended_at,'state_changed_at',v_session.state_changed_at,'total_active_seconds',v_session.total_active_seconds,'total_pause_seconds',v_session.total_pause_seconds,'last_reason',v_session.last_reason);
end $$;

revoke all on function public.cercasv_start_courier_work_session() from public;
grant execute on function public.cercasv_start_courier_work_session() to authenticated;
revoke all on function public.cercasv_get_courier_work_session() from public;
grant execute on function public.cercasv_get_courier_work_session() to authenticated;
revoke all on function public.cercasv_transition_courier_work_session(text,text) from public;
grant execute on function public.cercasv_transition_courier_work_session(text,text) to authenticated;
