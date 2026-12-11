import { afterEach, describe, expect, it, vi } from "vitest";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { siteUrl } from "@/lib/site";

/** P3.3: robots y sitemap solo con las rutas públicas, sobre la URL del sitio. */
afterEach(() => vi.unstubAllEnvs());

describe("siteUrl", () => {
  it("usa el origen de NEXT_PUBLIC_SITE_URL y cae en el dominio canónico si falta o no es http(s)", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://loopitalab.cl/");
    expect(siteUrl()).toBe("https://loopitalab.cl");
    for (const bad of ["", "javascript:alert(1)", "no es url"]) {
      vi.stubEnv("NEXT_PUBLIC_SITE_URL", bad);
      expect(siteUrl()).toBe("https://loopitalab.cl");
    }
  });
});

describe("robots y sitemap", () => {
  it("el sitemap trae solo la portada, privacidad y términos", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://loopitalab.cl");
    expect(sitemap().map((e) => e.url)).toEqual(["https://loopitalab.cl", "https://loopitalab.cl/privacidad", "https://loopitalab.cl/terminos"]);
  });

  it("robots cierra lo privado, el acceso, la API y desarrollo, y apunta al sitemap", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://loopitalab.cl");
    const r = robots();
    const rule = Array.isArray(r.rules) ? r.rules[0]! : r.rules;
    for (const p of ["/disenos", "/proyectos", "/lanas", "/cuenta", "/ingresar", "/auth", "/api", "/dev"]) expect(rule.disallow).toContain(p);
    expect(rule.disallow).not.toContain("/privacidad");
    expect(r.sitemap).toBe("https://loopitalab.cl/sitemap.xml");
  });
});
