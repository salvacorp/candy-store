# ATS-113 — límite de envíos de la encuesta

Estado: configuración preparada. No activar en producción hasta la salida coordinada de ATS-113.

## Cloudflare WAF

Regla de rate limiting en la zona candy-store.app, compatible con los campos y períodos del plan Free:

| Campo | Valor |
|---|---|
| Nombre | ATS-113 survey submit |
| Expresión | `http.request.uri.path eq "/api/survey"` |
| Característica | IP |
| Límite | 24 solicitudes en 10 segundos |
| Acción | Block |
| Duración | 10 segundos |

Ejemplo del objeto de regla para Rulesets API (fase `http_ratelimit`, la zona ya debe existir):

```json
{
  "description": "ATS-113 survey submit",
  "expression": "http.request.uri.path eq \"/api/survey\"",
  "action": "block",
  "ratelimit": {
    "characteristics": ["cf.colo.id", "ip.src"],
    "period": 10,
    "requests_per_period": 24,
    "mitigation_timeout": 10
  }
}
```

Agregar la regla en **Security → WAF → Rate limiting rules** de la zona, sin reemplazar otras reglas. Verificar que exista capacidad disponible en el plan. El límite cubre dos encuestas completas que se reenvían de golpe (12 preguntas por encuesta). Es un control de abuso por IP y ubicación de Cloudflare, aproximado; no garantiza un máximo exacto ni impide bots distribuidos o de baja frecuencia. No almacena IP ni identificadores de red en Supabase.

Referencias: [Rate limiting rules](https://developers.cloudflare.com/waf/rate-limiting-rules/), [parámetros](https://developers.cloudflare.com/waf/rate-limiting-rules/parameters/).

## Configuración de Pages

La función acepta únicamente el path exacto `/api/survey` y el origen de la solicitud configurado para el entorno. Así, el dominio directo pages.dev de producción no puede eludir el WAF de candy-store.app. El header Origin debe coincidir con ese origen, pero no autentica a un cliente no navegador.

| Entorno | SURVEY_ALLOWED_ORIGIN | Backend |
|---|---|---|
| Production | `https://candy-store.app` | API productiva, secreto SSM de producción |
| Preview ATS-113 | `https://feature-ats-113-encuesta.candy-store-home.pages.dev` | API de staging/preview, secreto SSM de staging |
| Local | Origen exacto mostrado por wrangler (por ejemplo `http://localhost:8788`) | API de pruebas |

Configurar `SURVEY_ALLOWED_ORIGIN` como variable de Pages independiente del secreto, sin slash final. Para local agregarla a `.dev.vars`. Dejarla ausente devuelve 503 deliberadamente. La variable de Preview debe configurarse antes de volver a desplegar esta rama; si se usa otro alias, actualizarla a ese origen. Los previews apuntan solo a staging; considerar restringirlos mediante Cloudflare Access si se publican enlaces.

La función impone además un máximo de 16 KiB al body, incluyendo las solicitudes sin Content-Length, y nunca reenvía cuerpos rechazados.

## Verificación antes del lanzamiento

1. Validar la encuesta completa en el preview con configuración de staging. Comprobar que el alias alternativo no pueda escribir.
2. Configurar SSM y Pages Production para el backend productivo, incluyendo SURVEY_ALLOWED_ORIGIN.
3. Crear/activar la regla de WAF antes de habilitar la escritura de la encuesta en el dominio de producción. Mantener el backend y la landing en el orden de promoción acordado.
4. En el release, verificar por el dominio autorizado que las solicitudes aceptadas funcionan; para revisar el WAF usar tráfico inocuo, por ejemplo POST con JSON inválido (no inserta respuestas), y observar 429 al superar el límite. Dar margen a la propagación de contadores. Verificar que el alias directo de producción no permita escritura.
5. Confirmar que 429 conserva las respuestas en el navegador, espera al menos 10 s antes de reenviar y permite retomar. Monitorizar bloqueos legítimos de redes compartidas y ajustar el umbral si hace falta.

Rollback: deshabilitar únicamente esta regla si causa bloqueos indebidos. La validación de origen y máximo del body siguen activas. Nunca habilitar una URL de producción apuntando a staging ni al revés.
