# CercaSv · Auditoría funcional y hoja de ruta por fases

**Fecha:** 22 de diciembre de 2026  
**Base revisada:** rama `main`, archivos de interfaz y módulos JS, estructura pública de Supabase.  
**Alcance:** comprador, vendedor, repartidor y administración. Administración se divide en siete módulos de trabajo.  
**Estado:** auditoría estática inicial. No equivale a pruebas E2E, auditoría de seguridad independiente ni validación de despliegue.

## Decisión de alcance

- Se retira el módulo de Entorno QA y el generador de cuentas temporales del panel administrativo.
- Se mantienen los siete módulos administrativos: Negocios, Usuarios, Productos, Pedidos, Cuentas, Repartidores y Recuperaciones.
- «Mi cuenta» queda como función transversal de perfil/sesión, no como un octavo módulo de gestión.
- No se borran usuarios de Supabase Auth ni datos de QA existentes con esta retirada. Borrar identidades reales requiere identificar exactamente las cuentas temporales, revisar sus relaciones y confirmar una limpieza segura. La interfaz ya no permitirá crear nuevas cuentas QA.

## 1. Hallazgos transversales

### Puntos que ya existen
- Persistencia del espacio y pestaña activa.
- Roles y membresías de negocio.
- RLS habilitada en las tablas públicas consultadas.
- Pedidos, detalle de pedido, direcciones, notificaciones y tracking.
- Asignaciones y eventos de reparto, presencia, sesiones y eventos de jornada.
- Inventario, movimientos, proveedores y compras.
- Auditoría de eventos mediante `audit_logs`.

### Riesgos y brechas a resolver
1. **Cobertura de pruebas:** el repositorio tiene planes de prueba específicos, pero no se encontró una suite automatizada completa para los cuatro espacios.
2. **Seguridad:** RLS activada no demuestra que las políticas sean correctas. Hay que revisar políticas, grants, funciones SECURITY DEFINER y permisos por rol.
3. **Observabilidad:** faltan paneles claros de errores, fallos de sincronización, acciones rechazadas y estado de servicios.
4. **Estados coherentes:** pedidos, asignaciones, inventario y notificaciones deben mantener transiciones válidas y evitar estados contradictorios.
5. **Accesibilidad y móvil:** validar navegación por teclado, contraste, lectores de pantalla, pantallas pequeñas y estados de carga/error.
6. **Resiliencia:** definir reintentos, timeouts, deduplicación y recuperación cuando Realtime o la red fallen.
7. **Datos operativos:** crear políticas de retención, trazabilidad y exportación para información sensible y registros históricos.

## 2. Los siete módulos administrativos

### A. Negocios
- **A1 Solicitudes:** cola, filtros, búsqueda, revisión de datos y documentos.
- **A2 Decisiones:** aprobar/rechazar con motivo obligatorio, historial y notificación al solicitante.
- **A3 Supervisión:** estado, propietario, miembros, categoría, ubicación, horario y métodos de entrega.
- **A4 Salud del negocio:** catálogo activo, pedidos, incidencias, actividad y señales de riesgo.
- **A5 Acciones seguras:** suspender/reactivar, transferir propietario o corregir datos con permisos y auditoría.
- **Criterio de aceptación:** cada decisión tiene actor, fecha, motivo y efecto verificable.

### B. Usuarios
- **B1 Directorio:** búsqueda, filtros por rol, estado y fecha.
- **B2 Perfil:** identidad, correo, roles y relaciones con negocios.
- **B3 Roles:** asignar/quitar roles mediante operaciones autorizadas, evitando autoescalamiento.
- **B4 Seguridad:** sesiones, acceso bloqueado, recuperación y cambios sensibles.
- **B5 Historial:** auditoría de cambios y acciones administrativas.
- **Criterio:** ningún cambio de rol o acceso se ejecuta sin autorización de servidor y registro.

### C. Productos
- **C1 Catálogo global:** búsqueda, negocio, categoría, estado y disponibilidad.
- **C2 Moderación:** revisar productos denunciados o con datos problemáticos.
- **C3 Calidad:** nombre, imagen, precio, unidad, stock y publicación.
- **C4 Acciones:** ocultar/reactivar o solicitar corrección, sin alterar el inventario del vendedor arbitrariamente.
- **C5 Trazabilidad:** quién modificó qué y cuándo.
- **Criterio:** moderación administrativa no rompe el stock ni la propiedad del producto.

### D. Pedidos
- **D1 Monitor global:** filtros por estado, negocio, comprador, fecha y entrega.
- **D2 Detalle:** líneas, importes, dirección, método, historial y asignación.
- **D3 Incidencias:** cola, responsable, resolución, evidencia y comunicación.
- **D4 Excepciones:** pedidos estancados, asignaciones sin Rider, cancelaciones y discrepancias.
- **D5 Acciones:** solo acciones administrativas expresamente permitidas, con confirmación y auditoría.
- **Criterio:** administración puede investigar sin saltarse las reglas de transición del pedido.

### E. Cuentas
- **E1 Estado:** activas, suspendidas, pendientes de eliminación y casos sin registro.
- **E2 Actividad:** último acceso, actividad relevante y señales de abandono.
- **E3 Política:** definir plazos y condiciones antes de automatizar suspensión/eliminación.
- **E4 Reactivación:** validar identidad, motivo y consecuencias.
- **E5 Privacidad:** retención, exportación y eliminación conforme a política.
- **Criterio:** ninguna eliminación irreversible se ejecuta por una regla ambigua o sin periodo de revisión.

### F. Repartidores
- **F1 Solicitudes:** cola, datos, documentación y estado.
- **F2 Verificación:** checklist de identidad, licencia y vehículo; acceso seguro a archivos firmados.
- **F3 Aprobación:** revisión, rechazo o suspensión con motivo e historial.
- **F4 Operación:** presencia, disponibilidad, jornada, asignaciones e incidencias.
- **F5 Rendimiento:** entregas, tiempos, incidencias y evaluaciones con métricas explicables.
- **Criterio:** aprobar una solicitud debe sincronizar el rol, la autorización operativa y la visibilidad del Rider.

### G. Recuperaciones
- **G1 Cola:** solicitudes, estado, antigüedad y duplicados.
- **G2 Verificación:** identidad mediante canal ya registrado o proceso presencial controlado.
- **G3 Restablecimiento:** credencial temporal de un solo uso, expiración y cambio obligatorio.
- **G4 Rechazo:** motivo y notificación segura.
- **G5 Auditoría:** quién verificó, método, fecha y resultado, sin guardar contraseñas en logs.
- **Criterio:** ningún administrador puede restablecer acceso sin completar verificación documentada.

## 3. Auditoría por espacio operativo

### Comprador
**Implementado observado:** catálogo/carrito/checkout en módulos separados, direcciones guardadas, pedidos con Realtime y tracking.  
**Necesita:** filtros y búsqueda consistentes; estados vacíos; validación de precio/stock al confirmar; protección frente a doble envío; claridad de costes y métodos; cancelación/devolución según reglas; notificaciones fiables; accesibilidad y pruebas de checkout.  
**Fases:** B1 catálogo; B2 carrito y unidades; B3 checkout/direcciones; B4 pedidos/tracking; B5 perfil/notificaciones; B6 pruebas integrales.

### Vendedor
**Implementado observado:** acceso por negocio/membresía, catálogo, inventario/compras a proveedores y gestión de pedidos con Realtime.  
**Necesita:** permisos por miembro; operaciones masivas seguras; historial de precio/stock; reconciliación de movimientos; alertas; gestión de horarios y disponibilidad; incidencias; métricas operativas; recuperación ante desconexión.  
**Fases:** V1 acceso y contexto de negocio; V2 catálogo; V3 inventario; V4 pedidos; V5 entregas y coordinación Rider; V6 métricas; V7 pruebas y permisos.

### Repartidor
**Implementado observado:** pestañas Trabajo, Mis pedidos, Rendimiento y Negocios; presencia/jornada; asignaciones, eventos, mapa y flujo de recogida/entrega.  
**Necesita:** permisos y estados sincronizados; asignación/rechazo sin bloqueos; navegación y geolocalización tolerantes a fallos; prueba de código/entrega; incidencias; historial y métricas con fechas correctas; privacidad de ubicación; batería y consumo de datos.  
**Fases:** R1 sesión/presencia; R2 asignaciones; R3 recogida y entrega; R4 mapa/tracking; R5 incidencias; R6 rendimiento; R7 pruebas reales controladas.

### Administración
Se implementará módulo por módulo en el orden A–G de este documento. Primero se debe consolidar el marco común: permisos, auditoría, filtros, estados de carga/error, paginación y diseño responsive.

## 4. Fases generales del proyecto

- **Fase 0 · Fundamentos y seguridad:** inventario de permisos/RLS, matriz de roles, auditoría, manejo de errores, backups y pruebas base.
- **Fase 1 · Administración A:** Negocios.
- **Fase 2 · Administración B:** Usuarios.
- **Fase 3 · Administración C:** Productos.
- **Fase 4 · Administración D:** Pedidos.
- **Fase 5 · Administración E:** Cuentas.
- **Fase 6 · Administración F:** Repartidores.
- **Fase 7 · Administración G:** Recuperaciones.
- **Fase 8 · Comprador:** completar y validar las seis subfases B1–B6.
- **Fase 9 · Vendedor:** completar y validar las siete subfases V1–V7.
- **Fase 10 · Repartidor:** completar y validar las siete subfases R1–R7.
- **Fase 11 · Integración:** pruebas de punta a punta entre comprador, vendedor, Rider y administración.
- **Fase 12 · Estabilización y lanzamiento:** rendimiento, seguridad, accesibilidad, monitorización, documentación y despliegue verificado.

## 5. Método de trabajo para cada fase

Cada fase se divide en:
1. Inventario y diagnóstico del flujo actual.
2. Reglas de negocio y permisos.
3. Datos/RPC/RLS y migraciones necesarias.
4. Interfaz y estados de interacción.
5. Integración con los demás espacios.
6. Pruebas positivas, negativas, de permisos y móvil.
7. Revisión de regresiones.
8. Criterios de aceptación y cierre documentado.

**Regla de cierre:** una fase no se considera terminada por compilar o verse bien. Debe pasar pruebas funcionales con cuentas/roles adecuados, registrar resultados y comprobar que no rompe los otros espacios.

## 6. Orden de prioridad y límites

Prioridad crítica: permisos, integridad de pedidos, privacidad de documentos/ubicación, recuperación de cuenta y consistencia de inventario.  
Prioridad alta: herramientas operativas, notificaciones, incidencias, búsqueda y filtros.  
Prioridad media: analítica avanzada, automatizaciones y refinamientos visuales.

No se automatizarán eliminaciones de cuentas ni decisiones sensibles hasta que la política, autorización y trazabilidad estén definidas.
