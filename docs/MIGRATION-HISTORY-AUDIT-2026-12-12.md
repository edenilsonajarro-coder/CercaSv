# Auditoría de historial de migraciones de CercaSV

Fecha de revisión: 12 de diciembre de 2026

## Alcance y seguridad

Esta corrección afecta únicamente la rama `redesign/cercasv-identidad-2026-12`.
No modifica `main`, despliegues, datos ni el esquema de Supabase producción.
No se ejecutaron migraciones.

## Catálogo público

La migración inicial corresponde a la versión registrada en Supabase `20261211152053` (`cercasv_server_side_public_catalog_search`). Se restaura su definición histórica: `stock integer`, sin `unidad_medida`, con el índice y los permisos originales.

La migración posterior `20261211180444_cercasv_fractional_catalog_rpc.sql` es la que actualiza la RPC para devolver `stock numeric` y `unidad_medida text`. Así se conserva la secuencia real de cambios en vez de reescribir retrospectivamente la migración inicial.

## Archivos alineados con el historial remoto

Se ajustan los prefijos de versión para que coincidan con las versiones registradas en `supabase_migrations.schema_migrations`:

- `20261211152053_cercasv_server_side_public_catalog_search.sql`
- `20261211161055_business_address_and_hours.sql`
- `20261211181139_cercasv_inventory_and_supplier_purchases.sql`
- `20261211181255_tighten_inventory_role_product_guard.sql`
- `20261211181721_cercasv_manual_inventory_movements.sql`
- `20261211181730_fix_manual_inventory_adjustment_sign.sql`
- `20261211181841_use_invoker_for_manual_inventory_rpc.sql`

Los contenidos de las migraciones renombradas se conservan sin cambios, salvo la restauración histórica del catálogo indicada arriba.

## Índices de claves foráneas

El archivo original `20261211090000_add_missing_foreign_key_indexes.sql` no tiene una entrada correspondiente en el historial remoto consultado. Sin embargo, los seis índices que define sí existen actualmente en el esquema de producción:

- `idx_business_memberships_created_by`
- `idx_delivery_assignments_assigned_by`
- `idx_delivery_assignments_order_id`
- `idx_notificaciones_pedido_id`
- `idx_platform_admins_granted_by`
- `idx_resenas_productos_negocio_id`

Se conserva el SQL como referencia documental fuera de `supabase/migrations`, para evitar presentarlo como una migración pendiente de ejecutar. La vía por la que los índices llegaron al esquema no queda demostrada por la evidencia disponible.

## Pendientes de validación

- Reconstruir el esquema desde cero en una base desechable y comparar su estructura con producción.
- Confirmar que la secuencia completa de migraciones se aplica sin errores.
- Ejecutar pruebas funcionales con productos de ejemplo, incluyendo stock fraccionario.
- Revisar el resultado de `supabase migration list` en un entorno local configurado para esta rama.

Hasta completar esas pruebas, no se debe considerar validada una reconstrucción limpia ni desplegar estos cambios.
