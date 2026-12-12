-- Preserve current platform administrators while introducing the dedicated registry.
insert into public.platform_admins (user_id)
select pf.id
from public.perfiles pf
where pf.rol = 'admin'
on conflict (user_id) do nothing;
