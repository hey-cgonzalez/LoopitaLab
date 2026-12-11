/**
 * Cabeceras de seguridad para todas las respuestas. Una sola fuente:
 * - `next.config.ts` (`headers()`): `next start` y las respuestas del Worker de vinext;
 * - `vite.config.ts`: el archivo `_headers` de los activos estáticos que Cloudflare sirve sin pasar por el Worker
 *   (`/_next/static/*`, plan de despliegue P1a, puerta T17-M2.4).
 *
 * Estas cabeceras son estáticas: la CSP de aquí solo trae `frame-ancestors`. La CSP completa, con nonce por
 * solicitud, la arma `contentSecurityPolicy` y la pone `proxy.ts` en cada página (P3.1 del plan de despliegue).
 * El navegador aplica las dos: una página tiene que cumplir ambas.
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

/** Turnstile (CAPTCHA): su script, su iframe y sus llamadas. */
const TURNSTILE = "https://challenges.cloudflare.com";

export interface CspOptions {
  /** Nonce de la solicitud (base64, sin comillas). */
  nonce: string;
  /** `NEXT_PUBLIC_SUPABASE_URL`: la API, Auth, Storage (imágenes) y Realtime. */
  supabaseUrl?: string;
  /** `next dev` necesita `eval` (React) y el WebSocket de recarga en caliente. */
  dev?: boolean;
}

/** Origen http(s) de una URL y su par ws(s), o null si no es una URL http(s) válida. */
function origins(url: string | undefined): { http: string; ws: string } | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return { http: u.origin, ws: `${u.protocol === "https:" ? "wss:" : "ws:"}//${u.host}` };
  } catch {
    return null;
  }
}

/**
 * CSP completa de las páginas (P3.1; pendiente de `docs/seguridad.md`).
 * - Scripts: solo con el nonce de la solicitud y lo que ellos carguen (`'strict-dynamic'`). Next y vinext leen el
 *   nonce de esta cabecera y lo ponen en sus scripts. `'self'` y Turnstile quedan para navegadores sin CSP 3.
 * - Estilos: `'unsafe-inline'`, porque React escribe atributos `style` (el editor, el visor, los gráficos). Con un
 *   nonce en `style-src` el navegador ignoraría `'unsafe-inline'`, así que aquí no va nonce.
 * - Imágenes: propias, `data:` y `blob:` (lienzos, exportaciones) y Storage de Supabase.
 * - Conexiones: propias, Supabase (https y wss) y Turnstile.
 */
export function contentSecurityPolicy({ nonce, supabaseUrl, dev = false }: CspOptions): string {
  const supabase = origins(supabaseUrl);
  const directives: Array<[string, string[]]> = [
    ["default-src", ["'self'"]],
    ["script-src", ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", TURNSTILE, ...(dev ? ["'unsafe-eval'"] : [])]],
    ["style-src", ["'self'", "'unsafe-inline'"]],
    ["img-src", ["'self'", "data:", "blob:", ...(supabase ? [supabase.http] : [])]],
    ["font-src", ["'self'"]],
    ["connect-src", ["'self'", ...(supabase ? [supabase.http, supabase.ws] : []), TURNSTILE, ...(dev ? ["ws:"] : [])]],
    ["frame-src", [TURNSTILE]],
    ["worker-src", ["'self'", "blob:"]],
    ["manifest-src", ["'self'"]],
    ["media-src", ["'none'"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
    ["frame-ancestors", ["'none'"]],
  ];
  return directives.map(([name, values]) => `${name} ${values.join(" ")}`).join("; ");
}

/** Nonce de 128 bits en base64 (sin caracteres que haya que escapar en HTML). */
export function newNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}
