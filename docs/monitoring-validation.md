# NEXORA — Fase 3.7: pruebas y seguridad

## Alcance de la fase 3
Telemetría pasiva de la sesión actual y esta pestaña: rendimiento, incidencias, sincronización y tamaños declarados HTTP. Administración → Monitoreo está reservado al rol administrador. No es un servicio central de monitoreo ni almacena datos comerciales, URLs, encabezados sensibles o cuerpos.

## Contratos verificados por las pruebas
- Una llamada original a fetch; misma respuesta o mismo rechazo, sin clones, lecturas del cuerpo, reintentos ni solicitudes adicionales.
- Fallos en la lectura de metadatos no interrumpen las operaciones.
- 200 mediciones de rendimiento y 60 grupos de incidencias como máximo. Tamaños y contadores acumulados solo para la sesión; categorías fijas.
- Cierre y cambio de sesión invalidan mediciones en vuelo y eliminan las lecturas manuales y los borradores visibles. Revocación del rol elimina el acceso al centro y descarta la lectura administrativa.
- Canales de tiempo real de sesiones anteriores no aplican cambios ni disparan nuevas descargas.
- El centro solo refresca la memoria mientras está abierto y visible; se elimina su temporizador al salir.
- Presupuesto de referencia de egreso sin caché: objetivo 3 GB, aviso desde 3 GB, alto desde 4 GB, crítico desde 4,5 GB y límite nominal de 5 GB (unidades decimales). La lectura manual se marca como antigua después de 24 horas y no se calcula un saldo si está vencida o falta. El egreso con caché se muestra aparte.

## Validación previa a producción
El workflow de la rama ejecuta las pruebas específicas, lint/TypeScript, todas las pruebas generales, auditoría de dependencias de producción y build completo con variables ficticias. No accede a datos reales de Supabase ni publica. No incorpora migraciones ni credenciales.

Fase 3.8: antes de publicar, volver a comprobar la base de main y los resultados de CI. En un entorno de prueba con datos ficticios o acceso autorizado: verificar Monitoreo en ancho móvil y escritorio (temas claro/oscuro), el acceso administrador/bodega y los cambios de sesión. Comprobar los flujos existentes de recepción, pedidos, serialización y recuperación sin ejecutar escrituras duplicadas; verificar red desconectada/reconectada y comparar el consumo del panel oficial con la lectura manual. No introducir datos de prueba en producción. Conservar la referencia anterior para rollback si aparece una regresión.

## Límites y riesgos
El tamaño declarado HTTP no equivale al egreso facturado y no incluye todos los servicios de Supabase. El centro no puede garantizar que toda la organización se mantenga por debajo de 5 GB; no bloquea operaciones ni impone una cuota en el proveedor. Tampoco es una auditoría de RLS completa: no se modificó la autorización del servidor ni se introdujeron nuevos endpoints. Las pruebas automatizadas con DOM simulado no sustituyen una comprobación visual real.
