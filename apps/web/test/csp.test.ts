import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, newNonce } from "@/lib/security-headers";

/** P3.1: CSP completa con nonce por solicitud. */
const directive = (csp: string, name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `))?.split(" ").slice(1) ?? null;

describe("contentSecurityPolicy", () => {
  const csp = contentSecurityPolicy({ nonce: "abc123==", supabaseUrl: "https://xyz.supabase.co" });

  it("scripts solo con el nonce y strict-dynamic; sin unsafe-inline ni unsafe-eval en producción", () => {
    const scripts = directive(csp, "script-src")!;
    expect(scripts).toContain("'nonce-abc123=='");
    expect(scripts).toContain("'strict-dynamic'");
    expect(scripts).toContain("https://challenges.cloudflare.com");
    expect(scripts).not.toContain("'unsafe-inline'");
    expect(scripts).not.toContain("'unsafe-eval'");
  });

  it("estilos sin nonce (si no, el navegador ignoraría unsafe-inline y los atributos style de React fallarían)", () => {
    expect(directive(csp, "style-src")).toEqual(["'self'", "'unsafe-inline'"]);
  });

  it("Supabase en connect-src (https y wss) e img-src, solo el origen", () => {
    expect(directive(csp, "connect-src")).toEqual(["'self'", "https://xyz.supabase.co", "wss://xyz.supabase.co", "https://challenges.cloudflare.com"]);
    expect(directive(csp, "img-src")).toContain("https://xyz.supabase.co");
    const local = contentSecurityPolicy({ nonce: "n", supabaseUrl: "http://127.0.0.1:54321/" });
    expect(directive(local, "connect-src")).toEqual(["'self'", "http://127.0.0.1:54321", "ws://127.0.0.1:54321", "https://challenges.cloudflare.com"]);
  });

  it("una URL de Supabase inválida o de otro esquema no agrega nada", () => {
    for (const supabaseUrl of [undefined, "", "javascript:alert(1)", "no es url", "ftp://x.test"]) {
      const c = contentSecurityPolicy({ nonce: "n", supabaseUrl });
      expect(directive(c, "connect-src")).toEqual(["'self'", "https://challenges.cloudflare.com"]);
    }
  });

  it("bloquea objetos, base, formularios a otros sitios y el enmarcado", () => {
    expect(directive(csp, "object-src")).toEqual(["'none'"]);
    expect(directive(csp, "base-uri")).toEqual(["'self'"]);
    expect(directive(csp, "form-action")).toEqual(["'self'"]);
    expect(directive(csp, "frame-ancestors")).toEqual(["'none'"]);
    expect(directive(csp, "frame-src")).toEqual(["https://challenges.cloudflare.com"]);
  });

  it("en desarrollo agrega eval y el WebSocket de recarga", () => {
    const dev = contentSecurityPolicy({ nonce: "n", dev: true });
    expect(directive(dev, "script-src")).toContain("'unsafe-eval'");
    expect(directive(dev, "connect-src")).toContain("ws:");
  });
});

describe("newNonce", () => {
  it("128 bits en base64, distinto cada vez y sin caracteres que haya que escapar en HTML", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const n = newNonce();
      expect(n).toMatch(/^[A-Za-z0-9+/]{22}==$/);
      seen.add(n);
    }
    expect(seen.size).toBe(200);
  });
});
