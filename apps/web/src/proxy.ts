import type { NextRequest } from "next/server";
import { contentSecurityPolicy, newNonce } from "@/lib/security-headers";
import { updateSession } from "@/lib/supabase/proxy";

/**
 * Cada página lleva su CSP con un nonce nuevo (P3.1). La cabecera va también en la solicitud: Next y vinext leen de
 * ahí el nonce para ponerlo en sus scripts. Las páginas tienen que renderizarse por solicitud (el layout lee las
 * cabeceras): una página prerenderizada llevaría scripts sin el nonce y el navegador los bloquearía.
 */
export async function proxy(request: NextRequest) {
  const csp = contentSecurityPolicy({
    nonce: newNonce(),
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
    dev: process.env.NODE_ENV !== "production",
  });
  const response = await updateSession(request, { "content-security-policy": csp });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  // Todo menos archivos estáticos e imágenes.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
