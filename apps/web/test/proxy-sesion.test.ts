import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/*
 * Hallazgos 2 y 3 de la revisión de P3: el proxy reenvía a la página las cookies de sesión refrescadas y la CSP con el
 * nonce (pisando cualquier CSP que mande el cliente), y aplica las cabeceras de caché que entrega `@supabase/ssr` en
 * la respuesta y en la redirección.
 */
type SetAll = (c: Array<{ name: string; value: string; options: Record<string, unknown> }>, h?: Record<string, string>) => void;
const state: { user: { id: string } | null; refresh: boolean } = { user: { id: "u" }, refresh: true };

vi.mock("@/lib/env", () => ({ supabaseEnv: () => ({ url: "https://xyz.supabase.co", key: "k" }) }));
vi.mock("@supabase/ssr", () => ({
  createServerClient: (_u: string, _k: string, opts: { cookies: { setAll: SetAll } }) => ({
    auth: {
      getUser: async () => {
        if (state.refresh) {
          opts.cookies.setAll([{ name: "sb-xyz-auth-token", value: "NUEVO", options: { path: "/", httpOnly: false } }], {
            "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0",
            Expires: "0",
            Pragma: "no-cache",
          });
        }
        return { data: { user: state.user } };
      },
    },
  }),
}));

const { updateSession } = await import("@/lib/supabase/proxy");
const { proxy } = await import("@/proxy");

/** Cabecera que la página recibe: Next la codifica como `x-middleware-request-<nombre>`. */
const forwarded = (res: Response, name: string) => res.headers.get(`x-middleware-request-${name}`);

beforeEach(() => {
  state.user = { id: "u" };
  state.refresh = true;
});

describe("updateSession", () => {
  it("la página recibe la cookie refrescada (no la vieja) y las cabeceras del proxy", async () => {
    const req = new NextRequest("https://loopitalab.cl/disenos", { headers: { cookie: "sb-xyz-auth-token=VIEJO; otra=1" } });
    const res = await updateSession(req, { "content-security-policy": "script-src 'nonce-A'" });
    expect(forwarded(res, "cookie")).toContain("sb-xyz-auth-token=NUEVO");
    expect(forwarded(res, "cookie")).not.toContain("VIEJO");
    expect(forwarded(res, "cookie")).toContain("otra=1");
    expect(forwarded(res, "content-security-policy")).toBe("script-src 'nonce-A'");
    expect(res.headers.get("set-cookie")).toContain("sb-xyz-auth-token=NUEVO");
    expect(res.headers.get("cache-control")).toContain("no-store");
  });

  it("la redirección a ingresar conserva la cookie y el no-store", async () => {
    state.user = null;
    const res = await updateSession(new NextRequest("https://loopitalab.cl/cuenta"));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://loopitalab.cl/ingresar?next=%2Fcuenta");
    expect(res.headers.get("set-cookie")).toContain("sb-xyz-auth-token=NUEVO");
    expect(res.headers.get("cache-control")).toContain("no-store");
  });
});

describe("proxy", () => {
  it("una CSP o un nonce enviados por el cliente no llegan a la página: manda la del proxy, con nonce nuevo", async () => {
    state.refresh = false;
    const req = new NextRequest("https://loopitalab.cl/", { headers: { "content-security-policy": "script-src 'nonce-DEL-CLIENTE' 'unsafe-inline'" } });
    const res = await proxy(req);
    const page = forwarded(res, "content-security-policy")!;
    expect(page).not.toContain("DEL-CLIENTE");
    expect(page).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(page).toBe(res.headers.get("content-security-policy"));
    expect(/'nonce-([^']+)'/.exec(page)?.[1]).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });

  it("la redirección también lleva la CSP", async () => {
    state.user = null;
    const res = await proxy(new NextRequest("https://loopitalab.cl/proyectos"));
    expect(res.status).toBe(307);
    expect(res.headers.get("content-security-policy")).toContain("'strict-dynamic'");
  });
});
