# Configuración de recuperación de contraseña en Cloudflare Pages

## Objetivo

Evitar que los escáneres automáticos de correo consuman el token de recuperación antes de que la persona pulse el botón. El enlace del correo abre CercaSV en Cloudflare con un `token_hash`; la aplicación solo lo valida cuando la persona pulsa **Continuar con la recuperación**.

## URL usada por esta rama

`https://redesign-cercasv-identidad-2.cercasv.pages.dev`

Esta es la URL de preview conocida de la rama. Antes de promover la rama a un dominio estable de Cloudflare Pages, sustituir `AUTH_REDIRECT_URL` en `app.js` por el dominio definitivo y actualizar la allowlist de Supabase.

## Configuración obligatoria en Supabase Dashboard

En **Authentication → URL Configuration → Redirect URLs**, agregar:

`https://redesign-cercasv-identidad-2.cercasv.pages.dev/**`

No cambiar todavía el **Site URL** global: puede afectar confirmación de registro y otros flujos que no forman parte de este arreglo.

## Plantilla de correo Recovery

En **Authentication → Email Templates → Reset Password**, reemplazar el enlace que usa `{{ .ConfirmationURL }}` por este patrón. El enlace abre la aplicación, pero no valida ni consume el token al cargar la página:

```html
<h2>Restablecer contraseña de CercaSV</h2>
<p>Recibimos una solicitud para cambiar la contraseña de tu cuenta.</p>
<p>Para continuar, abre el siguiente enlace y pulsa el botón de confirmación:</p>
<p>
  <a href="{{ .RedirectTo }}&amp;token_hash={{ .TokenHash }}&amp;type=recovery">
    Continuar con la recuperación
  </a>
</p>
<p>Si no solicitaste este cambio, ignora este correo. Tu contraseña no cambiará.</p>
```

La aplicación solicita la redirección con `?flow=recovery`, por eso la plantilla agrega los parámetros con `&amp;`.

**Importante:** si el proyecto no permite editar plantillas con el SMTP predeterminado, configura un proveedor SMTP personalizado y luego edita la plantilla. Supabase anunció restricciones de personalización para ciertos proyectos nuevos del plan Free desde junio de 2026.

## Pruebas antes de producción

1. Publicar esta rama en Cloudflare Pages Preview.
2. Confirmar que la URL de preview está en Redirect URLs de Supabase.
3. Guardar la plantilla Recovery anterior en Supabase.
4. Solicitar recuperación desde el preview.
5. Abrir el correo en Gmail Android. La primera carga debe mostrar la pantalla de confirmación, sin consumir el token.
6. Pulsar **Continuar con la recuperación**, introducir una contraseña nueva y guardarla.
7. Iniciar sesión con la nueva contraseña.
8. Comprobar que un segundo uso del mismo enlace se rechaza.
9. Repetir desde otro navegador y verificar el enlace de recuperación enviado desde el panel de administración.

## Alcance y límites

- El código de esta rama envía los enlaces de recuperación al preview de Cloudflare, tanto desde el formulario de acceso como desde el panel de administración.
- El código admite los enlaces antiguos con sesión en el fragmento para no romperlos inmediatamente.
- La plantilla de correo y la allowlist son ajustes del Dashboard de Supabase; no se modifican desde GitHub.
- No se cambian la base de datos, usuarios, contraseñas, plantillas de registro ni configuración global de producción.
- No considerar el flujo terminado hasta completar las pruebas de correo reales descritas arriba.
