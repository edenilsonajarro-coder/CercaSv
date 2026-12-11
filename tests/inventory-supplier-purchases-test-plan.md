# CercaSV · Pruebas de inventario y compras a proveedores

## Conversión de compras a existencias
- Producto vendido por libra: registrar 1 saco con factor 50 y confirmar entrada de 50 lb.
- Producto vendido por unidad: registrar 1 caja con factor 24 y confirmar entrada de 24 unidades.
- Rechazar conversiones que produzcan cuartos de libra o fracciones de unidad.
- Confirmar que el costo total queda asociado a la compra y que el costo por unidad de venta se calcula correctamente.

## Trazabilidad
- Crear un producto con stock inicial y confirmar movimiento "initial".
- Registrar compra y confirmar movimiento "purchase".
- Confirmar una venta y comprobar movimiento negativo "sale".
- Cancelar pedido elegible y comprobar movimiento positivo "cancellation".
- Ajustar existencias desde el panel y comprobar movimiento "adjustment".
- Confirmar que cada movimiento conserva stock anterior, stock posterior, producto, usuario y referencia cuando corresponda.

## Permisos
- Owner/admin/operator/inventory pueden registrar compras.
- Finance puede consultar compras e historial, pero no registrar compras.
- Un usuario sin membresía del negocio no puede consultar movimientos ni compras.
- Nadie puede insertar, editar o borrar movimientos directamente desde el cliente.
- El rol inventory puede cambiar stock, pero no precio, unidad de venta, nombre, publicación ni datos del producto.

## Operación real
- Comparar una compra real con factura o recibo.
- Verificar la conversión con peso medido, no con estimaciones de javas o sacos.
- Confirmar que el inventario coincide con el conteo físico al cierre.
- No usar compras de prueba en el negocio productivo.
