# CercaSV - Plan de pruebas de roles y seguridad

## Alcance
Pruebas sobre la rama `foundation/multi-business-security` y el proyecto Supabase `kxbcndsjfbngawzvhdpj`. No ejecutar en producción ni sobre datos reales.

## Aprovisionamiento QA
Se añadió `supabase/functions/cercasv-qa-provision/index.ts` y el control «Entorno QA» al panel de superadministración. La función valida el JWT del usuario, exige que su ID exista en `platform_admins`, usa Auth Admin desde el servidor y limita la creación a la lista fija de ocho identidades. Las contraseñas se generan aleatoriamente y solo se devuelven una vez al superadministrador. No se insertan filas directamente en `auth.users`.

**Estado:** el código está guardado en esta rama, pero el despliegue de la Edge Function fue bloqueado por los controles de la herramienta. Por tanto, el control todavía no puede ejecutarse y no se han creado cuentas. Para activar el flujo, desplegar la función desde Supabase con sus variables de entorno estándar (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) y mantener la verificación JWT activada. Después, abrir el panel Admin > Entorno QA y pulsar «Crear cuentas QA».

Los correos `example.com` son dominios de ejemplo y no reciben mensajes. La función los crea con correo confirmado, por lo que las cuentas sirven para iniciar sesión con las contraseñas devueltas, pero no para recuperar acceso por email.

Crear las siguientes cuentas temporales mediante el aprovisionamiento QA, con los identificadores reservados del plan:

- qa.owner@example.com
- qa.admin@example.com
- qa.operator@example.com
- qa.inventory@example.com
- qa.orders@example.com
- qa.finance@example.com
- qa.courier@example.com
- qa.buyer@example.com

Usar contraseñas temporales únicas y guardarlas fuera del repositorio. No usar la cuenta administradora real como cuenta de prueba.

## Preparación
1. Registrar las cuentas anteriores por el formulario normal de CercaSV.
2. Crear un negocio de prueba desde la cuenta owner y aprobarlo desde la cuenta superadmin.
3. Confirmar que el trigger crea la membresía `owner`.
4. Desde owner, añadir las otras cuentas con estos roles: admin, operator, inventory, orders y finance.
5. Crear dos productos de prueba y un pedido delivery en estado `preparando`.
6. Asignar el pedido a qa.courier@example.com.

## Matriz de autorización

| Rol | Ver negocio | Crear/editar producto | Editar solo stock | Ver pedidos | Cambiar estado | Asignar courier | Ver finanzas |
|---|---:|---:|---:|---:|---:|---:|---:|
| owner | Sí | Sí | Sí | Sí | Sí | Sí | Sí |
| admin | Sí | Sí | Sí | Sí | Sí | Sí | Sí |
| operator | Sí | Sí | Sí | Sí | Sí | Sí | Según permisos de UI/RLS |
| inventory | Sí | No | Sí | No | No | No | No |
| orders | Sí | No | No | Sí | Sí | Sí | No |
| finance | Sí | No | No | Sí | No | No | Solo lectura |
| courier | Solo datos asignados | No | No | Solo pedidos asignados | Solo estados de reparto | No | No |
| buyer | Público y propio | No | No | Solo pedidos propios | Solo cancelación permitida | No | No |

## Casos obligatorios
- Inventory: cambiar `stock` debe funcionar; cambiar nombre, precio, descripción, categoría, activo o imágenes debe fallar.
- Inventory: INSERT y DELETE de productos deben fallar.
- Orders: consultar pedidos y actualizar estados permitidos debe funcionar; modificar productos o datos financieros debe fallar.
- Finance: consultar pedidos y detalles en modo solo lectura; UPDATE/INSERT/DELETE debe fallar.
- Courier: solo consultar asignaciones propias; no leer pedidos ajenos ni información financiera; las transiciones deben respetar assigned -> accepted -> picked_up -> delivered, con incidencia permitida en estados activos.
- Buyer: consultar pedidos propios y detalles propios; no consultar pedidos de otro comprador.
- Aislamiento: ningún miembro de un negocio debe leer o modificar productos, pedidos o miembros de otro negocio.
- Membership: ningún manager puede crear, convertir o eliminar un owner; solo owner/admin puede gestionar miembros.
- Platform admin: confirmar que las funciones globales dependen de `platform_admins`, no del campo editable `perfiles.rol`.

## Criterio de aprobación
Cada caso debe probarse con sesión real de la cuenta correspondiente en el cliente Supabase, no solo desde SQL Editor con privilegios de postgres. Registrar resultado, usuario, operación y evidencia. No publicar a producción hasta que no existan fallos críticos.

## Limpieza
Al finalizar:
1. Eliminar el negocio de prueba y sus pedidos/productos/asignaciones.
2. Eliminar las cuentas QA desde Supabase Auth Admin.
3. Verificar que solo permanece la cuenta administradora original.
4. No borrar ni modificar el avatar del administrador.
