# Fase 4 · Carga inteligente por módulos

## 4.1 — Línea base

La apertura actual espera la consulta del perfil, la descarga completa del modelo de dominio (17 colecciones en paralelo, páginas de hasta 1.000 filas por colección), la verificación y preparación de historiales, los ajustes y el montaje del primer módulo. El login explícito consulta el perfil antes de abrir la sesión y la apertura vuelve a verificarlo; revisar la posible duplicación en 4.2, sin relajar la validación de cuenta activa. La lectura inicial no reutiliza la caché de historiales de una sesión anterior. Esto es una revisión del camino crítico del código, no una medición de latencia en producción.

El diagnóstico de Administración registra en memoria, por sesión reconocida, el tiempo total, las etapas principales y el tiempo de cada colección, junto con las páginas y filas recibidas. Las etapas y colecciones pueden estar solapadas; nunca sumar sus tiempos para obtener el total. No registra tiempo previo de autenticación, datos de fila, credenciales, URLs ni identificadores. Las lecturas de huellas y ajustes miden el intento, inclusive cuando el código existente aplica un fallback. No se añade ninguna consulta, dependencia, almacenamiento ni temporizador.

Para comparar antes/después: en una sesión de prueba con inventario representativo, registrar tiempo total, etapas, páginas/filas, módulo inicial y tráfico ya observado por el monitor. Repetir cierre e inicio, con red normal y lenta; usar la mediana de varias mediciones y distinguir el primer inicio de las navegaciones posteriores. No hay muestra real de la sesión del usuario en esta revisión.

## 4.2 — Optimización del inicio de sesión

Una sola apertura compartida verifica el perfil y descarga el inventario; el resultado del login refleja si realmente se pudo abrir. El intercambio de contraseña no repite la consulta previa del perfil. Los eventos de autenticación repetidos y el foco durante la carga no generan una apertura paralela. Se cancela la verificación ante cierre o cambio de sesión; las respuestas tardías no reabren la interfaz. No se reutiliza el perfil de una sesión anterior. Se mantiene la comprobación posterior al inventario y las revalidaciones periódicas / por Realtime. Se exige perfil activo, correspondiente al usuario autenticado. El inventario sigue completo antes de exponer operaciones; la carga selectiva queda para 4.3. No hay cambios de esquema, dependencias ni tráfico nuevo. La reducción de una consulta previa está comprobada por pruebas; todavía no hay tiempos reales de producción.

## 4.3 — Carga por grupos de módulos

El inicio normal (Panel) descarga 13 colecciones necesarias para sus indicadores, relaciones, exportaciones y buscador global. Se difieren las líneas de recepciones, seriales previos, usuarios y auditoría. El Panel conserva unidades, movimientos, pedidos, asignaciones y eventos de garantía; no muestra estos datos como cero por estar pendientes. El primer módulo operativo exige el modelo completo, porque las acciones y la validación de seriales comparten el mismo Db. Con Realtime autenticado y panel reconciliado se descargan solamente las cuatro colecciones restantes, sin volver a solicitar ajustes ni tablas ya cargadas. Si no se puede acreditar sincronización del panel, se obtiene una foto completa antes de abrir operaciones; un enlace directo operativo intenta descargar completo desde el principio. Las reconexiones y actualización manual del Panel conservan su alcance, no convierten automáticamente la sesión en operativa.

La cobertura es de sesión y explícita: no se interpreta una colección no solicitada como vacía. Las escrituras y recuperación requieren cobertura completa; los fallos dejan disponible el Panel y permiten reintentar. Las respuestas de sesiones anteriores se cancelan/ignoran, las actualizaciones en vivo de colecciones no cargadas no se publican y durante la extensión se concilian los eventos acumulados. No hay cambios de esquema ni dependencias. Una ampliación con huellas de historial necesita verificarlas; si Realtime no está conciliado se prioriza una descarga completa de seguridad. No se promete un máximo de tráfico sin mediciones de uso reales. La validación también cubre un caso previo de productos sin tipo en una base sin categorías legacy, evitando una excepción en el Panel. Este primer corte es deliberadamente conservador: no se divide la base operativa por pantallas hasta garantizar sus dependencias cruzadas.

## Próximas subfases
- 4.4 Caché selectiva, aislada y verificable.
- 4.5 Optimización de consultas Supabase.
- 4.6 Reducir tamaño de módulos.
- 4.7 Validación integral y comparación de línea base.
- 4.8 Despliegue a producción.

Restricción permanente: no aumentar tráfico innecesario; objetivo inferior a 3 GB y máximo de 5 GB de egreso mensual. No sacrificar integridad de seriales, autorización ni recuperación de operaciones.
