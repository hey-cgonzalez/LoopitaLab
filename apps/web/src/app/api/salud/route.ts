import { createClient } from "@supabase/supabase-js";
import { supabaseEnv } from "@/lib/env";

/**
 * Endpoint de salud (plan de despliegue, P1b.6 y P3.4). Lo llama el Cron Trigger del Worker cada 2 días para que el
 * proyecto gratuito de Supabase no se pause por inactividad.
 *
 * - Respuesta constante: siempre 200 `ok`. No refleja el estado de Supabase ni sus errores, para no dar a nadie un
 *   oráculo de la base.
 * - Una lectura mínima con la clave PUBLICABLE (rol `anon`), sin sesión ni cookies: `get_shared_pattern` con el UUID
 *   nulo, que ningún diseño tiene (`gen_random_uuid` genera UUID v4). Llega a Postgres pero no devuelve datos.
 * - Nunca usa la clave secreta.
 * - Va dentro de la regla de límite de peticiones de Cloudflare (P1b.7).
 */

export const dynamic = "force-dynamic";

const NIL_UUID = "00000000-0000-0000-0000-000000000000";
/** Tope de espera de la lectura: el cron no debe quedar colgado si Supabase no responde. */
const TIMEOUT_MS = 5_000;

export async function GET(): Promise<Response> {
  await touchDatabase();
  return new Response("ok\n", {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

/** La lectura mínima. Nunca lanza: un fallo solo queda en el registro del Worker, sin detalles de la base. */
async function touchDatabase(): Promise<void> {
  try {
    const { url, key } = supabaseEnv();
    const supabase = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { error } = await supabase
      .rpc("get_shared_pattern", { p_pattern_id: NIL_UUID })
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS));
    if (error) console.error("salud: la lectura mínima falló", error.code ?? "sin código");
  } catch {
    console.error("salud: la lectura mínima no se pudo hacer");
  }
}
