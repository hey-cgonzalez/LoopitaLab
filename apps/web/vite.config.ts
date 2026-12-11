import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import vinext from "vinext";
import { defineConfig, type Plugin } from "vite";
import { securityHeaders } from "./src/lib/security-headers.ts";

/**
 * Build de vinext para Cloudflare Workers (plan de despliegue, P1a). `next dev`, `next build` y la CI no lo usan.
 * Generado por `vinext init --platform=cloudflare --cdn-cache=none --data-cache=none --image-optimization=none
 * --no-prerender` y ajustado a mano (alias de `sharp` y `_headers`).
 */

/**
 * `_headers` de los activos estáticos. Cloudflare sirve `/_next/static/*` sin pasar por el Worker
 * (`runWorkerFirst` en cloudflare.config.ts), así que ahí no llegan las cabeceras de `next.config.ts`: van en este
 * archivo (puerta T17-M2.4). Al existir un `_headers` propio, vinext no escribe el suyo, por eso se repite aquí su
 * regla de caché inmutable para los archivos con hash.
 */
function staticAssetHeaders(): Plugin {
  const lines = (headers: { key: string; value: string }[]) => headers.map(({ key, value }) => `  ${key}: ${value}`);
  const security = securityHeaders({ NODE_ENV: "production" });
  const body = [
    "# Generado por vite.config.ts (staticAssetHeaders). Solo aplica a los activos que Cloudflare sirve sin el Worker.",
    "/*",
    ...lines(security),
    "/_next/static/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "",
  ].join("\n");
  return {
    name: "loopitalab:static-asset-headers",
    applyToEnvironment: (environment) => environment.name === "client",
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "_headers", source: body });
    },
  };
}

export default defineConfig({
  resolve: {
    // `sharp` es un módulo nativo: no carga en workerd (ver cloudflare/sharp-unavailable.ts).
    alias: { sharp: fileURLToPath(new URL("./cloudflare/sharp-unavailable.ts", import.meta.url)) },
  },
  plugins: [
    vinext(),
    cloudflare({
      viteEnvironment: {
        name: "rsc",
        childEnvironments: ["ssr"],
      },
    }),
    staticAssetHeaders(),
  ],
});
