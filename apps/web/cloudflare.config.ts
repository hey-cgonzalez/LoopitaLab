import { bindings, defineConfig, defineWorker, triggers } from "cf/config";
import {
  KEEPALIVE_CRON,
  PRODUCTION_CPU_MS,
  PRODUCTION_DOMAINS,
  PRODUCTION_PUBLIC_ENV,
  PRODUCTION_WORKER_NAME,
  productionBuildEnvMismatches,
} from "./cloudflare/production.ts";

/**
 * Worker de Cloudflare para vinext (plan de despliegue, P1b). Dos modos, según el entorno del build:
 *
 * - **Producción** (`LOOPITA_ENV=production`, solo con `pnpm deploy:prod`): el Worker `loopitalab` en
 *   `loopitalab.cl` y `www.loopitalab.cl` (dominios personalizados; `www` redirige al apex en `worker/index.ts`),
 *   sin `*.workers.dev` ni URLs de vista previa (T17-M3, D4), con tope de CPU y el Cron Trigger de salud. El build
 *   FALLA si alguna variable de `PRODUCTION_BUILD_ENV` no está definida con su valor exacto: así nada de
 *   `.env.local` (por ejemplo, la clave secreta real) se cuela en el build (hallazgo de P1a).
 * - **Local** (cualquier otro build: `build:vinext`, `start:vinext` y las E2E sobre workerd): `loopitalab-local`, sin
 *   dominios, sin `workers.dev` y sin cron. Si alguien lo desplegara por error, quedaría inalcanzable y sin tocar
 *   el Worker de producción.
 *
 * Variables del servidor: en workerd, `process.env` solo contiene los bindings declarados aquí. Los valores de
 * `text` se fijan AL CONSTRUIR (quedan en la salida del build):
 * - `NODE_ENV`: siempre `production`. `lib/dev-pages.ts` lo lee en ejecución; sin él, `/dev/*` quedaría abierto.
 * - `LOOPITA_ENV`: `production` en el despliegue (MEDIO-2 y T17-B7: también en el entorno del build y del job).
 * - `LOOPITA_DEV_PAGES`: solo para las E2E sobre workerd en local. En producción, siempre vacía.
 * - `NEXT_PUBLIC_*`: vinext ya las incrusta en el código al construir; en producción además van como texto del
 *   Worker, para que el panel muestre con qué valores se construyó.
 * `LOOPITA_UPLOADS_ENABLED` no se declara: `/api/subidas` responde siempre 404 en el Worker.
 *
 * Secretos (nunca en el repositorio ni en GitHub): `SUPABASE_SECRET_KEY`. La carga la usuaria en el Worker de
 * producción con `wrangler secret put SUPABASE_SECRET_KEY --name loopitalab` (docs/despliegue-publico.md, P1b.2).
 * En local, el plugin de Vite la toma de la variable del proceso o, si falta, de `.env` / `.env.local`: por eso
 * `playwright.config.ts` la pasa siempre (vacía o con la clave LOCAL de Supabase), igual que con `next start`.
 */
const buildEnv = process.env;
const production = buildEnv.LOOPITA_ENV === "production";

if (production) {
  const mismatches = productionBuildEnvMismatches(buildEnv);
  if (mismatches.length > 0) {
    throw new Error(
      `Build de producción con variables que no coinciden con cloudflare/production.ts: ${mismatches.join(", ")}. ` +
        "Construye y despliega solo con `pnpm deploy:prod` (o `deploy:prod:dry-run`), que las define todas.",
    );
  }
}

// Política de logs del Worker (P5.4, docs/seguridad.md): solo los `console.*` de la aplicación, que nunca llevan
// cuerpos, correos, tokens ni identificadores de usuaria (códigos de error y nombres de operación). Los registros de
// invocación (uno por solicitud, con metadatos de la solicitud) quedan apagados: no se pudo confirmar qué cabeceras
// guardan. Las métricas (solicitudes, errores, CPU) no dependen de los logs. Retención de Workers Logs en Workers
// Paid: 7 días. `redactQueryString` sigue por si un log de la aplicación llegara a incluir una URL.
const observability = {
  enabled: true,
  redactQueryString: true,
  logs: { invocationLogs: false },
};

// Cloudflare sirve `/_next/static/*` sin pasar por el Worker; el resto pasa por vinext.
const assets = {
  htmlHandling: "none" as const,
  notFoundHandling: "none" as const,
  runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
};

export default defineConfig({
  worker: defineWorker({
    name: production ? PRODUCTION_WORKER_NAME : "loopitalab-local",
    // Envuelve vinext/server/fetch-handler: redirección de www y Cron Trigger de salud.
    entrypoint: "./worker/index.ts",
    // Fija, no la del día: es la más reciente que soporta el workerd local (1.20261101.1, el de `cf`), así local y
    // producción corren igual. ≥ 2026-08-04 (Node sin flag, plan P1b.1). Subirla solo junto con `cf` y las E2E.
    compatibilityDate: "2026-11-01",
    compatibilityFlags: ["nodejs_compat"],
    workersDev: false,
    previewUrls: false,
    observability,
    assets,
    ...(production
      ? {
          domains: [...PRODUCTION_DOMAINS],
          triggers: [triggers.scheduled({ schedule: KEEPALIVE_CRON })],
          limits: { cpuMs: PRODUCTION_CPU_MS },
        }
      : {}),
    env: {
      ASSETS: bindings.assets(),
      SUPABASE_SECRET_KEY: bindings.secret(),
      NODE_ENV: bindings.text("production"),
      LOOPITA_ENV: bindings.text(production ? "production" : (buildEnv.LOOPITA_ENV ?? "")),
      LOOPITA_DEV_PAGES: bindings.text(production ? "" : (buildEnv.LOOPITA_DEV_PAGES ?? "")),
      ...(production
        ? Object.fromEntries(Object.entries(PRODUCTION_PUBLIC_ENV).map(([key, value]) => [key, bindings.text(value)]))
        : {}),
    },
  }),
});
