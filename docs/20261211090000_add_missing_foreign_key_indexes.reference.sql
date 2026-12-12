-- REFERENCIA HISTÓRICA, NO ES UNA MIGRACIÓN PENDIENTE.
-- Los seis índices definidos abajo ya existen en el esquema consultado de producción.
-- El archivo se conserva fuera de supabase/migrations porque su versión no figura
-- en supabase_migrations.schema_migrations. No ejecutar como migración.
--
-- SQL original preservado para auditoría:
-- Performance indexes for foreign keys identified by Supabase Advisors.
-- Safe additive migration: no data changes and no behavior changes.
create index if not exists idx_business_memberships_created_by
  on public.business_memberships(created_by);

create index if not exists idx_delivery_assignments_assigned_by
  on public.delivery_assignments(assigned_by);

create index if not exists idx_delivery_assignments_order_id
  on public.delivery_assignments(order_id);

create index if not exists idx_notificaciones_pedido_id
  on public.notificaciones(pedido_id);

create index if not exists idx_platform_admins_granted_by
  on public.platform_admins(granted_by);

create index if not exists idx_resenas_productos_negocio_id
  on public.resenas_productos(negocio_id);
