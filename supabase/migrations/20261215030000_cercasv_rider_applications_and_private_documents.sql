-- Rider applications and private identity/vehicle documents.
create table if not exists public.rider_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) between 5 and 120),
  dui text not null check (dui ~ '^[0-9]{8}-[0-9]$'),
  phone text not null check (char_length(trim(phone)) between 8 and 25),
  residence_zone text not null check (char_length(trim(residence_zone)) between 2 and 160),
  vehicle_type text not null default 'motocicleta' check (vehicle_type in ('motocicleta','automovil','bicicleta')),
  vehicle_brand text not null, vehicle_model text not null, vehicle_year integer,
  vehicle_plate text not null, vehicle_color text not null, license_number text not null,
  emergency_name text not null, emergency_phone text not null,
  availability text not null check (availability in ('flexible','morning','afternoon','weekends')),
  document_paths jsonb not null default '{}'::jsonb check (jsonb_typeof(document_paths) = 'object'),
  status text not null default 'pending' check (status in ('pending','in_review','approved','rejected','suspended')),
  admin_notes text, reviewed_by uuid references auth.users(id), reviewed_at timestamptz,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  constraint rider_applications_one_active_per_user unique (user_id,status)
);
create unique index if not exists rider_applications_one_open_per_user
on public.rider_applications(user_id) where status in ('pending','in_review');
alter table public.rider_applications enable row level security;
grant select, insert, update on public.rider_applications to authenticated;
create policy "Users read own rider applications" on public.rider_applications for select to authenticated
using (user_id = (select auth.uid()) or (select public.cercasv_is_admin()));
create policy "Users create own rider applications" on public.rider_applications for insert to authenticated
with check (user_id = (select auth.uid()) and status = 'pending' and reviewed_by is null and reviewed_at is null);
create policy "Users update own pending rider applications" on public.rider_applications for update to authenticated
using (user_id = (select auth.uid()) and status in ('pending','rejected'))
with check (user_id = (select auth.uid()) and status = 'pending' and reviewed_by is null and reviewed_at is null);
create policy "Platform admins manage rider applications" on public.rider_applications for all to authenticated
using ((select public.cercasv_is_admin())) with check ((select public.cercasv_is_admin()));
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('rider-documents','rider-documents',false,10485760,array['image/jpeg','image/png','application/pdf'])
on conflict (id) do update set public=false,file_size_limit=10485760,allowed_mime_types=array['image/jpeg','image/png','application/pdf'];
create policy "Rider applicants upload own documents" on storage.objects for insert to authenticated
with check (bucket_id='rider-documents' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy "Rider applicants read own documents" on storage.objects for select to authenticated
using (bucket_id='rider-documents' and ((storage.foldername(name))[1]=(select auth.uid())::text or (select public.cercasv_is_admin())));
create or replace function public.cercasv_review_rider_application(p_application_id uuid,p_decision text,p_admin_notes text default null)
returns void language plpgsql security definer set search_path=public as $function$
declare v_application public.rider_applications%rowtype; v_roles text[];
begin
 if auth.uid() is null or not public.cercasv_is_admin() then raise exception 'Acceso exclusivo de administración'; end if;
 if p_decision not in ('in_review','approved','rejected','suspended') then raise exception 'Decisión no válida'; end if;
 if p_admin_notes is not null and char_length(p_admin_notes)>1000 then raise exception 'La nota supera el máximo permitido'; end if;
 select * into v_application from public.rider_applications where id=p_application_id for update;
 if not found then raise exception 'Solicitud no encontrada'; end if;
 if v_application.status in ('approved','suspended') and p_decision<>'suspended' then raise exception 'La solicitud ya fue aprobada o suspendida'; end if;
 update public.rider_applications set status=p_decision,admin_notes=nullif(trim(p_admin_notes),''),reviewed_by=auth.uid(),reviewed_at=now(),updated_at=now() where id=p_application_id;
 if p_decision='approved' then
  select roles into v_roles from public.perfiles where id=v_application.user_id for update;
  if not found then raise exception 'No existe el perfil del solicitante'; end if;
  if not ('repartidor'=any(coalesce(v_roles,array[]::text[]))) then update public.perfiles set roles=array_append(coalesce(roles,array[]::text[]),'repartidor') where id=v_application.user_id; end if;
 elsif p_decision='suspended' then
  update public.perfiles set roles=array_remove(coalesce(roles,array[]::text[]),'repartidor') where id=v_application.user_id;
 end if;
end;$function$;
revoke all on function public.cercasv_review_rider_application(uuid,text,text) from public,anon;
grant execute on function public.cercasv_review_rider_application(uuid,text,text) to authenticated;
