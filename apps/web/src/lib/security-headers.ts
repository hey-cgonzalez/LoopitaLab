/**
 * Cabeceras de seguridad para todas las respuestas. Una sola fuente:
 * - `next.config.ts` (`headers()`): `next start` y las respuestas del Worker de vinext;
 * - `vite.config.ts`: el archivo `_headers` de los activos estáticos que Cloudflare sirve sin pasar por el Worker
 *   (`/_next/static/*`, plan de despliegue P1a, puerta T17-M2.4).
 *
 * Todavía no hay una CSP completa de scripts. Cuando exista, debe permitir
 * https://challenges.cloudflare.com en script-src y en frame-src (Turnstile).
 */
export type Header = { key: string; value: string };

export function securityHeaders(env: Record<string, string | undefined> = process.env): Header[] {
  return [
    { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    // HSTS solo en producción: en local (http://localhost) el navegador lo recordaría.
    ...(env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }] : []),
  ];
}
