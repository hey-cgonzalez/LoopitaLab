# Plan: dejar LoopitaLab público en loopitalab.cl

Estado: **propuesto** (2026-11-11), **D1 cambiada el 2026-11-17** tras la prueba P1a. Ejecutan agentes con Fable 5.1 bajo el protocolo de orquestación; la usuaria hace los pasos marcados **(usuaria)**. Restricción: planes gratuitos salvo **Workers Paid (USD 5 al mes)**, decidido por la usuaria el 2026-11-17; ningún otro paso contrata un plan pago.

## Objetivo

Que `https://loopitalab.cl` sirva la aplicación real (cuentas, diseños, proyectos, lanas) con la seguridad mínima para una beta con tejedoras externas (T1b/T1c de la fase 3), con un costo fijo de USD 5 al mes (Workers Paid) y un límite de gasto que bloquea en vez de cobrar más. Hasta el 2026-12-23 el sitio estuvo privado detrás de Cloudflare Access (D5). Ese día la usuaria decidió abrirlo como beta **antes** de cerrar la revisión legal (P4), con el aviso de beta a la vista (portada, acceso, registro, páginas legales y barra con sesión).

## Decisiones (aprobadas por la usuaria el 2026-11-11)

| # | Decisión | Elegido | Motivo y condiciones |
|---|---|---|---|
| D1 | Hosting de la web | **Cloudflare Workers Paid (USD 5 al mes), con vinext**, límite de gasto de Workers en USD 0,01, alertas y `limits.cpu_ms` (cambiada el 2026-11-17) | Antes: Workers Free. **La prueba P1a no pasó con el plan gratuito** (`docs/despliegue.md`): el p50 de CPU va de 15 a 126 ms por petición contra un límite de 10 ms, y hasta la portada sin sesión promedia 15 ms (la base de vinext en workerd), así que aligerar rutas no alcanzaba. La puerta de seguridad T17-M2 sí pasó entera. Workers Paid sube el tope a 30 s por petición (configurable) y conserva todo lo hecho en P1a; Vercel Hobby quedó descartado. Condiciones: (1) **límite de gasto** de Workers en USD 0,01 (Billing > Spend Management, ya configurado por la usuaria): pasado lo incluido en el plan, Cloudflare **bloquea** los Workers (error 1103) en vez de cobrar más; (2) **alerta por correo** de gasto (aviso sin bloquear); (3) **`limits.cpu_ms = 300`** en el Worker (`cloudflare/production.ts`), que corta cualquier petición desbocada mucho antes del tope de 30 s. Sin cláusula de uso no comercial; misma cuenta que el DNS, Turnstile y Access. vinext sigue **en beta** (ver Riesgos). |
| D2 | DNS de loopitalab.cl | **Cloudflare**, cambiando los servidores de nombre en NIC Chile | DNS con DNSSEC, registros de correo (SPF/DKIM/DMARC), y el dominio queda en la misma cuenta que el Worker. |
| D3 | Correo transaccional (confirmación, recuperación de contraseña) | **Resend, plan gratuito** (3.000 correos/mes, 100/día, un dominio) como SMTP de Supabase Auth | El SMTP integrado de Supabase permite ~2 correos por hora y es solo para pruebas: con él, la beta falla al segundo registro. |
| D4 | Entornos de vista previa | **Solo `main` despliega** | Una vista previa por PR con las variables de la base real apuntaría al proyecto Supabase real. La verificación por PR ya la hace la CI (E2E con Supabase local). |
| D5 | Vista privada hasta la revisión legal | **Cloudflare Access delante de `loopitalab.cl`** (ya configurado por la usuaria, 2026-11-17) | Mientras `/privacidad` y `/terminos` no tengan el visto bueno legal (P4, Ley 21.719 desde el 2026-12-01), nadie sin permiso de Access ve el sitio. Access actúa en el borde, antes del Worker y de los activos estáticos. Consecuencias: (1) el Cron Trigger no pasa por Access (llama a `/api/salud` dentro del Worker, ver P1b.6); (2) `scripts/verificar-produccion.sh` necesita un service token de Access o la cookie `CF_Authorization` (P1b.4); (3) las redirecciones de Supabase (confirmación de correo, Google) vuelven a `loopitalab.cl` y solo funcionan para quien ya pasó Access. Se quita en P5.5, al abrir la beta, y nunca antes de cerrar P4. Verificar que la aplicación de Access cubra también `www.loopitalab.cl` (aunque `www` solo redirige). |

## Lo que ya está listo en el código

- **P1b (2026-11-17, rama `despliegue/p1a`, sin desplegar):** configuración de producción del Worker (`apps/web/cloudflare.config.ts` y `apps/web/cloudflare/production.ts`), entrada propia del Worker con la redirección de `www` y el Cron Trigger (`apps/web/worker/index.ts`), `GET /api/salud`, el script `deploy:prod` (`apps/web/scripts/deploy-prod.ts`), el job `deploy` de la CI y `scripts/verificar-produccion.sh`. Detalle en P1b.

- Cabeceras de seguridad en `apps/web/next.config.ts` (CSP `frame-ancestors 'none'`, HSTS en producción, etc.).
- Candado de `/dev/*` en producción (`lib/dev-pages.ts`); subidas de imágenes apagadas salvo `LOOPITA_UPLOADS_ENABLED=1`.
- CAPTCHA de Turnstile previsto: variable `NEXT_PUBLIC_TURNSTILE_SITE_KEY` y bloque `[auth.captcha]` en `supabase/config.toml`.
- Clave secreta solo en el servidor (`lib/supabase/admin.ts`, `server-only`).
- Páginas `/privacidad` y `/terminos` con marcadores `[RAZÓN SOCIAL]`, `[RUT]`, `[DOMICILIO]`, `[CORREO DE CONTACTO]` y `[PENDIENTE DE REVISIÓN LEGAL]`.
- Cuotas en la base (patrones, versiones, proyectos, lanas, denuncias, exportaciones).

## Fases

### Fase P0: cuentas y accesos (usuaria, 1 día)

1. **(usuaria)** Cuenta de Cloudflare con plan **Workers Paid** (D1, desde el 2026-11-17), límite de gasto de Workers en USD 0,01 y alerta de gasto por correo (Billing > Spend Management); agregar el sitio `loopitalab.cl`; en NIC Chile cambiar los servidores de nombre a los que indique Cloudflare (propaga en minutos a horas). Nada se enruta todavía: el sitio sigue sin contenido hasta P1.
2. **(usuaria)** En esa cuenta, Turnstile: crear un widget para `loopitalab.cl` (modo "managed"); anotar clave de sitio (pública) y clave secreta (va solo en Supabase).
3. **(usuaria)** Cuenta de Resend (gratis); agregar el dominio `loopitalab.cl` y copiar los registros DNS que pide (SPF, DKIM, DMARC) en Cloudflare. Crear una clave API solo con permiso de envío.
4. **(usuaria)** Para desplegar desde este equipo: `! pnpm -C apps/web exec cf auth login` (abre el navegador; la sesión queda en tu usuario, nunca en el repositorio). `wrangler` ya tiene sesión (se usa para el secreto). El token de la CI va como secreto del **entorno** `production` de GitHub, no del repositorio (P1b.3).
5. **(usuaria)** Cloudflare Access delante de `loopitalab.cl` (D5). Hecho el 2026-11-17.

### Fase P1a: prueba de viabilidad en Workers (`devops`, Fable; medio día) — **puerta de decisión**

**Resultado (2026-11-17): la puerta de CPU no pasó con Workers Free; la de seguridad pasó entera.** Decisión de la usuaria: Workers Paid (D1). Detalle en `docs/despliegue.md`. Lo que sigue es el plan original de la prueba.

Antes de tocar el DNS o la base real. Sin cuenta se hace la parte local; el despliegue de prueba necesita P0.1 y P0.4.

1. `npx vinext check` en `apps/web`: informe de compatibilidad (nos interesan `proxy.ts`, Server Actions, `server-only`, `headers()` de `next.config.ts`, `transpilePackages` con imports `.ts` del monorepo, `next/headers`, `revalidatePath`).
2. `npx vinext init --platform=cloudflare --name loopitalab --cdn-cache=none --data-cache=none --image-optimization=none` (la app no usa ISR ni `next/image` con imágenes remotas; `revalidatePath` solo invalida rutas dinámicas). Es no destructivo: `next dev`/`next build` siguen funcionando y la CI no cambia. Dependencias nuevas (`vinext`, `vite`, `@vinext/cloudflare`) justificadas en el PR por esta decisión.
3. `build:vinext` + `start:vinext` en local (workerd): correr las **E2E sin sesión completas** (escritorio, móvil, latencia) y las **E2E con sesión** contra ese servidor en vez de `next start`. Si algo no corre en workerd, aquí aparece.
4. Despliegue de prueba a `loopitalab-prueba.<cuenta>.workers.dev` (un Worker aparte del de producción) con **Supabase local expuesta por túnel** o con un **proyecto Supabase desechable**. **Nunca con el proyecto real**, ni siquiera en modo lectura (T17-M3). La `SUPABASE_SECRET_KEY` real vive solo en el Worker de producción: nunca en GitHub ni en el Worker de prueba. Medir en el panel de Cloudflare (Metrics > CPU time, p50/p99 y `exceededCpu`) las rutas pesadas: `/estudio/[id]` con un diseño de 40.000 puntos, la acción `startProjectFromDesign` (valida el documento completo en el servidor), `getKnitPreview` (metraje), `exportar`, y las lecturas de `/proyectos/[id]/tejer` (`loadProject` y `getProgress`). Criterio: **p99 < 10 ms de CPU** en todas; si una ruta supera 10 ms de forma sostenida, Cloudflare la termina (error 1102).
5. **Puerta de seguridad (T17-M2).** vinext reimplementa Next.js: no se asume que conserve sus protecciones. Sobre el Worker de prueba (o `start:vinext` en workerd) se comprueba, y **sin las cinco en verde no se avanza**:
   1. Las Server Actions rechazan una solicitud con `Origin` ajeno (protección de Origin de Next).
   2. Las rutas protegidas (`/disenos`, `/proyectos/*`, `/lanas`, `/cuenta`) sin sesión redirigen a `/ingresar` y no devuelven contenido.
   3. La clave secreta no aparece en el bundle del cliente (buscar el valor y el prefijo `sb_secret_` en los archivos servidos).
   4. Las cabeceras de `next.config.ts` (CSP, HSTS, `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`) están presentes en respuestas 200, 404, redirecciones y archivos estáticos.
   5. Las páginas con sesión responden `Cache-Control: private, no-store`.
6. Resultado documentado en `docs/despliegue.md`. Si falla: proponer aligerar (validación en el cliente ya hecha + reválida mínima en el servidor, dividir acciones) o volver a decidir el hosting. **No se avanza a P1b sin esta prueba en verde.**

### Fase P1b: despliegue real en Workers (`devops`, Fable; medio día)

Preparado en el repositorio el 2026-11-17 (sin desplegar, sin tocar el DNS ni cargar secretos). Lo marcado **(usuaria)** queda pendiente.

1. **Configuración del Worker** (`apps/web/cloudflare.config.ts`, con los valores en `apps/web/cloudflare/production.ts`; verificada con vinext 1.4.2, `@vinext/cloudflare` 1.3.2 y `cf` 1.0.0-beta.27, los instalados):
   - Worker `loopitalab`, con entrada `worker/index.ts`, que envuelve `vinext/server/fetch-handler` (vinext usa `worker/index.*` si existe).
   - Dominios personalizados `loopitalab.cl` y `www.loopitalab.cl` (`domains`): al desplegar, Cloudflare crea los registros DNS y el certificado. **`www` responde 301 al apex** con la misma ruta y consulta, antes de llegar a vinext y con las cabeceras de seguridad.
   - `workersDev: false` y `previewUrls: false` (T17-M3, D4).
   - **`limits.cpuMs = 300`.** En P1a el peor caso medido fue 193 ms (carga completa de `/proyectos/[id]/tejer`) y `/disenos/[id]` llegó a 158 ms. 300 ms es ese máximo por 1,5, redondeado: deja margen para la variación entre máquinas y para muestras chicas (n = 7 en la ruta más cara), y corta una petición desbocada 100 veces antes que el tope por defecto (30 s). Si una ruta legítima lo supera, Cloudflare responde 1102 y el panel la marca `exceededCpu`. El candidato más probable es `/api/cuenta/exportar` de una cuenta con muchos datos (39 ms con datos de prueba). En ese caso se sube el valor con la medición nueva; no se quita.
   - Fecha de compatibilidad fija `2026-11-01`. Es la más reciente que soporta el workerd local (1.20261101.1, el de `cf`), así local y producción corren igual, y cumple el mínimo de `2026-08-04` (Node sin flag). Se sube solo junto con `cf` y con las E2E en verde.
   - `nodejs_compat`, y `observability` con `redactQueryString` (P5.4).
   - Cualquier build sin `LOOPITA_ENV=production` genera el Worker `loopitalab-local`: sin dominios, sin `workers.dev` ni cron. Es el de las E2E sobre workerd. Si se desplegara por error, quedaría inalcanzable y no tocaría producción.
2. **Variables.** Las públicas están en `cloudflare/production.ts`. vinext las incrusta al construir, y además van como texto del Worker:
   - `NEXT_PUBLIC_SUPABASE_URL=https://xsutqyhbvgxfdsfxhvnr.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (la clave publicable del proyecto real, comprobada contra `/auth/v1/settings`)
   - `NEXT_PUBLIC_SITE_URL=https://loopitalab.cl`
   - `NEXT_PUBLIC_AUTH_PROVIDERS=google`
   - `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (la clave de sitio, pública)

   Del servidor, `NODE_ENV=production` y `LOOPITA_ENV=production` (MEDIO-2); `LOOPITA_DEV_PAGES` va vacía y `LOOPITA_UPLOADS_ENABLED` no se declara.

   **El build de producción no puede tomar nada de `apps/web/.env.local`** (hallazgo de P1a). vinext carga `.env.local` en `process.env` al construir, pero nunca pisa una clave ya definida. Por eso:
   - `pnpm deploy:prod` (`apps/web/scripts/deploy-prod.ts`) define de forma explícita las diez variables de `PRODUCTION_BUILD_ENV`, incluida `SUPABASE_SECRET_KEY` vacía, y deja vacías las demás claves que haya en los `.env*`.
   - Falla si el entorno del proceso trae `SUPABASE_SECRET_KEY` con valor, o una `NEXT_PUBLIC_*` distinta de la de producción.
   - Después del build revisa la configuración generada (nombre, dominios, `workers.dev`, CPU, cron y bindings). También busca en los 570 archivos de la salida cualquier clave `sb_secret_…`, los valores secretos de los `.env*` y del entorno, y los valores `NEXT_PUBLIC_*` locales. Si encuentra algo, no despliega.
   - Además, `cloudflare.config.ts` hace fallar **cualquier** build con `LOOPITA_ENV=production` cuyas variables no coincidan con las de producción. Por ejemplo, `LOOPITA_ENV=production pnpm build:vinext` falla porque toma la clave de `.env.local`.

   **Secreto del Worker (usuaria, en su terminal, una vez después del primer despliegue):**
   ```
   ! cd apps/web && npx wrangler@4.157.0 secret put SUPABASE_SECRET_KEY --name loopitalab
   ```
   Pega el valor cuando lo pida (Supabase > Project Settings > API Keys > Secret keys). El valor no va en la línea de comandos ni en el historial. El comando crea y activa una versión nueva con el secreto. Los despliegues siguientes lo conservan: está declarado como `bindings.secret()` y `deploy:prod` nunca usa `--secrets-file`. **Nunca** va en GitHub ni en el repositorio. Mientras falte, las rutas que lo usan (`.env.example`) responden 500 `server_misconfigured`, y Access impide que alguien más lo vea. Si `cf deploy` exigiera el secreto antes del primer despliegue, se corre este comando primero: `wrangler` ofrece crear el Worker.
3. **Despliegue desde la CI:** job `deploy` en `.github/workflows/ci.yml`.
   - Corre solo en `push` a `main`, con `needs` sobre los cinco jobs anteriores.
   - Usa el entorno de GitHub `production`, con aprobación manual y `url: https://loopitalab.cl`.
   - Tiene `permissions: contents: read`, acciones fijadas por SHA, `persist-credentials: false` y `concurrency` sin cancelar un despliegue en curso.
   - Primer paso, sin token: `deploy:prod:dry-run`, que construye, revisa y corre `cf deploy --prebuilt --dry-run`.
   - Segundo paso, el único con el token: `deploy:prod --skip-build`, que vuelve a revisar esa misma salida, repite el dry-run y despliega con `cf deploy --prebuilt`, el camino de vinext para `cloudflare.config.ts`.

   **Primer despliegue manual (usuaria, desde este equipo).** Crear el Worker requiere el rol Admin de Workers, y conectar los dominios requiere "Workers Routes: Edit" en la zona. El token de la CI no tiene ninguno de los dos:
   ```
   ! pnpm -C apps/web exec cf auth login
   ! pnpm -C apps/web deploy:prod
   ```
   Si `loopitalab.cl` o `www` ya tienen un registro DNS (por ejemplo, uno creado para Access), el dominio personalizado choca con él. Revisa ese registro en el panel antes de desplegar; esta fase no toca el DNS. Repite este paso manual cada vez que cambien `PRODUCTION_DOMAINS` o el cron.

   **Qué crear en GitHub y en Cloudflare (usuaria):**
   1. GitHub > Settings > Environments > **New environment** `production`:
      - **Required reviewers**: tú, y marca "Prevent self-review" solo si hay otra revisora;
      - **Deployment branches and tags**: "Selected branches" con solo `main`;
      - sin "Allow administrators to bypass" si GitHub lo ofrece.
   2. Cloudflare > My Profile > API Tokens > **Create Token** > Custom token:
      - permiso **Account > Workers Scripts > Edit** y nada más;
      - Account Resources: solo tu cuenta;
      - Client IP filtering vacío (los runners de GitHub cambian de IP);
      - TTL de un año, con un recordatorio para rotarlo.
   3. En el entorno `production`:
      - secreto `CLOUDFLARE_API_TOKEN` con ese token;
      - variable (no secreto) `CLOUDFLARE_ACCOUNT_ID`, que está en Workers & Pages > Overview.
      - Nada en los secretos del repositorio: así los PR, incluidos los de forks, no reciben el token.
4. **Comprobación posterior** con `scripts/verificar-produccion.sh https://loopitalab.cl`. Comprueba:
   - `/api/salud` responde 200 `ok` sin caché;
   - `/dev` y las seis rutas `/dev/*` responden 404 (T17-B7);
   - `POST /api/subidas` y `DELETE /api/subidas/<id>` responden 404;
   - las cabeceras de seguridad están en 200, 404, redirección, estático y `/api/salud`, con HSTS sin `preload`;
   - no aparece ninguna clave `sb_secret_…` (ni el valor exacto si se le pasa `SUPABASE_SECRET_KEY`) en seis páginas públicas y todos sus JS y CSS;
   - `www` responde 301 al apex.

   Corrido contra el build de producción en workerd local: 18 de 18. Con Access delante necesita una credencial (el script la manda por un archivo temporal, nunca en la línea de comandos):
   - **Service token (recomendado).** Zero Trust > Access controls > Service credentials > Service Tokens > Create: nombre `verificar-produccion`, duración de un año. Copia el Client ID y el Client Secret, que se muestra una sola vez. En la aplicación de Access de `loopitalab.cl`, agrega una política con acción **Service Auth** que incluya ese token. Después:
     ```
     ! CF_ACCESS_CLIENT_ID=… CF_ACCESS_CLIENT_SECRET=… scripts/verificar-produccion.sh https://loopitalab.cl
     ```
   - **Cookie del navegador.** Entra a `https://loopitalab.cl` y copia el valor de la cookie `CF_Authorization` (DevTools > Application > Cookies). Después: `! CF_AUTHORIZATION=… scripts/verificar-produccion.sh https://loopitalab.cl`. Solo vale para ese host, así que la comprobación de `www` puede quedar omitida.

   Falta además, a mano: ingresar con correo contra la base real con la cuenta de la usuaria.
5. **Dominio.** SSL/TLS en "Full (strict)" y "Always Use HTTPS" **(usuaria)**. HSTS ya va con `includeSubDomains`, **sin `preload`** hasta pasar un mes estable.
6. **Supabase activo.** Hay un Cron Trigger `17 9 */2 * *` (09:17 UTC, días impares; nunca pasan más de 2 días entre corridas). El `scheduled` de `worker/index.ts` pasa un `GET /api/salud` a vinext **dentro del mismo Worker**: no sale a la red, Access no lo frena y no cuenta para la regla de límite.
   - `/api/salud` (`apps/web/src/app/api/salud/route.ts`, P3.4) responde siempre 200 `ok` con `no-store` y hace una sola lectura con la clave **publicable**, sin sesión: `get_shared_pattern` con el UUID nulo, que llega a Postgres y no devuelve datos.
   - Si la respuesta no es 200, la corrida queda con error en el panel (Workers > loopitalab > Cron Triggers > Past events).
   - Probado en local con `wrangler dev --test-scheduled`: `outcome: ok`.
   - Ojo: si se alcanza el límite de gasto, **el cron también se bloquea** (D1, Riesgos).
   - El respaldo con un workflow programado de GitHub Actions no se implementó. Si se quiere, debe pasar Access con un service token propio.
7. Protección gratuita delante del Worker (T17-M4). **Regla de límite de peticiones: creada el 2026-12-22** ("Limite de peticiones", fase `http_ratelimit`): `POST` a cualquier ruta y `/api/salud`, 40 cada 10 s por IP y centro de datos; al pasarse, bloqueo de 10 s (429). El plan Free permite una sola regla y solo esos 10 s. Probada con una ráfaga a `/api/salud`: empieza a bloquear cerca de las 70 peticiones (el conteo llega con demora) y se libera a los 10 s. No frena un abuso lento ni repartido entre muchas IP. Los `GET` de páginas no cuentan. "Bot Fight Mode" sin revisar **(usuaria)**. Con Access delante pierde urgencia, pero debe estar antes de quitar Access (P5.5).

### Fase P2: Supabase en producción (`backend-supabase`, Fable; medio día)

1. Auth > URL Configuration: `Site URL = https://loopitalab.cl`; Redirect URLs: `https://loopitalab.cl/auth/callback` (exacta). Quitar `localhost` del proyecto real (queda solo en `config.toml` para local).
2. Auth > SMTP: Resend (host `smtp.resend.com`, usuario `resend`, contraseña = clave API), remitente `no-responder@loopitalab.cl`; plantillas de correo en español (confirmación, recuperación, cambio de correo, "contraseña cambiada" si está disponible) con el dominio nuevo. Límites de envío de Auth ajustados al tope de Resend.
3. Auth > Attack Protection: CAPTCHA Turnstile activado **a la vez** que el despliegue de la web con `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (si se activa antes, los formularios fallan con `captcha_failed`; ver `supabase/config.toml`). Verificar que los formularios de ingreso, registro y recuperación envían `captchaToken`.
4. Google OAuth **(usuaria en Google Cloud Console)**: pantalla de consentimiento con dominio `loopitalab.cl`, enlaces a `/privacidad` y `/terminos`, URI de redirección la de Supabase (no cambia). Publicar la app (solo alcances básicos: correo y perfil; no requiere verificación de Google). Sigue como riesgo aceptado (F2-M7 sin plan Pro).
5. Registrar `config.toml` con `site_url`/`additional_redirect_urls` de producción mediante `env(...)`, sin romper el `supabase start` local de la CI.
6. Comprobar los avisos del panel (`get_advisors`) y que las migraciones del repositorio coinciden con las remotas (`list_migrations`). La migración `20261113145129_tope_part_id_y_detalle_cuotas.sql` (T17-M1 y B5) ya está aplicada (2026-11-13).
7. Auth > Rate Limits: revisar los límites de Supabase Auth (ingreso, registro, recuperación, correos), porque el ingreso va directo a Supabase y la regla de Cloudflare no lo cubre (T17-M4).
8. Pendientes de seguridad de la fase 3 que se cierran aquí (ver `docs/seguridad.md`, "Falta antes de la beta"): avisos por correo de identidad vinculada y desvinculada; verificar la purga programada (`cron.job`); comprobaciones en la base real (`session_id`, `amr`, token tras el bloqueo); repetir `10_rls_check.sql` en el proyecto real sin dejar datos (transacción con rollback o una rama).

### Fase P3: endurecimiento de la web (`frontend-editor` + `revisor-seguridad`, Fable; 1 día)

1. **CSP completa** (pendiente en `docs/seguridad.md`): `default-src 'self'`; `object-src 'none'`; `base-uri 'self'`; `script-src` con nonce + `https://challenges.cloudflare.com`; `frame-src https://challenges.cloudflare.com`; `connect-src 'self' https://<proyecto>.supabase.co wss://<proyecto>.supabase.co`; `img-src 'self' data: blob: https://<proyecto>.supabase.co`; `style-src 'self' 'unsafe-inline'` (Tailwind) o nonce; `form-action 'self' https://<proyecto>.supabase.co https://accounts.google.com`. Probar en local con `next build && next start`, con `start:vinext` (workerd) y en el dominio detrás de Access (ya no hay `*.workers.dev`, T17-M3). El nonce por petición se genera en `proxy.ts`; comprobar que vinext lo soporta (si no, CSP con hashes de los scripts en línea de Next).
2. Turnstile en los formularios de acceso (si falta alguno), con texto accesible y fallback de error claro.
3. Página pública de inicio con descripción, estado "beta", enlaces a privacidad y términos; `robots.txt` y `sitemap` solo con las rutas públicas (`/`, `/privacidad`, `/terminos`, `/explorar` si existe); metadatos Open Graph.
4. Endpoint de salud `GET /api/salud`: **hecho en P1b** (sin datos, sin clave secreta, respuesta constante). Queda incluirlo en la regla de límite de peticiones (P1b.7).
5. Revisión de `revisor-seguridad`: variables en Cloudflare (build y Worker), CSP, cookies (`Secure`, `SameSite`), que ningún secreto llegue al bundle, cabeceras con un escáner gratuito (Mozilla Observatory, securityheaders.com) y TLS (SSL Labs).

### Fase P4: legal (usuaria + abogado; `documentador` solo redacta)

1. **(usuaria)** Datos de la responsable: razón social o nombre, RUT, domicilio y correo de contacto de privacidad; reemplazar los marcadores de `/privacidad` y `/terminos`.
2. **(usuaria + abogado)** Revisión de ambos textos frente a la **Ley 21.719** (vigencia 2026-12-01) y la Ley 19.628: base de licitud, derechos ARCO y canal de ejercicio, plazos de conservación, transferencias internacionales (Supabase y Cloudflare alojan fuera de Chile; Google si usan OAuth), encargados de tratamiento (**Cloudflare**, que sirve la web y ve el tráfico, y **Resend**, que envía los correos; confirmar y declarar ambos en `/privacidad`, T17-B6), menores de edad, el respaldo local no cifrado y el avance de tejido guardado en el navegador (cola local, 14 días) que ya se describen. Quitar `[PENDIENTE DE REVISIÓN LEGAL]` solo con el visto bueno.
3. Aviso de cookies: la web usa solo cookies de sesión necesarias; se declara en `/privacidad` sin banner, salvo que el abogado indique lo contrario.
4. Correo de contacto real funcionando (puede ser un alias en el dominio, gratis en Cloudflare Email Routing).

### Fase P5: verificación y apertura (`qa-tester` + usuaria; medio día)

1. **(usuaria)** Prueba manual en producción con su propia cuenta: registro con confirmación por correo, ingreso con Google, crear diseño, guardar versión, "Mis lanas", exportar datos, cambiar contraseña, cerrar sesión. (No se crean cuentas de prueba en el proyecto real.)
2. Latencia CA-P6 en el equipo de referencia contra el sitio real (`/dev` está cerrado: se mide con `next build && next start` local, como documenta `apps/web/e2e/README.md`).
3. Lighthouse (rendimiento, accesibilidad, buenas prácticas) sobre `/`, `/ingresar` y el estudio con sesión.
4. Antes de la apertura, cerrar la lista "Falta antes de la beta" de `docs/seguridad.md`: avisos por correo de identidad vinculada y desvinculada; prueba M3 (decidir dónde: no se crean cuentas de prueba en el proyecto real); purga programada verificada; comprobaciones en la base real; `10_rls_check.sql` repetido sin dejar datos; y la **política de logs del Worker** (sin cuerpos ni query strings, retención declarada).
   - **Riesgo aceptado por la usuaria (2026-12-23):** el sitio se abre con P4 pendiente; `/privacidad` y `/terminos` siguen con marcadores sin completar y lo dicen en su franja. Completarlos sigue siendo lo primero por cerrar.
5. Apertura (plan original): **quitar Cloudflare Access** (D5) solo con P4 cerrada y la regla de límite de peticiones activa (P1b.7); repetir `scripts/verificar-produccion.sh` sin credencial. Anunciar la beta a las tejedoras con la hoja de validación (`docs/validacion-tejedoras.md`). Registro abierto pero protegido por CAPTCHA y cuotas; si hay abuso, se cierra el registro desde Supabase (Auth > "Allow new users to sign up").

## Costos

| Servicio | Plan | Costo | Límite relevante |
|---|---|---|---|
| Dominio `loopitalab.cl` | NIC Chile | ya pagado | renovación anual |
| Cloudflare Workers (vinext) | **Workers Paid** (desde el 2026-11-17) | **USD 5 al mes** | Incluye 10 millones de peticiones y 30 millones de ms de CPU al mes (después, USD 0,30 por millón de peticiones y USD 0,02 por millón de ms de CPU). Tope de CPU por petición: 300 ms (nuestro `cpu_ms`). Activos estáticos sin costo. **Límite de gasto en USD 0,01**: pasado lo incluido, Cloudflare bloquea los Workers en vez de cobrar más. El límite no cuenta la suscripción de USD 5, y Cloudflare advierte que **no es un tope exacto de la factura** (el uso se reporta y se bloquea con demora). Para la beta con Access, el uso esperado está muy por debajo de lo incluido |
| Cloudflare Access | Zero Trust, plan gratuito | $0 | vista privada hasta P4 |
| Supabase | Free | $0 | se pausa tras 7 días sin uso (mitigado en P1b.6); sin límites de sesión por inactividad (riesgo aceptado) |
| Cloudflare DNS + Turnstile + Email Routing | Free | $0 | sin límite práctico para la beta |
| Resend | Free | $0 | 100 correos/día, 3.000/mes |
| GitHub Actions | Free (repositorio público) o 2.000 min/mes (privado) | $0 | la CI actual usa ~25 min por PR |

## Riesgos y condiciones

- **vinext está en beta y es la base de producción.** Reimplementa Next.js: un cambio de versión puede romper protecciones que Next da por hecho. Por eso P1a verificó la puerta T17-M2 sobre workerd, y `scripts/verificar-produccion.sh` la repite en cada despliegue. Mitigaciones:
  - versiones exactas de `vinext`, `@vinext/cloudflare`, `@cloudflare/vite-plugin` y `cf` (todas beta salvo vinext); se actualizan una a la vez, con las E2E sobre workerd (`E2E_SERVER=vinext`) y la puerta T17-M2 en verde;
  - `next build` sigue siendo el build de la CI, y la aplicación funciona igual con `next start`, así que salir de vinext es un revert (`docs/despliegue.md`, Propuesta);
  - si vinext rompe algo en producción, se vuelve a la versión anterior del Worker (Workers > loopitalab > Deployments > Rollback) sin rebuild.
  - Desde el 2026-12-22 la CI corre también sobre workerd (job "E2E con sesión sobre workerd"): las E2E con sesión, la CSP y el alto de `/ingresar`. El despliegue espera a ese job. El resto de las E2E sin sesión corre en la CI con `next start`; sobre workerd se corren en local al actualizar vinext.
- **Límite de gasto en USD 0,01.** Si el uso pasa lo incluido (por ejemplo, un ataque de peticiones después de quitar Access), **todo** el sitio y el cron se bloquean (error 1103) hasta subir el límite o hasta el próximo período de facturación. Es preferible a cobrar, pero es una caída. El límite es por cuenta: cualquier otro Worker de la cuenta lo consume. Además, el límite no garantiza al 100 % la factura: el bloqueo llega con demora y la suscripción de USD 5 se paga igual. Mitigaciones: alerta de gasto por correo, regla de límite de peticiones (P1b.7) antes de quitar Access, y ningún otro Worker en la cuenta.
- **`cpu_ms = 300` puede cortar una ruta legítima** (error 1102). La más expuesta es la exportación de una cuenta grande. Revisar `exceededCpu` en el panel la primera semana y subir el valor con la medición nueva.
- **Sin plan Pro de Supabase no hay límites de inactividad de sesión ni MFA obligatoria:** F2-M7 queda como riesgo aceptado documentado; mitigación parcial con el aviso por correo de "contraseña cambiada" si el SMTP propio lo permite.
- **Resend 100/día:** suficiente para una beta de decenas de tejedoras; si se supera, el registro espera al día siguiente (Supabase devuelve error de límite, que la web ya traduce).
- **Ley 21.719 entra en vigencia el 2026-12-01:** la beta con cuentas externas no debe abrirse antes de la revisión legal (decisión 9 de la fase 3).
- **Pausa del proyecto Supabase:** si el Cron Trigger deja de correr (límite de gasto alcanzado, o un despliegue que lo quite), el proyecto puede pausarse; se reactiva a mano desde el panel sin pérdida de datos.
- **Cloudflare Access (D5):** mientras esté, las tejedoras externas no pueden entrar. Es lo buscado hasta P4. Quitarlo es un paso explícito de P5.5.

## Orden y dependencias

P1a (hecha; la puerta de CPU no pasó con Free) → **decisión D1: Workers Paid** (2026-11-17) → P1b (preparada en el repo; falta el primer despliegue de la usuaria) y P2 en paralelo → P3 (depende de P1b para probar CSP y Turnstile en el dominio, detrás de Access) → P4 en paralelo desde el inicio (solo la usuaria y el abogado) → P5 cuando P1b a P4 estén cerradas. La apertura a tejedoras (T1b) depende de P5.

## Lo que NO entra en este plan

- Pipeline de IA (fase 5): necesita presupuesto de API de Anthropic; se evaluará con límites de costo cuando llegue.
- Monitoreo de errores (Sentry y similares): hay planes gratuitos, pero añaden un tercero con datos de usuarias; se decide con la revisión legal.
- Subidas de imágenes: siguen apagadas (`LOOPITA_UPLOADS_ENABLED` sin definir).
