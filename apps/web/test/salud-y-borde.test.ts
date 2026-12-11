import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `/api/salud` (P1b.6, P3.4) y la lógica del borde del Worker (`cloudflare/edge.ts`): redirección de `www` y la
 * petición del Cron Trigger. También las constantes de producción (`cloudflare/production.ts`).
 */

const calls = { createClient: [] as unknown[][], rpc: [] as unknown[][], signals: [] as unknown[] };
const rpcResult = { value: { data: [] as unknown, error: null as { code?: string; message: string } | null } };
const rpcThrows = { value: false };

vi.mock("@supabase/supabase-js", () => ({
  createClient: (...args: unknown[]) => {
    calls.createClient.push(args);
    return {
      rpc: (...rpcArgs: unknown[]) => {
        calls.rpc.push(rpcArgs);
        if (rpcThrows.value) throw new Error("red caída, detalle interno");
        return {
          abortSignal: (signal: unknown) => {
            calls.signals.push(signal);
            return Promise.resolve(rpcResult.value);
          },
        };
      },
    };
  },
}));

const { GET } = await import("@/app/api/salud/route");
const { canonicalHostRedirect, healthCheckRequest } = await import("../cloudflare/edge.ts");
const production = await import("../cloudflare/production.ts");

const errors = { calls: [] as unknown[][] };

beforeEach(() => {
  calls.createClient = [];
  calls.rpc = [];
  calls.signals = [];
  rpcResult.value = { data: [], error: null };
  rpcThrows.value = false;
  errors.calls = [];
  vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void errors.calls.push(a));
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://ejemplo.supabase.co");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "sb_publishable_prueba");
  vi.stubEnv("SUPABASE_SECRET_KEY", "sb_secret_no_debe_usarse");
});

describe("GET /api/salud", () => {
  it("lee con la clave publicable, sin sesión, el UUID nulo y con tope de tiempo", async () => {
    const r = await GET();
    expect(r.status).toBe(200);
    expect(calls.createClient).toHaveLength(1);
    const [url, key, options] = calls.createClient[0]!;
    expect(url).toBe("https://ejemplo.supabase.co");
    expect(key).toBe("sb_publishable_prueba");
    expect(options).toMatchObject({ auth: { persistSession: false, autoRefreshToken: false } });
    expect(calls.rpc).toEqual([["get_shared_pattern", { p_pattern_id: "00000000-0000-0000-0000-000000000000" }]]);
    expect(calls.signals[0]).toBeInstanceOf(AbortSignal);
  });

  it("nunca usa la clave secreta", async () => {
    await GET();
    expect(JSON.stringify(calls.createClient)).not.toContain("sb_secret_");
  });

  it("respuesta constante y sin caché, con o sin error de la base", async () => {
    const bodies: string[] = [];
    for (const setup of [
      () => {},
      () => void (rpcResult.value = { data: null, error: { code: "PGRST202", message: "función no encontrada" } }),
      () => void (rpcThrows.value = true),
      () => vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", ""),
    ]) {
      setup();
      const r = await GET();
      expect(r.status).toBe(200);
      expect(r.headers.get("cache-control")).toBe("no-store");
      expect(r.headers.get("content-type")).toBe("text/plain; charset=utf-8");
      bodies.push(await r.text());
      rpcThrows.value = false;
      rpcResult.value = { data: [], error: null };
    }
    expect(new Set(bodies)).toEqual(new Set(["ok\n"]));
  });

  it("el registro de un fallo no lleva el mensaje de la base ni el de la excepción", async () => {
    rpcResult.value = { data: null, error: { code: "42501", message: "permission denied for table patterns" } };
    await GET();
    rpcThrows.value = true;
    await GET();
    const logged = JSON.stringify(errors.calls);
    expect(logged).toContain("42501");
    expect(logged).not.toContain("permission denied");
    expect(logged).not.toContain("detalle interno");
  });
});

describe("canonicalHostRedirect", () => {
  it("www redirige al apex con 301, misma ruta y consulta, y cabeceras de seguridad", () => {
    const r = canonicalHostRedirect(new Request("https://www.loopitalab.cl/disenos/abc?x=1&y=2"));
    expect(r).not.toBeNull();
    expect(r!.status).toBe(301);
    expect(r!.headers.get("location")).toBe("https://loopitalab.cl/disenos/abc?x=1&y=2");
    expect(r!.headers.get("strict-transport-security")).toContain("max-age=");
    expect(r!.headers.get("x-frame-options")).toBe("DENY");
    expect(r!.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  });

  it("también un POST a www (sin cuerpo en la respuesta)", async () => {
    const r = canonicalHostRedirect(new Request("https://www.loopitalab.cl/", { method: "POST", body: "x" }));
    expect(r!.status).toBe(301);
    expect(await r!.text()).toBe("");
  });

  it.each(["https://loopitalab.cl/", "http://127.0.0.1:3100/dev/estudio", "https://wwwloopitalab.cl/", "https://www.loopitalab.cl.evil.test/"])(
    "%s sigue a la aplicación",
    (url) => {
      expect(canonicalHostRedirect(new Request(url))).toBeNull();
    },
  );

  it("el destino siempre es el apex, aunque la ruta parezca un host", () => {
    const r = canonicalHostRedirect(new Request("https://www.loopitalab.cl//evil.test/x"));
    expect(new URL(r!.headers.get("location")!).hostname).toBe("loopitalab.cl");
  });
});

describe("healthCheckRequest", () => {
  it("GET a /api/salud del apex, sin cookies ni credenciales", () => {
    const r = healthCheckRequest();
    expect(r.method).toBe("GET");
    expect(r.url).toBe("https://loopitalab.cl/api/salud");
    expect(r.headers.get("cookie")).toBeNull();
    expect(r.headers.get("authorization")).toBeNull();
  });
});

describe("constantes de producción", () => {
  it("solo valores públicos: ninguna clave secreta", () => {
    expect(JSON.stringify(production.PRODUCTION_PUBLIC_ENV)).not.toMatch(/sb_secret_/);
    expect(production.PRODUCTION_SERVER_ENV.SUPABASE_SECRET_KEY).toBe("");
    expect(production.PRODUCTION_PUBLIC_ENV.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).toMatch(/^sb_publishable_/);
    expect(production.PRODUCTION_PUBLIC_ENV.NEXT_PUBLIC_SITE_URL).toBe("https://loopitalab.cl");
  });

  it("productionBuildEnvMismatches: exige cada variable con su valor exacto y solo devuelve nombres", () => {
    expect(production.productionBuildEnvMismatches({ ...production.PRODUCTION_BUILD_ENV })).toEqual([]);
    const conClave = { ...production.PRODUCTION_BUILD_ENV, SUPABASE_SECRET_KEY: "sb_secret_real" };
    expect(production.productionBuildEnvMismatches(conClave)).toEqual(["SUPABASE_SECRET_KEY"]);
    const sinDefinir: Record<string, string | undefined> = { ...production.PRODUCTION_BUILD_ENV, LOOPITA_UPLOADS_ENABLED: undefined };
    expect(production.productionBuildEnvMismatches(sinDefinir)).toEqual(["LOOPITA_UPLOADS_ENABLED"]);
    const local = { ...production.PRODUCTION_BUILD_ENV, NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321", LOOPITA_DEV_PAGES: "1" };
    expect(production.productionBuildEnvMismatches(local).sort()).toEqual(["LOOPITA_DEV_PAGES", "NEXT_PUBLIC_SUPABASE_URL"]);
    expect(JSON.stringify(production.productionBuildEnvMismatches(conClave))).not.toContain("sb_secret_real");
  });

  it("cron: cada 2 días como máximo y tope de CPU con margen sobre el p99 medido en P1a (193 ms)", () => {
    expect(production.KEEPALIVE_CRON).toMatch(/^\d+ \d+ \*\/2 \* \*$/);
    expect(production.PRODUCTION_CPU_MS).toBeGreaterThanOrEqual(1.5 * 193);
    expect(production.PRODUCTION_CPU_MS).toBeLessThan(30_000);
  });
});
