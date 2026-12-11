/**
 * URL pública del sitio para metadatos, `robots` y `sitemap`. En producción es `NEXT_PUBLIC_SITE_URL`
 * (https://loopitalab.cl, fijada en el build); en local cae en localhost.
 */
export function siteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL;
  try {
    if (raw) {
      const u = new URL(raw);
      if (u.protocol === "https:" || u.protocol === "http:") return u.origin;
    }
  } catch {
    // Valor inválido: se usa el de local.
  }
  return "http://localhost:3000";
}

/** Rutas públicas que se indexan (P3.3). Lo demás es privado, de acceso o de desarrollo. */
export const PUBLIC_ROUTES = ["/", "/privacidad", "/terminos"] as const;

/** Prefijos que los buscadores no deben recorrer: con sesión, de acceso, de la API y de desarrollo. */
export const DISALLOWED_PREFIXES = ["/disenos", "/proyectos", "/lanas", "/cuenta", "/ingresar", "/registro", "/recuperar", "/nueva-clave", "/auth", "/api", "/dev"] as const;
