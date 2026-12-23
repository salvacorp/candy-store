# candy-store (landing estática)

Sitio estático — HTML/CSS/JS puro, sin build step. Deploy vía Cloudflare Pages: `.github/workflows/deploy.yml` corre `scripts/build-site.sh`, que copia a `_site/` solo una lista cerrada de archivos públicos, y publica `wrangler pages deploy _site`.

## Commands

Sin lint, test, format ni dev server — no hay `package.json` ni ningún ecosistema de build. Para probar cambios localmente: `scripts/build-site.sh && npx wrangler pages dev _site` desde la raíz (sirve lo mismo que producción, con `_headers`, `404.html` y las Pages Functions de `functions/`).

CI existente: `security.yml` (gitleaks), `lighthouse.yml` (Lighthouse audit + job `link-check` de regresión de enlaces), `deploy.yml` (deploy a producción en push a `main`).

## Gotchas

- Solo se publica lo que lista `scripts/build-site.sh` (`index.html`, `404.html`, `_headers`, `css/`, `js/`, `assets/`, y `encuesta/` + `survey/` si existen). Un archivo público nuevo en la raíz o una carpeta nueva hay que sumarlos ahí; si no, en producción da 404. Lo interno (`CLAUDE.md`, `plans/`, `docs/`, `.github/`, `worker/`, `tests/`) queda fuera.
- `functions/` no se copia: wrangler compila las Pages Functions desde la carpeta donde corre (la raíz), no desde `_site/`.
- `404.html` es necesario: sin él, Cloudflare Pages responde cualquier ruta inexistente con la home y un 200. Usa rutas absolutas (`/css/landing.css`) porque se sirve a cualquier profundidad.
