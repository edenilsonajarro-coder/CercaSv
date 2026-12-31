-- Ensure coverage can only be assigned to municipality-level territories.
create or replace function public.cercasv_validate_coverage_territory()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  territory_type text;
begin
  select tipo into territory_type
  from public.territorios
  where id = new.territorio_id;

  if territory_type is distinct from 'municipio' then
    raise exception 'La cobertura solo puede asignarse a municipios activos.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_cercasv_validate_coverage_territory on public.negocios_cobertura;
create trigger trg_cercasv_validate_coverage_territory
before insert or update of territorio_id on public.negocios_cobertura
for each row execute function public.cercasv_validate_coverage_territory();
