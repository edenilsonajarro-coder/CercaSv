alter table public.negocios
  add column if not exists direccion_texto text,
  add column if not exists horario_atencion text;

comment on column public.negocios.direccion_texto is 'Dirección escrita del establecimiento para mostrar a los clientes.';
comment on column public.negocios.horario_atencion is 'Horario de atención declarado por el negocio, en texto legible.';
