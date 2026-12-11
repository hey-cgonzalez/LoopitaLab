import vinext from "vinext/server/fetch-handler";
import { canonicalHostRedirect, healthCheckRequest } from "../cloudflare/edge.ts";

/**
 * Entrada del Worker (plan de despliegue, P1b). Envuelve el manejador de vinext (`vinext/server/fetch-handler`,
 * la entrada por defecto) para dos cosas que vinext no hace:
 * - `fetch`: `www.loopitalab.cl` redirige al apex antes de llegar a la aplicación;
 * - `scheduled`: el Cron Trigger (`KEEPALIVE_CRON`) llama a `/api/salud` para que Supabase no se pause.
 *
 * vinext usa `worker/index.ts` si existe, siempre que importe `vinext/server/fetch-handler` (`vinext init`).
 */

type FetchArgs = Parameters<typeof vinext.fetch>;

/** Lo mínimo del contexto de un evento programado que usamos (los tipos de workerd no están en este tsconfig). */
type ScheduledContext = { waitUntil(promise: Promise<unknown>): void };

// Las exportaciones con nombre que agregue vinext (entrypoints de caché, por ejemplo) siguen visibles para workerd.
export * from "vinext/server/fetch-handler";

export default {
  async fetch(request: Request, env: FetchArgs[1], ctx: FetchArgs[2]): Promise<Response> {
    return canonicalHostRedirect(request) ?? vinext.fetch(request, env, ctx);
  },

  async scheduled(_controller: unknown, env: FetchArgs[1], ctx: ScheduledContext): Promise<void> {
    const response = await vinext.fetch(healthCheckRequest(), env, ctx as FetchArgs[2]);
    await response.body?.cancel();
    // Si falla, la corrida queda marcada con error en el panel (Workers > loopitalab > Cron Triggers > Past events).
    if (response.status !== 200) throw new Error(`/api/salud respondió ${response.status}`);
  },
};
