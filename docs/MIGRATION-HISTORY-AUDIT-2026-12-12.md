# Auditoría de historial de migraciones de CercaSV

Fecha de revisión: 12 de diciembre de 2026

## Alcance y seguridad

Esta corrección afecta únicamente la rama `redesign/cercasv-identidad-2026-12`.
No modifica `main`, despliegues, datos ni el esquema de Supabase producción.
No se ejecutaron migraciones.

## Alineación de versiones

Se alinearon los prefijos de versión de las migraciones presentes en el repositorio con las versiones registradas en `supabase_migrations.schema_migrations`. Los contenidos de estas migraciones se conservaron, salvo la restauración histórica de la migración inicial del catálogo descrita abajo.

### Migraciones de la base multi-negocio y seguridad

- `20261211071122_cercasv_multi_business_foundation.sql`
- `20261211071300_cercasv_bootstrap_platform_admins.sql`
- `20261211071629_cercasv_membership_aware_access.sql`
- `20261211071743_cercasv_role_helper_invoker.sql`
- `20261211074713_optimize_auth_rls_policy_initplans.sql`
- `20261211074751_fix_order_cancellation_inventory_restore.sql`
- `20261211075237_secure_platform_admin_identity.sql`
- `20261211075308_secure_business_membership_management.sql`
- `20261211075328_fix_membership_policy_recursion.sql`
- `20261211075904_business_member_invites_and_profile_visibility.sql`
- `20261211080104_enforce_inventory_role_stock_only.sql`
- `20261211080137_protect_profile_roles_array.sql`
- `20261211080209_optimize_new_membership_rls_policies.sql`
- `20261211082033_cercasv_courier_delivery_workflow.sql`
- `20261211082117_cercasv_assign_courier_to_delivery.sql`
- `20261211082332_cercasv_remove_legacy_owner_access_policies.sql`

### Migraciones posteriores

- `20261211152053_cercasv_server_side_public_catalog_search.sql`
- `20261211161055_business_address_and_hours.sql`
- `20261211180430_cercasv_fractional_sales_units.sql`
- `20261211180444_cercasv_fractional_catalog_rpc.sql`
- `20261211181139_cercasv_inventory_and_supplier_purchases.sql`
- `20261211181255_tighten_inventory_role_product_guard.sql`
- `20261211181721_cercasv_manual_inventory_movements.sql`
- `20261211181730_fix_manual_inventory_adjustment_sign.sql`
- `20261211181841_use_invoker_for_manual_inventory_rpc.sql`

## Catálogo público

La migración inicial corresponde a la versión registrada en Supabase `20261211152053` (`cercasv_server_side_public_catalog_search`). Se restaura su definición histórica: `stock integer`, sin `unidad_medida`, con el índice y los permisos originales.

La migración posterior `20261211180444_cercasv_fractional_catalog_rpc.sql` actualiza la RPC para devolver `stock numeric` y `unidad_medida text`. Así se conserva la secuencia de cambios en vez de reescribir retrospectivamente la migración inicial.

## Índices de claves foráneas

El archivo original `20261211090000_add_missing_foreign_key_indexes.sql` no tiene una entrada correspondiente en el historial remoto consultado. Sin embargo, los seis índices que define sí existen actualmente en el esquema de producción:

- `idx_business_memberships_created_by`
- `idx_delivery_assignments_assigned_by`
- `idx_delivery_assignments_order_id`
- `idx_notificaciones_pedido_id`
- `idx_platform_admins_granted_by`
- `idx_resenas_productos_negocio_id`

Se conserva el SQL como referencia documental fuera de `supabase/migrations`, para evitar presentarlo como una migración pendiente. La vía por la que los índices llegaron al esquema no queda demostrada por la evidencia disponible.

## Brecha de reconstrucción detectada

La base de datos también registra migraciones anteriores de noviembre de 2026 que no están presentes en la carpeta `supabase/migrations` de esta rama. Por tanto, el repositorio todavía no contiene el historial completo necesario para reconstruir toda la base desde cero.

No se deben inventar ni recrear esas migraciones a partir del esquema actual. Primero hay que recuperar sus archivos originales desde el historial Git o respaldos confiables y cotejarlos con las versiones registradas en Supabase.

## Pendientes de validación

- Recuperar las migraciones históricas ausentes de noviembre de 2026.
- Reconstruir el esquema completo desde cero en una base desechable.
- Comparar estructura, índices, funciones, políticas y permisos con producción.
- Ejecutar pruebas funcionales con productos de ejemplo, incluyendo stock fraccionario.
- Verificar la lista local/remota de migraciones en un entorno aislado.

Hasta completar esas pruebas, no se considera validada una reconstrucción limpia ni se deben desplegar estos cambios.
