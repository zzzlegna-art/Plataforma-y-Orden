# NEXORA — Seguimiento del consumo de Supabase

## Medición y límites

El objetivo operativo es mantener el Egress sin caché por debajo de 3 GB por ciclo. El límite del plan gratuito se verifica en Usage; el Egress con caché y sin caché son cuotas distintas. No sumar solicitudes o tamaños de JSON como si fueran bytes facturados.

Panel oficial: https://supabase.com/dashboard/org/yvjztfkuyxwezepkxche/usage
Documentación: https://supabase.com/docs/guides/platform/manage-your-usage/egress

Registrar fecha, inicio/fin del ciclo, GB sin caché, GB con caché y días restantes. Revisar diariamente durante la primera semana posterior al despliegue. Comparar el ritmo de consumo con la duración real del ciclo y el volumen de operaciones. Umbrales orientativos: 3 GB preventivo, 4 GB alto, 4,5 GB crítico. No bloquear operaciones ni desactivar validaciones automáticamente.

## Diagnóstico de solicitudes

Ventana inicial: 2026-12-13 07:30:00Z a 16:13:37Z, antes de publicar las optimizaciones. Los logs edge registraron 1175 eventos. Principales rutas: movimientos 376, unidades 233, seriales previos 142, asignaciones 95, perfiles 97. Incluye posibles pruebas, errores y tráfico de otros clientes; no es una muestra controlada de una sesión.

Consulta de diagnóstico para Logs Explorer (dialecto documentado del conector ClickHouse, ventana máxima de 24 h; elegir fechas explícitas):
```sql
select
  extract(log_attributes['request.path'], '/rest/v1/([a-zA-Z0-9_]+)') as endpoint,
  count(*) as requests,
  countIf(toUInt64OrNull(log_attributes['response.headers.content_length']) is not null) as measured,
  sum(coalesce(toUInt64OrNull(log_attributes['response.headers.content_length']),0)) as response_bytes
from logs
where source = 'edge_logs'
  and startsWith(log_attributes['request.path'], '/rest/v1/')
group by endpoint
order by requests desc
```

En la muestra inicial los endpoints de movimientos, unidades y seriales previos no registraron Content-Length. Un cero en response_bytes sin cobertura measured no significa ausencia de tráfico. Usar esta consulta para contar solicitudes; los GB reales se obtienen exclusivamente del panel de consumo. No registrar URL con parámetros, tokens, IMEI, datos de clientes ni direcciones IP.

## Comprobación antes/después

Comparar una sesión autenticada de prueba con el mismo flujo: inicio, navegación, volver al foco, reconexión, consultar historiales y exportar. No crear ni eliminar registros operativos para medir. Revisar tanto recuento de solicitudes como Usage, distinguiendo tráfico de pruebas y producción. Verificar que las colecciones completas y la sincronización en tiempo real continúan funcionando. Medir la evolución diaria, no extrapolar una reducción de filas a un porcentaje de Egress mensual.

## Puerta de publicación

La rama optimization/egress-focus debe completar pruebas focalizadas, pruebas completas, TypeScript, ESLint, auditoría de dependencias y compilación Vercel. Las alertas no sustituyen la validación de usuario. No publicar cambios que no hayan sido comprobados.
