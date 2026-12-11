# CercaSV: pruebas de unidades de venta fraccionarias

## Alcance
Validar el flujo de productos vendidos por unidad y por libra, con cantidades en incrementos de media libra. Ejecutar en un entorno de prueba antes de registrar ventas reales.

## Casos de prueba

1. **Producto por unidad**
   - Crear un producto con unidad "Por unidad".
   - Registrar stock entero.
   - Confirmar que el formulario rechaza stock fraccionario.
   - Agregar al carrito y comprobar que los controles avanzan de uno en uno.

2. **Producto por libra**
   - Crear un producto con unidad "Por libra".
   - Registrar stock en múltiplos de 0.5.
   - Confirmar que 0.5, 1.0 y 1.5 lb se aceptan y que 0.25 lb se rechaza.
   - Comprobar que el catálogo, la tienda y el detalle muestran el precio por libra.

3. **Carrito y checkout**
   - Agregar 0.5 lb y luego aumentar a 1 lb.
   - Reducir de 1 lb a 0.5 lb.
   - Verificar subtotal: precio por libra multiplicado por libras.
   - Cambiar el stock o el precio entre agregar al carrito y confirmar; el checkout debe exigir revisar los datos actualizados.

4. **Inventario y cancelación**
   - Completar una compra de 0.5 lb y verificar que el stock disminuye exactamente 0.5.
   - Cancelar un pedido elegible y verificar que el stock se restaura exactamente 0.5.
   - Repetir con producto por unidad y comprobar que las cantidades siguen siendo enteras.

5. **Aislamiento y pedidos**
   - Verificar que el detalle del pedido conserva la unidad vendida aunque el producto se edite después.
   - Verificar que el repartidor ve la cantidad y unidad correctas.
   - Confirmar que usuarios de otro negocio no pueden alterar el inventario.

## Criterio de salida
No habilitar ventas reales hasta completar los casos anteriores con sesiones de comprador y propietario del negocio piloto. No usar datos ficticios en producción; realizar estas pruebas en un entorno QA o con aprobación explícita para un pedido controlado.
