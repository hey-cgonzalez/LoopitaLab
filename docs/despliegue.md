# Despliegue: prueba de viabilidad en Cloudflare Workers (fase P1a)

Fecha: 2026-11-17. Plan: `docs/despliegue-publico.md` (decisión D1, fase P1a). Rama `despliegue/p1a`.

## Resultado de la puerta

> **Decisión posterior (2026-11-17):** la usuaria eligió Workers Paid (USD 5 al mes) con límite de gasto. La fase P1b está preparada en el repositorio: ver `docs/despliegue-publico.md`, D1 y P1b. `apps/web/cloudflare.config.ts` ya no describe el Worker `loopitalab-prueba` de esta prueba; ahora tiene dos modos, `loopitalab` (producción) y `loopitalab-local` (E2E sobre workerd).

**No pasa.** La puerta de seguridad (T17-M2) pasa entera, pero el criterio de CPU (**p99 < 10 ms por petición**, límite duro de Workers Free) falla en todas las rutas pesadas y también en páginas livianas. No se avanza a P1b con Workers Free y vinext tal como está la aplicación. Ver [Propuesta](#propuesta).

| Comprobación | Resultado |
|---|---|
| La app corre en workerd (vinext) | Sí. Todas las E2E pasan sobre `start:vinext` (ver abajo) |
| CPU p99 < 10 ms en las rutas pesadas | **No**: entre 39 y 193 ms |
| Las cinco condiciones de seguridad | Sí, las cinco |
| `/dev/*` responde 404 con `LOOPITA_ENV=production` | Sí (seis rutas) |

## Versiones fijadas

Todas exactas y publicadas antes del 2026-11-03, es decir, hace más de dos semanas al momento de la prueba.

| Paquete | Versión | Por qué |
|---|---|---|
| `vinext` | 1.4.2 | Reimplementación de Next.js sobre Vite (D1) |
| `@vinext/cloudflare` | 1.3.2 | CLI de despliegue de vinext (`deploy:vinext`) |
| `react-server-dom-webpack` | 19.3.1 | Par de React 19.3.1 que pide vinext |
| `vite` | 8.3.5 | La misma que ya usa Vitest (no se duplica) |
| `@vitejs/plugin-react` | 6.2.1 | Par de vinext |
| `@vitejs/plugin-rsc` | 0.5.38 | RSC en Vite; vinext lo registra solo |
| `@cloudflare/vite-plugin` | 2.0.0-beta.v.10 | Ejecuta el build en workerd; v2 es la que exige `vinext init` |
| `cf` | 1.0.0-beta.27 | CLI de Cloudflare y `cf/config` (`cloudflare.config.ts`) |

Todas son dependencias de build. Ninguna cambia `next dev`, `next build` ni la CI.

## Qué se agregó

- `apps/web/vite.config.ts`: vinext con el plugin de Cloudflare. Tiene dos ajustes manuales:
  - un alias de `sharp` a `apps/web/cloudflare/sharp-unavailable.ts`, porque Workers no carga módulos nativos y `sharp` solo lo usa `/api/subidas`, que en el Worker responde siempre 404;
  - un plugin que escribe el archivo `_headers` de los activos estáticos.
- `apps/web/cloudflare.config.ts`: el Worker `loopitalab-prueba`. Lleva una fecha de compatibilidad fija (`2026-11-01`), `nodejs_compat`, `observability` con `redactQueryString` y estos bindings:
  - el secreto `SUPABASE_SECRET_KEY`;
  - `NODE_ENV=production`, `LOOPITA_ENV` y `LOOPITA_DEV_PAGES`, que se fijan al construir.
  - `LOOPITA_UPLOADS_ENABLED` no se declara.
- `apps/web/src/lib/security-headers.ts`: las cabeceras de seguridad, ahora en un solo lugar. Las usan `next.config.ts` y el `_headers` de vinext.
- Scripts `dev:vinext`, `build:vinext` y `start:vinext` en `apps/web/package.json`. En P1b, `deploy:vinext` se reemplazó por `deploy:prod` y `deploy:prod:dry-run`: `vinext-cloudflare deploy` construía con lo que hubiera en `.env.local`.
- `.gitignore`: `/dist/`, `.vinext/` y `.cloudflare/`.
- `playwright.config.ts`: con `E2E_SERVER=vinext`, las mismas E2E corren contra `build:vinext` + `vite preview` (workerd). Sin la variable, todo sigue como antes.

## Qué falló en workerd y cómo se corrigió

1. **`/dev/*` quedaba abierto en el Worker.** En workerd, `process.env` solo trae los bindings declarados, y `NODE_ENV` no estaba. Así, `devPagesEnabled()` veía `NODE_ENV !== "production"` y abría las páginas.
   - Corrección: `NODE_ENV: bindings.text("production")` en `cloudflare.config.ts`.
   - Verificado en el Worker: las seis rutas `/dev/*` responden 404.
2. **Los activos estáticos salían sin las cabeceras de seguridad.** Cloudflare sirve `/_next/static/*` sin pasar por el Worker (`runWorkerFirst`), así que `headers()` de `next.config.ts` no llega ahí.
   - Corrección: un `_headers` generado desde `security-headers.ts`, que repite la regla de caché inmutable que vinext deja de escribir cuando existe un `_headers` propio.
3. **`sharp` es un módulo nativo** y no carga en workerd. Corrección: el alias a un sustituto que lanza un error.
4. **La fecha de compatibilidad del día** (la que pone `vinext init`) no la soporta el workerd local. Corrección: la fecha fija `2026-11-01`.
5. **E2E inestables por la hidratación.** Con vinext, los componentes de cliente llegan por `import()` dinámico, que no retrasa el evento `load`. Las pruebas tocaban o escribían antes de que React hidratara: el clic se perdía, o el formulario se enviaba de forma nativa y recargaba la página.
   - Esto es un problema de las pruebas, no de la aplicación.
   - Corrección: con `E2E_SERVER=vinext`, los fixtures esperan `window.__NEXT_HYDRATED` (vinext lo marca siempre) después de cada `goto` y `reload`. Con `next start` no cambia nada: Next solo marca esa variable en su modo de pruebas interno. Además, `openStudio`, `caretToEnd` y `openNewDesign` esperan la fibra de React con cualquiera de los dos servidores (`e2e/support/hidratacion.ts`).

### E2E sobre workerd (`start:vinext` en local)

| Tanda | Resultado |
|---|---|
| Escritorio, móvil y webgl | 110 de 112 en paralelo. Las 2 restantes pasan solas: una es la de `latencia-visor` fixture A, que con `next start` también falla en paralelo en este equipo (p95 de 802 ms) y a solas da 21,7 ms |
| Latencia (estudio, 4 escenarios) | 4 de 4 |
| Con sesión (Supabase local) | 60 de 63 en paralelo. Las 3 restantes pasan con un trabajador, como en la CI. Son carreras entre pruebas que comparten cuenta: el dialecto UK de «dani», el cierre de sesión de «cata» y el tope de 2 s del autoguardado bajo carga |

Línea base con `next start` y los mismos proyectos: 115 de 116 (solo falla la misma de `latencia-visor`). También pasan `typecheck`, `typecheck:test`, `typecheck:e2e`, `tsc` de la raíz, Vitest (1075 de 1075) y `next build`.

## Despliegue de prueba

- **Worker:** `loopitalab-prueba` en `*.workers.dev`, desplegado con `wrangler` a partir de la salida de `build:vinext`. `cf` no tenía sesión.
- **Tamaño:** 962 KiB comprimido (el tope del plan gratuito es 3 MB). Arranque: 16 ms.
- **Supabase:** la local, expuesta con un túnel rápido de Cloudflare, con la clave secreta **local** como secreto del Worker. Nunca se usó el proyecto real.
- **Build:** con `LOOPITA_ENV=production` (T17-B7).
- **Al terminar** se borró el Worker (responde 404), se cerró el túnel y se detuvo Supabase.

### CPU por ruta (ms, `cpuTime` de `wrangler tail`)

Escenario: un diseño de colorwork de 200 × 200 casillas (40.000) con repeticiones 2 × 2, y el amigurumi de referencia del ADR 0010 (14 piezas, 4.036 puntos).

`wrangler tail` muestrea: con tráfico seguido capturó entre el 40 % y el 60 % de las invocaciones. Las cifras son de esa muestra. El token de `wrangler` no tiene permiso de analítica, así que no se pudo leer el panel de métricas.

| Ruta | n | p50 | p99 (máx.) | > 10 ms |
|---|---|---|---|---|
| `GET /disenos/[id]`, diseño grande | 6 | 54 | 130 (otras fases, hasta 158) | 6 de 6 |
| `POST /disenos/[id]`: acciones `getKnitPreview` y `startProjectFromDesign` | 24 | 68 | 94 | 24 de 24 |
| `GET /proyectos/[id]/tejer`, carga completa | 7 | 126 | 193 | 7 de 7 |
| `GET /proyectos/[id]/tejer`, RSC al entrar desde el estudio | 12 | 64 | 99 | 12 de 12 |
| `GET /disenos/[id]`, estudio amigurumi | 3 | 80 | 82 | 3 de 3 |
| `GET /api/cuenta/exportar` | 6 | 15 | 39 | 4 de 6 |
| `GET /` (portada, sin sesión) | 23 | 15 | 30 | 22 de 23 |
| Prefetch RSC de `/disenos`, `/lanas`, `/cuenta` y `/proyectos` con sesión | ~150 | 17 a 22 | 23 a 86 | casi todos |
| Prefetch RSC de `/privacidad` y `/terminos` | ~70 | 7 a 9 | 22 a 114 | ~20 % |

Todas las invocaciones terminaron con `outcome: ok`: en esta prueba Cloudflare toleró los excesos. El plan advierte que el exceso sostenido termina la petición con el error 1102.

### Lectura de las cifras

- **El costo no es solo del motor.** En Node, validar el documento de 200 × 200 en caliente toma unos 3,6 ms. Pero incluso páginas sin trabajo de dominio, como la portada o el prefetch de `/lanas`, gastan 15 a 20 ms. La base fija de vinext en workerd (proxy con `getUser`, RSC y SSR en el mismo isolate, y carga diferida de módulos) ya supera el presupuesto.
- **Los prefetches pesan doble.** Cada página abre de 5 a 6 prefetches RSC, uno por enlace visible. Cada uno es una invocación del Worker: cuenta para las 100.000 peticiones diarias y gasta entre 7 y 20 ms de CPU.

## Puerta de seguridad (T17-M2), en el Worker de prueba

| # | Condición | Resultado |
|---|---|---|
| 1 | Server Action con `Origin` ajeno | **Pasa**. `https://atacante.example` recibe 403 `Forbidden`, `Origin: null` recibe 403 y el origen propio recibe 200 (acción `listUserYarns` con sesión). vinext compara `Origin` con `Host`, igual que Next |
| 2 | Rutas protegidas sin sesión | **Pasa**. `/disenos`, `/disenos/nuevo`, `/proyectos`, `/proyectos/[id]/tejer`, `/lanas`, `/cuenta` y `/nueva-clave` responden 307 a `/ingresar?next=…`, con el cuerpo vacío. `/api/cuenta/exportar` responde 401 |
| 3 | Clave secreta fuera del bundle | **Pasa**. Se revisaron 82 archivos servidos (todos los activos más el HTML de siete páginas, con y sin sesión) y el valor de la clave no aparece en ninguno. Tampoco aparece en ninguna parte de la salida del build. Lo único que coincide es el literal del prefijo `sb_secret_` dentro de `supabase-js`, que es la validación del formato de la clave |
| 4 | Cabeceras en 200, 404, redirección y estáticos | **Pasa**. CSP `frame-ancestors`, HSTS, `X-Frame-Options`, `nosniff`, `Referrer-Policy` y `Permissions-Policy` están en `/` (200), `/no-existe` (404), `/disenos` (307), `/dev/estudio` (404), JS, CSS, fuentes e `icon.svg`. En los estáticos fue necesaria la corrección 2 |
| 5 | `Cache-Control: private, no-store` con sesión | **Pasa**. `/disenos`, `/disenos/nuevo`, `/proyectos`, `/lanas`, `/cuenta` y sus RSC responden `private, no-cache, no-store, max-age=0, must-revalidate`. Las respuestas de las acciones llevan `no-cache, no-store, max-age=0, must-revalidate`, igual que en Next |

Observaciones para P3, que no son de vinext:

- La cookie de sesión de `@supabase/ssr` sale **sin `Secure`** también en HTTPS.
- `vinext-client-entry-manifest.json` se publica como activo, aunque no contiene datos sensibles.
- En local, el plugin de Cloudflare toma los secretos declarados de `.env` y `.env.local` si no vienen en el entorno del proceso. `playwright.config.ts` siempre pasa `SUPABASE_SECRET_KEY` (vacía o local).
  - Si alguien corre `start:vinext` a mano en un equipo cuyo `.env.local` tenga la clave real, el workerd local la cargaría, igual que haría `next start`.
  - **El build de despliegue debe correr con todas las variables definidas en el entorno**, como lo hace la CI.

## Propuesta

Con el límite de 10 ms de CPU, aligerar no basta: la portada sin sesión ya promedia 15 ms. Para entrar en el presupuesto habría que reescribir la forma de servir la aplicación, no solo sus rutas pesadas.

Hay dos opciones, en orden de recomendación:

1. **Volver a decidir el hosting (D1).**
   - **Vercel Hobby** ejecuta `next build` tal cual, sin límite de 10 ms y sin vinext. Su condición es el uso no comercial, aceptable mientras dure la beta.
   - **Workers Paid** (5 USD al mes, hasta 30 s de CPU) mantendría todo lo de esta fase, pero rompe la restricción de «solo planes gratuitos». Lo decide la usuaria.
2. **Aligerar el servidor y mantener Workers Free.** Es un cambio de arquitectura. Habría que:
   - servir el estudio, «Tejiendo» y la lista como páginas estáticas con los datos leídos desde el navegador (Supabase con RLS);
   - dejar en el servidor solo la reválida mínima de las acciones;
   - desactivar los prefetches de `<Link>` (`prefetch={false}`).
   
   Aun así, la base de unos 15 ms de vinext por página dinámica sugiere que no alcanzaría sin abandonar el render en servidor. No se recomienda con vinext en beta.

Lo hecho en esta fase sigue sirviendo si se elige Workers Paid. Si se elige Vercel, se puede quitar con un solo revert: `vite.config.ts`, `cloudflare.config.ts`, `cloudflare/` y las dependencias. Las mejoras de las pruebas (espera de hidratación) y `security-headers.ts` valen para cualquier hosting.

## Levantar en local (sin cambios para el desarrollo normal)

```
nvm use
pnpm install
cp apps/web/.env.example apps/web/.env.local   # completar con un proyecto de desarrollo, nunca el real
pnpm dev
```

Para probar el build de Workers en local (workerd), desde `apps/web` y con las variables en el entorno: `pnpm build:vinext && pnpm start:vinext`. Para las E2E sobre workerd: `E2E_SERVER=vinext pnpm e2e` (y `E2E_SUPABASE=1` para las de sesión, ver `apps/web/e2e/README.md`).
