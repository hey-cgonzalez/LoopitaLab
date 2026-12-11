import type { MetadataRoute } from "next";
import { PUBLIC_ROUTES, siteUrl } from "@/lib/site";

/** P3.3: solo las rutas públicas (portada, privacidad y términos). */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return PUBLIC_ROUTES.map((path) => ({ url: `${base}${path === "/" ? "" : path}`, changeFrequency: "monthly" as const, priority: path === "/" ? 1 : 0.3 }));
}
