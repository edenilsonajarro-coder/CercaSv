# Notas de CI Android

La instalación del SDK en GitHub Actions usa paquetes separados por comas en la entrada `packages` de `android-actions/setup-android`. No usar el paquete heredado `tools`, que ya no está publicado en el repositorio actual del SDK.
