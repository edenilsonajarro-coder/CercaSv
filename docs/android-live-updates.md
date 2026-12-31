# CercaSV Android: actualizaciones web e icono

## Actualizaciones web

La configuración Android usa `server.url` con el origen de producción:

`https://cercasv.pages.dev`

Por eso, los cambios publicados en ese sitio se reflejan al volver a abrir o recargar la app instalada, sin reconstruir el APK, siempre que sean cambios de HTML, CSS, JavaScript o recursos web compatibles.

La app necesita conexión a internet para cargar la web remota. Esta configuración no proporciona un paquete web local de respaldo sin conexión. Los plugins, permisos, código nativo, identificador de aplicación y cambios de configuración Android siguen requiriendo una nueva APK.

**Nota de despliegue:** Capacitor documenta `server.url` principalmente para desarrollo/live reload. Antes de distribuir la app públicamente o publicarla en una tienda, debe hacerse una revisión de seguridad y decidir si se adopta un mecanismo formal de actualizaciones en vivo con versionado, integridad y reversión. No se debe tratar este APK de depuración como una versión de producción.

## Icono

El workflow genera los recursos adaptativos del icono CercaSV después de crear el proyecto Android y antes de compilar. Así se evita depender de archivos Android generados que no están versionados.

## Flujo

1. Publicar la web en Cloudflare Pages desde la rama de producción.
2. La app Android abre el origen remoto al iniciar.
3. Para cambios nativos, ejecutar de nuevo el workflow y distribuir una APK actualizada.
