-- Central territory catalog and per-business service coverage.
-- Does not alter existing orders, business addresses, or checkout behavior.

create table if not exists public.territorios (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.territorios(id) on delete restrict,
  tipo text not null check (tipo in ('departamento','municipio','zona')),
  nombre text not null check (char_length(btrim(nombre)) between 2 and 100),
  codigo text not null unique check (codigo ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  activo boolean not null default true,
  orden integer not null default 0,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint territorios_parent_by_type check (
    (tipo = 'departamento' and parent_id is null) or
    (tipo in ('municipio','zona') and parent_id is not null)
  ),
  constraint territorios_parent_name_unique unique (parent_id, nombre)
);

create index if not exists territorios_parent_idx on public.territorios(parent_id, orden, nombre);
create index if not exists territorios_type_active_idx on public.territorios(tipo, activo, orden);

create table if not exists public.negocios_cobertura (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  territorio_id uuid not null references public.territorios(id) on delete restrict,
  delivery_habilitado boolean not null default false,
  recogida_habilitada boolean not null default true,
  estado text not null default 'activa' check (estado in ('activa','pausada')),
  observaciones text,
  creado_por uuid references auth.users(id) on delete set null,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint negocios_cobertura_unique unique (negocio_id, territorio_id),
  constraint negocios_cobertura_metodo_check check (delivery_habilitado or recogida_habilitada)
);

create index if not exists negocios_cobertura_territorio_active_idx
  on public.negocios_cobertura(territorio_id, estado);
create index if not exists negocios_cobertura_negocio_idx
  on public.negocios_cobertura(negocio_id, estado);

alter table public.territorios enable row level security;
alter table public.negocios_cobertura enable row level security;

revoke all on table public.territorios from anon, authenticated;
revoke all on table public.negocios_cobertura from anon, authenticated;
grant select on table public.territorios to anon, authenticated;
grant select, insert, update, delete on table public.territorios to authenticated;
grant select on table public.negocios_cobertura to anon, authenticated;
grant select, insert, update, delete on table public.negocios_cobertura to authenticated;

drop policy if exists "Territorios activos visibles" on public.territorios;
create policy "Territorios activos visibles"
  on public.territorios for select
  to anon, authenticated
  using (activo = true);

drop policy if exists "Administradores gestionan territorios" on public.territorios;
create policy "Administradores gestionan territorios"
  on public.territorios for all
  to authenticated
  using (public.cercasv_is_admin())
  with check (public.cercasv_is_admin());

drop policy if exists "Cobertura activa visible publicamente" on public.negocios_cobertura;
create policy "Cobertura activa visible publicamente"
  on public.negocios_cobertura for select
  to anon, authenticated
  using (
    estado = 'activa'
    and exists (
      select 1 from public.negocios n
      where n.id = negocio_id and n.estado = 'aprobado'
    )
  );

drop policy if exists "Miembros autorizados ven cobertura de su negocio" on public.negocios_cobertura;
create policy "Miembros autorizados ven cobertura de su negocio"
  on public.negocios_cobertura for select
  to authenticated
  using (
    public.cercasv_is_admin()
    or public.cercasv_has_business_role(negocio_id, array['owner','admin']::text[])
  );

drop policy if exists "Administradores gestionan cobertura" on public.negocios_cobertura;
create policy "Administradores gestionan cobertura"
  on public.negocios_cobertura for all
  to authenticated
  using (public.cercasv_is_admin())
  with check (public.cercasv_is_admin());

drop policy if exists "Responsables gestionan cobertura de su negocio" on public.negocios_cobertura;
create policy "Responsables gestionan cobertura de su negocio"
  on public.negocios_cobertura for all
  to authenticated
  using (public.cercasv_has_business_role(negocio_id, array['owner','admin']::text[]))
  with check (public.cercasv_has_business_role(negocio_id, array['owner','admin']::text[]));

insert into public.territorios (tipo, nombre, codigo, orden)
values ('departamento','Cabañas','cabanas',1)
on conflict (codigo) do update set nombre=excluded.nombre, tipo=excluded.tipo, activo=true;

with department as (
  select id from public.territorios where codigo='cabanas'
)
insert into public.territorios (parent_id, tipo, nombre, codigo, orden)
select department.id, 'municipio', municipality.nombre, municipality.codigo, municipality.orden
from department
cross join (values
  ('Cinquera','cabanas-cinquera',1),
  ('Dolores','cabanas-dolores',2),
  ('Guacotecti','cabanas-guacotecti',3),
  ('Ilobasco','cabanas-ilobasco',4),
  ('Jutiapa','cabanas-jutiapa',5),
  ('San Isidro','cabanas-san-isidro',6),
  ('Sensuntepeque','cabanas-sensuntepeque',7),
  ('Tejutepeque','cabanas-tejutepeque',8),
  ('Victoria','cabanas-victoria',9)
) as municipality(nombre,codigo,orden)
on conflict (codigo) do update
set parent_id=excluded.parent_id, nombre=excluded.nombre, tipo=excluded.tipo, activo=true, orden=excluded.orden;
