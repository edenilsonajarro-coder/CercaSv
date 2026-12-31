# Auditoría de preparación Android — CercaSV

Fecha: 2026-12-31  
Rama de trabajo: `android/capacitor-foundation`  
Rama base protegida: `main`

## Objetivo

Preparar una aplicación Android instalable a partir de la aplicación web existente, conservando la web de escritorio y evitando duplicar la lógica de negocio.

## Hallazgos verificados en el repositorio

- La aplicación está construida principalmente con HTML, CSS y JavaScript sin un empaquetador visible.
- La entrada es `index.html`; carga hojas de estilo y módulos JavaScript desde la raíz.
- `app.js` concentra gran parte del comportamiento de la aplicación (aprox. 296 KB).
- Hay módulos separados para carrito, checkout, direcciones, pedidos, catálogo e inventario de vendedores, repartidores y cobertura administrativa.
- Supabase JS v2 se carga desde CDN y la aplicación inicializa Supabase en el cliente.
- Leaflet 1.9.4 se carga desde CDN.
- Se usan `localStorage`, geolocalización del navegador y selección/carga de archivos.
- Los avisos actuales se consultan desde la tabla `notificaciones` de Supabase y se actualiza un contador. Esto no demuestra que exista envío de notificaciones push del sistema Android.
- No se encontró `package.json`, `capacitor.config.*`, `AndroidManifest.xml`, `manifest.webmanifest` ni un service worker en el árbol revisado.
- El workflow `.github/workflows/pages.yml` despliega el contenido de la raíz a GitHub Pages. `LEEME.txt` también documenta GitHub Pages. Esto debe contrastarse con el despliegue Cloudflare que se usa actualmente antes de cambiar cualquier flujo de publicación.

## Riesgos y decisiones técnicas

1. **Empaquetado de archivos:** al no existir un proceso de build, no se debe configurar Capacitor apuntando sin más a la raíz del repositorio. Eso podría incluir archivos de desarrollo y dependencias innecesarias. Primero hay que definir una carpeta de salida limpia y reproducible.
2. **Dependencias CDN:** comprobar disponibilidad, política de red y comportamiento dentro de WebView. Evaluar empaquetar dependencias críticas localmente.
3. **Autenticación y sesiones:** probar persistencia de sesión y redirecciones OAuth si se usan, tanto en WebView como en navegador.
4. **Ubicación:** definir permisos Android, mensajes de denegación y comportamiento cuando el GPS está apagado.
5. **Archivos/cámara:** probar los selectores de archivos y cargas de documentos/fotos, especialmente el formulario de repartidor.
6. **Avisos:** separar el centro de avisos interno de la entrega push. La integración push requerirá definir proveedor, tokens de dispositivo, permisos y manejo de notificaciones.
7. **Seguridad:** no copiar claves privadas ni secretos al APK. La clave publicable de Supabase en el cliente debe estar protegida por políticas RLS y controles del backend.

## Plan por fases

- Fase A: inventariar recursos estáticos, rutas y dependencias; verificar el despliegue real de Cloudflare y los flujos de autenticación.
- Fase B: definir un proceso de empaquetado reproducible hacia una carpeta `www/` limpia.
- Fase C: incorporar Capacitor y la plataforma Android en esta rama, sin modificar `main`.
- Fase D: integrar y probar permisos nativos, archivos/cámara y navegación Android.
- Fase E: diseñar notificaciones push y probarlas en dispositivos reales.
- Fase F: generar APK de pruebas; después preparar AAB y firma de distribución.

## Criterios para considerar lista la primera APK de pruebas

- La web publicada permanece intacta.
- Inicio/cierre de sesión y persistencia de sesión funcionan.
- Catálogo, tiendas, carrito, checkout y pedidos funcionan.
- Ubicación solicita permiso correctamente y maneja denegaciones.
- Cargas de archivos/fotos funcionan.
- El centro de avisos funciona; push se marca como pendiente hasta que esté implementado y probado.
- El botón atrás y los enlaces externos tienen comportamiento definido.
- No se incluyen secretos privados en el paquete.

## Estado

Esta rama contiene únicamente la base documental de auditoría. No se han cambiado archivos de producción, no se ha generado APK y no se ha modificado `main`.
