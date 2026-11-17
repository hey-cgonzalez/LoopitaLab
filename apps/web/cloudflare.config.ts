import { bindings, defineConfig, defineWorker } from "cf/config";

/**
 * Worker de Cloudflare para vinext (plan de despliegue, fase P1a).
 *
 * Nombre: `loopitalab-prueba` mientras dure la prueba de viabilidad. El Worker de producción (`loopitalab`) se crea
 * en P1b, junto con `workersDev: false`, `previewUrls: false` y la ruta del dominio.
 *
 * Variables del servidor: en workerd, `process.env` solo contiene los bindings declarados aquí. Los valores de
 * `text` se fijan AL CONSTRUIR (quedan en la salida de `build:vinext`), así que salen del entorno del build:
 * - `NODE_ENV`: siempre `production`. `lib/dev-pages.ts` lo lee en ejecución; sin él, `/dev/*` quedaría abierto.
 * - `LOOPITA_ENV`: `production` en el despliegue (T17-B7: también en el entorno del build y del job).
 * - `LOOPITA_DEV_PAGES`: solo para las E2E sobre workerd en local. Con `LOOPITA_ENV=production`, `next.config.ts`
 *   (`assertDevPagesSafe`) hace fallar el build.
 * `LOOPITA_UPLOADS_ENABLED` no se declara: `/api/subidas` responde siempre 404 en el Worker.
 *
 * Secretos (nunca en el repositorio): `SUPABASE_SECRET_KEY`. En el Worker se cargan con `cf` o el panel. En local,
 * el plugin de Vite la toma de la variable del proceso o, si falta, de `.env` / `.env.local`: por eso
 * `playwright.config.ts` la pasa siempre (vacía o con la clave LOCAL de Supabase), igual que con `next start`.
 */
const buildEnv = process.env;

export default defineConfig({
  worker: defineWorker({
    name: "loopitalab-prueba",
    entrypoint: "vinext/server/fetch-handler",
    // Fija (no la fecha del día): debe ser soportada por el workerd local. ≥ 2026-08-04 (Node sin flag, plan P1b.1).
    compatibilityDate: "2026-11-01",
    compatibilityFlags: ["nodejs_compat"],
    // Solo para la prueba. En producción: false (T17-M3).
    workersDev: true,
    previewUrls: false,
    // Métricas de CPU (P1a.4) sin query strings en los registros (política de logs, P5.4).
    observability: {
      enabled: true,
      redactQueryString: true,
      logs: { invocationLogs: true },
    },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      SUPABASE_SECRET_KEY: bindings.secret(),
      NODE_ENV: bindings.text("production"),
      LOOPITA_ENV: bindings.text(buildEnv.LOOPITA_ENV ?? ""),
      LOOPITA_DEV_PAGES: bindings.text(buildEnv.LOOPITA_ENV === "production" ? "" : (buildEnv.LOOPITA_DEV_PAGES ?? "")),
    },
  }),
});
