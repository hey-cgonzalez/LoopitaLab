import type { NextConfig } from "next";
import { assertDevPagesSafe } from "./src/lib/dev-pages.ts";
import { securityHeaders } from "./src/lib/security-headers.ts";

// Falla el build y el arranque si las páginas `/dev/*` quedaran activas en el despliegue real (seguridad, MEDIO-2).
// `next build` corre con NODE_ENV=production; `next start` también.
assertDevPagesSafe();

/** Cabeceras de seguridad para todas las rutas (`lib/security-headers.ts`, compartidas con el `_headers` de vinext). */
const headers = securityHeaders();

const nextConfig: NextConfig = {
  // Las E2E con sesión (proyecto `sesion` de playwright.config.ts) construyen en otra carpeta: su build lleva la URL
  // de la Supabase local, y no debe pisar el `.next` de `pnpm build` ni el de las E2E sin sesión.
  ...(process.env.LOOPITA_NEXT_DIST_DIR ? { distDir: process.env.LOOPITA_NEXT_DIST_DIR } : {}),
  reactStrictMode: true,
  poweredByHeader: false,
  // Los paquetes del monorepo se publican como TypeScript sin compilar. `three` y `@react-three/fiber` no van aquí:
  // compilan y cargan sin eso (ADR 0010, enmienda V-5).
  transpilePackages: ["@loopitalab/follow", "@loopitalab/pattern-core", "@loopitalab/yarn-catalog", "@loopitalab/stitch-render", "@loopitalab/pattern-render", "@loopitalab/viewer-3d"],
  async headers() {
    return [{ source: "/:path*", headers }];
  },
};

export default nextConfig;
