/**
 * Valores del despliegue de producción en Cloudflare Workers (plan de despliegue, P1b). Una sola fuente para
 * `cloudflare.config.ts`, la entrada del Worker (`worker/index.ts`) y el script `deploy:prod`.
 *
 * Aquí solo hay valores PÚBLICOS. La clave secreta de Supabase (`SUPABASE_SECRET_KEY`) nunca va en el repositorio
 * ni en GitHub: es un secreto del Worker y lo carga la usuaria con `wrangler secret put` (ver docs/despliegue-publico.md).
 *
 * Sin dependencias y con sintaxis que Node ejecuta directo (solo tipos borrables), porque el script de despliegue
 * (`scripts/deploy-prod.ts`) lo importa sin pasar por Vite.
 */

/** Nombre del Worker de producción. El de la prueba de viabilidad (`loopitalab-prueba`) ya se borró. */
export const PRODUCTION_WORKER_NAME = "loopitalab";

/** Dominio canónico. `www` solo redirige aquí (`worker/index.ts`). */
export const APEX_HOST = "loopitalab.cl";
export const WWW_HOST = "www.loopitalab.cl";

/**
 * Dominios personalizados del Worker. Al desplegar, Cloudflare crea los registros DNS y el certificado de cada uno.
 * Agregar o quitar uno exige el permiso "Workers Routes: Edit" de la zona: el token de la CI no lo tiene, así que un
 * cambio aquí lo despliega la usuaria con su sesión (ver docs/despliegue-publico.md, P1b).
 */
export const PRODUCTION_DOMAINS = [APEX_HOST, WWW_HOST] as const;

/**
 * Variables públicas que vinext incrusta al construir (también en el bundle del navegador). Son públicas por diseño:
 * la seguridad la dan las políticas RLS y, en Turnstile, la clave secreta que vive solo en Supabase.
 */
export const PRODUCTION_PUBLIC_ENV = {
  NEXT_PUBLIC_SUPABASE_URL: "https://xsutqyhbvgxfdsfxhvnr.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_OJnj8-B8ZaQW5FAZwwT6Tg_1Dqj5kgS",
  NEXT_PUBLIC_SITE_URL: `https://${APEX_HOST}`,
  NEXT_PUBLIC_AUTH_PROVIDERS: "google",
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAGEkq8J5boVrtodE",
} as const;

/**
 * Tope de CPU por invocación, en ms (`limits.cpu_ms`, Workers Paid). Sin él, el tope es 30 s.
 *
 * Medido en P1a (docs/despliegue.md, `cpuTime` de `wrangler tail`): el peor caso fue 193 ms (carga completa de
 * `/proyectos/[id]/tejer` con un gráfico de 200 × 200), y `/disenos/[id]` llegó a 158 ms. 300 ms es ese máximo
 * por 1,5, redondeado: deja margen para la variación entre máquinas de Cloudflare y para muestras chicas (n = 7 en
 * la ruta más cara), y corta cualquier petición desbocada 100 veces antes que el tope por defecto.
 *
 * Si una ruta legítima lo supera, Cloudflare responde 1102 y el panel la marca `exceededCpu`. Primer candidato:
 * `/api/cuenta/exportar` de una cuenta con muchos datos (en P1a, 39 ms con datos de prueba). En ese caso se sube
 * este valor (no se quita), con la medición nueva en docs/despliegue.md.
 */
export const PRODUCTION_CPU_MS = 300;

/**
 * Cron Trigger que mantiene activo el proyecto gratuito de Supabase (se pausa tras 7 días sin uso). Corre a las
 * 09:17 UTC de los días impares del mes: nunca pasan más de 2 días entre dos corridas (del 29 o 30 al 1 hay 2 días
 * como máximo; del 31 al 1, uno). El minuto 17 evita la hora en punto, cuando se concentran los crons.
 */
export const KEEPALIVE_CRON = "17 9 */2 * *";

/** Endpoint de salud que llama el cron (`src/app/api/salud/route.ts`). */
export const HEALTH_PATH = "/api/salud";

/**
 * Variables de servidor que el build de producción fija de forma explícita, aunque estén vacías: vinext carga
 * `.env.local` en `process.env` al construir, pero nunca pisa una clave ya definida (`config/dotenv.js`). Así,
 * nada de `.env.local` (por ejemplo, la clave secreta real) entra al build. `deploy:prod` las define y
 * `cloudflare.config.ts` falla si el entorno del build no coincide.
 */
export const PRODUCTION_SERVER_ENV = {
  NODE_ENV: "production",
  LOOPITA_ENV: "production",
  // Vacías a propósito: la clave secreta va solo como secreto del Worker; las otras dos nunca en producción.
  SUPABASE_SECRET_KEY: "",
  LOOPITA_DEV_PAGES: "",
  LOOPITA_UPLOADS_ENABLED: "",
} as const;

/** Todas las variables que el build de producción debe tener definidas, con su valor exacto. */
export const PRODUCTION_BUILD_ENV: Readonly<Record<string, string>> = { ...PRODUCTION_PUBLIC_ENV, ...PRODUCTION_SERVER_ENV };

/**
 * Diferencias entre el entorno de un build y el de producción. Vacío = coincide. Solo devuelve nombres, nunca
 * valores (podrían ser secretos).
 */
export function productionBuildEnvMismatches(env: Record<string, string | undefined>): string[] {
  return Object.entries(PRODUCTION_BUILD_ENV)
    .filter(([key, expected]) => env[key] !== expected)
    .map(([key]) => key);
}
