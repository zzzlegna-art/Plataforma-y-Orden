# Fase 4 · Carga inteligente por módulos

## 4.1 — Línea base

La apertura actual espera la consulta del perfil, la descarga completa del modelo de dominio (17 colecciones en paralelo, páginas de hasta 1.000 filas por colección), la verificación y preparación de historiales, los ajustes y el montaje del primer módulo. El login explícito consulta el perfil antes de abrir la sesión y la apertura vuelve a verificarlo; revisar la posible duplicación en 4.2, sin relajar la validación de cuenta activa. La lectura inicial no reutiliza la caché de historiales de una sesión anterior. Esto es una revisión del camino crítico del código, no una medición de latencia en producción.

El diagnóstico de Administración registra en memoria, por sesión reconocida, el tiempo total, las etapas principales y el tiempo de cada colección, junto con las páginas y filas recibidas. Las etapas y colecciones pueden estar solapadas; nunca sumar sus tiempos para obtener el total. No registra tiempo previo de autenticación, datos de fila, credenciales, URLs ni identificadores. Las lecturas de huellas y ajustes miden el intento, inclusive cuando el código existente aplica un fallback. No se añade ninguna consulta, dependencia, almacenamiento ni temporizador.

Para comparar antes/después: en una sesión de prueba con inventario representativo, registrar tiempo total, etapas, páginas/filas, módulo inicial y tráfico ya observado por el monitor. Repetir cierre e inicio, con red normal y lenta; usar la mediana de varias mediciones y distinguir el primer inicio de las navegaciones posteriores. No hay muestra real de la sesión del usuario en esta revisión.

## Próximas subfases
- 4.2 Optimizar autenticación y apertura, sin permitir cuentas inactivas.
- 4.3 Carga por módulos; no abrir operaciones sobre inventario incompleto.
- 4.4 Caché selectiva, aislada y verificable.
- 4.5 Optimización de consultas Supabase.
- 4.6 Reducir tamaño de módulos.
- 4.7 Validación integral y comparación de línea base.
- 4.8 Despliegue a producción.

Restricción permanente: no aumentar tráfico innecesario; objetivo inferior a 3 GB y máximo de 5 GB de egreso mensual. No sacrificar integridad de seriales, autorización ni recuperación de operaciones.
