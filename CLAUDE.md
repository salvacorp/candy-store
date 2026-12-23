# candy-store (landing estática)

Sitio estático — HTML/CSS/JS puro, sin build step. Deploy vía Cloudflare Pages: `.github/workflows/deploy.yml` corre `scripts/build-site.sh`, que copia a `_site/` solo una lista cerrada de archivos públicos, y publica `wrangler pages deploy _site`.

## Commands

Sin lint, test, format ni dev server — no hay `package.json` ni ningún ecosistema de build. Para probar cambios localmente: `scripts/build-site.sh && npx wrangler pages dev _site` desde la raíz (sirve lo mismo que producción, con `_headers`, `404.html` y las Pages Functions de `functions/`).

Encuesta (`/encuesta/`, ATS-113): `tests/` tiene dos scripts de Playwright, sin `package.json` (resolver `playwright`, y `postgres` para el chequeo de base, con `NODE_PATH`, p.ej. desde `application-frontend/node_modules` y `administration-service/node_modules`). Los scripts de Playwright no corren en CI; survey-tests.yml ejecuta los tests unitarios de Function y política de envío.

- `node --test tests/survey-worker.test.mjs tests/survey-send-policy.test.mjs`: prueba la Function con fetch simulado y el cooldown de 429 (sin servicios externos).
- `node tests/survey-client.test.cjs`: stubbea `/api/survey` en el navegador; cubre qué cuenta como guardado (solo 204), rechazos 4xx, 429 y 5xx. No necesita backend.
- `node tests/survey-e2e.cjs <baseUrl> <evidenceDir> <label>`: contra un sitio levantado (`wrangler pages dev` con `.dev.vars`, o un preview) y su backend real. Con `SURVEY_DATABASE_URL` (admin de **staging**, SSM `/candy/staging/database_admin_url`; rechaza la URL de producción) verifica en `survey_responses` que llegaron todas las respuestas y borra sus filas.

La encuesta requiere SURVEY_ALLOWED_ORIGIN por entorno, además de SURVEY_API_URL y SURVEY_WORKER_SECRET. El límite de Cloudflare WAF y el checklist de salida están en [docs/survey-rate-limit.md](docs/survey-rate-limit.md).

CI existente: `security.yml` (gitleaks), `lighthouse.yml` (Lighthouse audit + job `link-check` de regresión de enlaces), `deploy.yml` (deploy a producción en push a `main`).

## Gotchas

- Solo se publica lo que lista `scripts/build-site.sh` (`index.html`, `404.html`, `_headers`, `css/`, `js/`, `assets/`, y `encuesta/` + `survey/` si existen). Un archivo público nuevo en la raíz o una carpeta nueva hay que sumarlos ahí; si no, en producción da 404. Lo interno (`CLAUDE.md`, `plans/`, `docs/`, `.github/`, `worker/`, `tests/`) queda fuera.
- `functions/` no se copia: wrangler compila las Pages Functions desde la carpeta donde corre (la raíz), no desde `_site/`.
- `404.html` es necesario: sin él, Cloudflare Pages responde cualquier ruta inexistente con la home y un 200. Usa rutas absolutas (`/css/landing.css`) porque se sirve a cualquier profundidad.
