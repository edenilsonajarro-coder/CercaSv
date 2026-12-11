# CercaSV: auditoría inicial de estabilización

Fecha: 2026-12-11
Rama revisada: `foundation/multi-business-security`
Proyecto Supabase revisado: `kxbcndsjfbngawzvhdpj`

## Alcance y seguridad de la revisión

- Revisión de solo lectura de GitHub y Supabase.
- No se crearon usuarios, negocios, productos, compras, pedidos ni movimientos.
- No se modificó el esquema de producción.
- No se desplegaron funciones ni frontend.
- No se fusionó la rama con `main`.

## Estado de la rama

En el momento de la revisión, `foundation/multi-business-security` estaba 83 commits por delante de `main` y 0 por detrás.

## Estado de datos para QA

Las consultas de solo lectura devolvieron:

| Tabla | Filas |
|---|---:|
| negocios | 0 |
| productos | 0 |
| business_memberships | 0 |
| business_suppliers | 0 |
| supplier_purchases | 0 |
| inventory_movements | 0 |

No existe actualmente un negocio, membresía ni producto en esa base de datos con el que se pueda ejecutar una prueba funcional real del inventario. No se debe simular el flujo creando datos ficticios en producción.

## Revisión estática del flujo de inventario

### Compras a proveedores

La interfaz:
- Permite registrar proveedor, referencia, notas y varios productos por compra.
- Convierte cantidad comprada por factor de conversión a unidad de venta.
- Rechaza fracciones de unidad y fracciones distintas de media libra.
- Muestra costo total y costo por unidad de venta.
- Envía la operación a `cercasv_create_supplier_purchase`.

La RPC en base de datos:
- Exige sesión autenticada y membresía con rol owner/admin/operator/inventory.
- Verifica que cada producto pertenezca al negocio indicado.
- Bloquea el producto durante la actualización.
- Valida conversiones y actualiza existencias dentro de la transacción.
- Registra la compra y el movimiento de inventario.

### Mermas, devoluciones y ajustes

La interfaz:
- Permite registrar merma, devolución y ajuste con motivo obligatorio.
- Para ajustes permite indicar si el stock aumenta o disminuye.
- Valida cantidades enteras para unidad y múltiplos de 0.5 para libra.

La RPC desplegada:
- Está en modo `SECURITY INVOKER`.
- Exige sesión y rol owner/admin/operator/inventory.
- Valida negocio, producto, motivo, cantidad y stock no negativo.
- La política RLS de actualización de productos incluye owner/admin/operator/inventory; un trigger limita al rol inventory a cambios de existencias.

La inspección confirma que la versión activa de `cercasv_record_inventory_movement` es `SECURITY INVOKER`. Las migraciones históricas intermedias contienen versiones SECURITY DEFINER, pero la última migración de corrección reemplaza esa definición.

## Discrepancias de historial de migraciones

Hay que reconciliar los nombres y versiones de las migraciones antes de usar `db push` o automatizar despliegues.

Ejemplos observados:

| Archivo en la rama | Versión registrada en Supabase |
|---|---|
| `20261211190000_cercasv_inventory_and_supplier_purchases.sql` | `20261211181139` |
| `20261211192000_tighten_inventory_role_product_guard.sql` | `20261211181255` |
| `20261211194500_cercasv_manual_inventory_movements.sql` | `20261211181721` |
| `20261211195000_fix_manual_inventory_adjustment_sign.sql` | `20261211181730` |
| `20261211201500_use_invoker_for_manual_inventory_rpc.sql` | `20261211181841` |
| `20261211190000_server_side_public_catalog_search.sql` | `20261211152053` |
| `20261211200000_business_address_and_hours.sql` | `20261211161055` |

Además, dos archivos del repositorio comparten el prefijo `20261211190000`. El historial de Supabase tiene versiones diferentes para esos cambios. No renombrar ni volver a aplicar migraciones hasta comparar el contenido de cada archivo con el esquema y la historia remota, y definir una reconciliación explícita.

## Hallazgos del Security Advisor

- 11 funciones SECURITY DEFINER ejecutables por authenticated.
- 18 avisos de políticas RLS permisivas múltiples.
- Protección contra contraseñas filtradas desactivada.

Estos avisos requieren revisión función por función. No revocar permisos ni cambiar SECURITY DEFINER de forma masiva: algunas funciones son RPC legítimas y deben conservar su modelo de autorización. La protección de contraseñas puede habilitarse como una mejora independiente de Auth.

## Pruebas pendientes

No se han podido completar pruebas de extremo a extremo porque no hay datos ni sesiones QA disponibles.

Antes de habilitar el flujo, probar en un entorno separado:
1. Compra de una caja/java con conversión a unidades enteras.
2. Compra de saco con conversión a libras en múltiplos de 0.5.
3. Rechazo de conversiones inválidas.
4. Venta y cancelación con movimientos de stock correctos.
5. Merma, devolución y ajuste positivo/negativo.
6. Rechazo de stock negativo.
7. Permisos de owner/admin/operator/inventory/finance y aislamiento entre negocios.
8. Historial con stock anterior, posterior, motivo, actor y referencia.

## Decisión de estabilización

- No implementar costo promedio ponderado ni rentabilidad todavía.
- No modificar el inventario de producción para hacer pruebas.
- No desplegar el aprovisionador QA mientras no exista una vía autorizada y controlada.
- No publicar Netlify ni fusionar con `main`.
- Priorizar reconciliación de migraciones y un entorno QA aislado antes de cambios funcionales adicionales.
