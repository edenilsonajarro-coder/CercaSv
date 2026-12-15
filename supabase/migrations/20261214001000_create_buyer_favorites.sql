create table if not exists public.favoritos (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references auth.users(id) on delete cascade,
  producto_id uuid not null references public.productos(id) on delete cascade,
  creado_en timestamptz not null default now(),
  constraint favoritos_usuario_producto_unique unique (usuario_id, producto_id)
);

create index if not exists favoritos_usuario_creado_idx
  on public.favoritos (usuario_id, creado_en desc);

alter table public.favoritos enable row level security;

drop policy if exists "Users read own favorites" on public.favoritos;
create policy "Users read own favorites"
  on public.favoritos for select to authenticated
  using ((select auth.uid()) = usuario_id);

drop policy if exists "Users add own favorites" on public.favoritos;
create policy "Users add own favorites"
  on public.favoritos for insert to authenticated
  with check ((select auth.uid()) = usuario_id);

drop policy if exists "Users remove own favorites" on public.favoritos;
create policy "Users remove own favorites"
  on public.favoritos for delete to authenticated
  using ((select auth.uid()) = usuario_id);

grant select, insert, delete on public.favoritos to authenticated;
