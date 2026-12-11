/** Dominio canónico. Es el valor por defecto: nunca un valor local, que `deploy:prod` rechaza si aparece en el bundle. */
export const CANONICAL_SITE_URL = "https://loopitalab.cl";

/**
 * URL pública del sitio para metadatos, `robots` y `sitemap`. Es `NEXT_PUBLIC_SITE_URL` (fijada en el build) y, si
 * falta o no es una URL http(s), el dominio canónico.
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
  return CANONICAL_SITE_URL;
}

/** Rutas públicas que se indexan (P3.3). Lo demás es privado, de acceso o de desarrollo. */
export const PUBLIC_ROUTES = ["/", "/privacidad", "/terminos"] as const;

/** Prefijos que los buscadores no deben recorrer: con sesión, de acceso, de la API y de desarrollo. */
export const DISALLOWED_PREFIXES = ["/disenos", "/proyectos", "/lanas", "/cuenta", "/ingresar", "/registro", "/recuperar", "/nueva-clave", "/auth", "/api", "/dev"] as const;
