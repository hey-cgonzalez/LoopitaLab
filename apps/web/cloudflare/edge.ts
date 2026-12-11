import { securityHeaders } from "../src/lib/security-headers.ts";
import { APEX_HOST, HEALTH_PATH, WWW_HOST } from "./production.ts";

/**
 * Lógica del borde del Worker (`worker/index.ts`), separada para probarla con Vitest sin workerd.
 */

/**
 * `www.loopitalab.cl` → `https://loopitalab.cl`, con la misma ruta y consulta. 301 porque la decisión es
 * permanente. Responde antes de vinext: `www` nunca sirve contenido ni toca Supabase. Lleva las cabeceras de
 * seguridad (HSTS incluido), como toda respuesta del Worker. `null` = no es `www`, sigue a la aplicación.
 */
export function canonicalHostRedirect(request: Request): Response | null {
  const url = new URL(request.url);
  if (url.hostname !== WWW_HOST) return null;
  const headers = new Headers({ Location: `https://${APEX_HOST}${url.pathname}${url.search}` });
  for (const { key, value } of securityHeaders({ NODE_ENV: "production" })) headers.set(key, value);
  return new Response(null, { status: 301, headers });
}

/**
 * Petición que el Cron Trigger pasa a vinext dentro del mismo Worker. No sale a la red: así no la frena Cloudflare
 * Access (la vista privada) ni cuenta para la regla de límite de peticiones. Sin cookies ni credenciales.
 */
export function healthCheckRequest(): Request {
  return new Request(`https://${APEX_HOST}${HEALTH_PATH}`, {
    method: "GET",
    headers: { "user-agent": "loopitalab-cron-salud" },
  });
}
