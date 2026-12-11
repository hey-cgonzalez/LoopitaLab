/**
 * Sustituto de `sharp` en el Worker (vite.config.ts, `resolve.alias`).
 *
 * Workers no carga módulos nativos de Node (Node-API), y `sharp` lo es. Su único uso es `/api/subidas`, que en el
 * Worker responde siempre 404 (`LOOPITA_UPLOADS_ENABLED` no está declarada en `cloudflare.config.ts`). Las subidas
 * con re-codificación necesitarán otra vía (por ejemplo Cloudflare Images) antes de encenderse en Workers.
 * `next build` / `next start` siguen usando el `sharp` real.
 */
function unavailable(): never {
  throw new Error("sharp no está disponible en Cloudflare Workers: /api/subidas debe seguir apagada.");
}

const sharp = Object.assign(unavailable, {
  cache(_options?: unknown): void {},
  concurrency(_threads?: number): void {},
});

export default sharp;
