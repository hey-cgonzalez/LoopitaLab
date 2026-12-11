import type { MetadataRoute } from "next";
import { DISALLOWED_PREFIXES, siteUrl } from "@/lib/site";

/** P3.3: solo las rutas públicas; nada con sesión, de acceso, de la API ni de desarrollo. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: DISALLOWED_PREFIXES.map((p) => `${p}`) }],
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
