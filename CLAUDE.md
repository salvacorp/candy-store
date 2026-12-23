# candy-store (landing estática)

Sitio estático — HTML/CSS/JS puro, sin build step. Deploy vía Cloudflare Pages (`wrangler pages deploy .` en `.github/workflows/deploy.yml`, sube el directorio completo tal cual).

## Commands

Sin lint, test, format ni dev server — no hay `package.json` ni ningún ecosistema de build. Para probar cambios localmente: `python3 -m http.server` (o cualquier server estático) desde la raíz del repo.

Encuesta (`/encuesta/`, ATS-113): `tests/` tiene dos scripts de Playwright, sin `package.json` (resolver `playwright`, y `postgres` para el chequeo de base, con `NODE_PATH`, p.ej. desde `application-frontend/node_modules` y `administration-service/node_modules`). Los scripts de Playwright no corren en CI; survey-tests.yml ejecuta los tests unitarios de Function y política de envío.

- `node --test tests/survey-worker.test.mjs tests/survey-send-policy.test.mjs`: prueba la Function con fetch simulado y el cooldown de 429 (sin servicios externos).
- `node tests/survey-client.test.cjs`: stubbea `/api/survey` en el navegador; cubre qué cuenta como guardado (solo 204), rechazos 4xx, 429 y 5xx. No necesita backend.
- `node tests/survey-e2e.cjs <baseUrl> <evidenceDir> <label>`: contra un sitio levantado (`wrangler pages dev` con `.dev.vars`, o un preview) y su backend real. Con `SURVEY_DATABASE_URL` (admin de **staging**, SSM `/candy/staging/database_admin_url`; rechaza la URL de producción) verifica en `survey_responses` que llegaron todas las respuestas y borra sus filas.

CI existente: `security.yml` (gitleaks), `lighthouse.yml` (Lighthouse audit + job `link-check` de regresión de enlaces), `deploy.yml` (deploy a producción en push a `main`).

La encuesta requiere SURVEY_ALLOWED_ORIGIN por entorno, además de SURVEY_API_URL y SURVEY_WORKER_SECRET. El límite de Cloudflare WAF y el checklist de salida están en [docs/survey-rate-limit.md](docs/survey-rate-limit.md).
