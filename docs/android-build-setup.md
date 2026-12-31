# Compilación Android de CercaSV

El workflow `.github/workflows/android-debug-apk.yml` genera una APK de depuración en GitHub Actions para la rama `android/capacitor-foundation`.

## Pasos que ejecuta

1. Instala Node.js y Java.
2. Prepara Android SDK con Platform Tools, Android API 36 y Build Tools 36.
3. Instala las dependencias declaradas en `package.json`.
4. Ejecuta `npm run build:web` para crear `www/`.
5. Genera el proyecto nativo con `npx cap add android`.
6. Sincroniza los recursos con Capacitor.
7. Compila `app-debug.apk` y publica el archivo como artefacto de Actions durante 14 días.

La APK resultante es de depuración y no está firmada para distribución en Play Store. La firma de lanzamiento se configurará por separado, sin guardar credenciales en el repositorio.

## Comandos locales

```bash
npm install
npm run build:web
npx cap add android
npx cap sync android
cd android
./gradlew assembleDebug
```

El directorio `www/` y el proyecto Android generado se mantienen fuera del control de versiones en esta primera etapa.
