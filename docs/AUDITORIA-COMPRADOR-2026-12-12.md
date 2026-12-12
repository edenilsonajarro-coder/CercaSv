# Auditoría de experiencia del comprador

Fecha: 2026-12-12
Rama: `redesign/cercasv-identidad-2026-12`
Alcance: revisión estática de frontend y migraciones del repositorio. No se hicieron compras ni escrituras en Supabase.

## Resumen

El flujo del comprador está más avanzado de lo que indicaba el plan anterior. Ya existen búsqueda del catálogo en servidor, filtros por categoría/precio/ubicación, ordenamiento, paginación, tiendas públicas, fichas de producto, favoritos, reseñas, carrito, validación de stock/precio antes de comprar, checkout por tienda y seguimiento separado por modalidad de entrega.

Esta revisión no demuestra que el flujo funcione de extremo a extremo en producción. No se ejecutaron sesiones de prueba ni pedidos reales.

## Elementos comprobados en el frontend

- Catálogo: búsqueda con espera de 280 ms, filtros y paginación de 24 elementos.
- Filtros: categoría, precio mínimo/máximo, ubicación y orden por reciente/precio/nombre.
- Tienda: perfil público, métodos de entrega, horario, ubicación y catálogo ordenable.
- Producto: galería, disponibilidad, tienda de origen y reseñas.
- Favoritos: persistencia local en el navegador.
- Carrito: persistencia local, ajuste de cantidades y eliminación.
- Checkout: vuelve a consultar productos y valida existencia, estado activo, precio, cantidad y unidad antes de enviar.
- Pedidos: lista del comprador con filtros, cancelación cuando el pedido está recién recibido, confirmación de costo de encomienda y confirmación de recepción para recogida/encomienda.
- Entrega: el checkout permite recogida sin dirección; delivery y encomienda requieren dirección con coordenadas.

## Hallazgo prioritario: contrato de la RPC del catálogo

El frontend consume `cercasv_search_public_catalog` y espera campos como `stock` y `unidad_medida`. La migración `20261211180444_cercasv_fractional_catalog_rpc.sql` redefine la RPC para devolver `stock numeric` y `unidad_medida text`, coherente con las ventas fraccionadas.

Sin embargo, `20261211190000_server_side_public_catalog_search.sql` define otra vez la función con `stock integer` y sin `unidad_medida`. Por orden lexicográfico de nombres, la segunda migración puede sobrescribir el contrato fraccionado si ambas se aplican en ese orden.

La auditoría previa de estabilización ya detectó discrepancias entre nombres/fechas de migraciones del repositorio y versiones registradas en Supabase, además de dos archivos con el mismo prefijo `20261211190000`. Por eso no se debe renombrar, reordenar ni volver a aplicar migraciones como solución improvisada.

**Acción necesaria:** comparar la definición activa de la RPC en Supabase con ambos archivos y reconciliar el historial de migraciones antes de tocar el catálogo. No ejecutar `db push` ni aplicar SQL de producción como parte de esta auditoría.

## Riesgos y pruebas pendientes

1. Probar que la RPC activa devuelve `unidad_medida` y conserva stock fraccionado, especialmente media libra.
2. Probar filtros, ordenamiento y paginación con productos reales de varias categorías y municipios.
3. Probar que el carrito conserva cantidades y que el checkout bloquea precios/stock modificados.
4. Completar pedidos separados por delivery, recogida y encomienda, verificando estados y permisos en cada rol.
5. Verificar que la cancelación restaura existencias exactamente una vez.
6. Probar reseñas con compras entregadas, duplicados y usuarios sin compras.
7. Probar la experiencia móvil en Android con teclado, modales, galería y navegación inferior.
8. Confirmar errores de red, doble toque en confirmar compra y recuperación tras una respuesta incierta del servidor.

## Decisión

No modificar `app.js`, esquema, RPC, RLS ni datos de producción hasta reconciliar el contrato del catálogo y preparar datos/cuentas de QA aislados. La prioridad inmediata es verificar la RPC activa y después ejecutar pruebas de compra por modalidad.