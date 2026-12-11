# CercaSV: pruebas de mermas, devoluciones y ajustes

## Alcance
Verificar la RPC `cercasv_record_inventory_movement` y el acceso desde el panel del negocio. No ejecutar sobre inventario real durante QA.

## Matriz funcional
- [ ] Owner/admin/operator/inventory pueden registrar merma, devolución y ajuste.
- [ ] Finance puede consultar historial, pero no registrar movimientos.
- [ ] Un usuario sin membresía activa no puede registrar movimientos.
- [ ] Merma descuenta existencias y registra `movement_type=waste`.
- [ ] Devolución recuperable suma existencias y registra `movement_type=return`.
- [ ] Ajuste positivo suma y ajuste negativo resta, ambos con `movement_type=adjustment`.
- [ ] La cantidad de productos por unidad debe ser entera.
- [ ] La cantidad de productos por libra debe ser múltiplo de 0.5.
- [ ] No se permite que el stock quede negativo.
- [ ] Motivo obligatorio de 3 a 500 caracteres.
- [ ] Historial muestra tipo, cantidad, stock anterior/posterior, fecha y motivo.
- [ ] No se permite ejecución para `anon`.

## Casos límite
- [ ] Cantidad cero, negativa en merma/devolución, no numérica o excesiva.
- [ ] Producto de otro negocio.
- [ ] Producto inexistente.
- [ ] Ajuste que intenta dejar stock negativo.
- [ ] Sesión expirada durante el registro.

## QA pendiente
La base consultada no tiene productos asociados a membresías activas disponibles para una prueba funcional sin afectar inventario real. Ejecutar estos casos con cuentas QA y productos de prueba en un entorno separado antes de habilitar el flujo a usuarios.
