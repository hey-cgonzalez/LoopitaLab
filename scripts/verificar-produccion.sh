#!/usr/bin/env bash
# Comprobación posterior al despliegue (plan de despliegue, P1b.4). Solo hace lecturas (GET) y dos peticiones a
# /api/subidas que deben responder 404; no crea cuentas ni datos.
#
#   scripts/verificar-produccion.sh https://loopitalab.cl
#
# Comprueba:
#   1. /api/salud responde 200 "ok", sin caché.
#   2. /dev y /dev/* responden 404 (MEDIO-2, T17-B7).
#   3. POST /api/subidas y DELETE /api/subidas/<id> responden 404 (subidas apagadas).
#   4. Cabeceras de seguridad en 200, 404, redirección, estáticos y /api/salud; HSTS sin preload.
#   5. La clave secreta no aparece en el HTML ni en los archivos JS/CSS servidos (patrón sb_secret_… y, si se da,
#      el valor exacto).
#   6. www redirige al apex con 301 (si la URL es el dominio real).
#
# Cloudflare Access (vista privada): sin credencial, Access responde con una redirección a su página de ingreso y
# el script lo avisa. Dos formas de pasarla (se envían por archivo temporal, nunca en la línea de comandos):
#   - Service token de Access (recomendado):  CF_ACCESS_CLIENT_ID=… CF_ACCESS_CLIENT_SECRET=… scripts/verificar-produccion.sh URL
#   - Cookie del navegador:                   CF_AUTHORIZATION=… scripts/verificar-produccion.sh URL
#     (valor de la cookie CF_Authorization de loopitalab.cl: DevTools > Application > Cookies; vale solo para ese
#     host y caduca con la sesión de Access).
# Opcional: SUPABASE_SECRET_KEY=… para buscar también el valor exacto de la clave (nunca se imprime). Sin ella se
# busca el patrón sb_secret_ seguido de la clave.
#
# Sale con código 0 solo si todo pasa.
set -euo pipefail

BASE="${1:-}"
if [[ -z "$BASE" || ! "$BASE" =~ ^https?://[^/]+$ ]]; then
  echo "Uso: $0 https://loopitalab.cl   (sin / final)" >&2
  exit 2
fi
HOST="${BASE#*://}"

WORK="$(mktemp -d)"
chmod 700 "$WORK"
trap 'rm -rf "$WORK"' EXIT

# Credencial de Access en un archivo de cabeceras (curl -H @archivo): no queda en `ps` ni en el historial.
AUTH="$WORK/auth-headers"
: > "$AUTH"
chmod 600 "$AUTH"
if [[ -n "${CF_ACCESS_CLIENT_ID:-}" && -n "${CF_ACCESS_CLIENT_SECRET:-}" ]]; then
  printf 'CF-Access-Client-Id: %s\nCF-Access-Client-Secret: %s\n' "$CF_ACCESS_CLIENT_ID" "$CF_ACCESS_CLIENT_SECRET" > "$AUTH"
  echo "Credencial de Access: service token."
elif [[ -n "${CF_AUTHORIZATION:-}" ]]; then
  printf 'Cookie: CF_Authorization=%s\n' "$CF_AUTHORIZATION" > "$AUTH"
  echo "Credencial de Access: cookie CF_Authorization."
else
  echo "Sin credencial de Access (si el sitio está detrás de Access, las comprobaciones fallarán)."
fi
SECRET_FILE="$WORK/secret"
: > "$SECRET_FILE"
chmod 600 "$SECRET_FILE"
if [[ -n "${SUPABASE_SECRET_KEY:-}" ]]; then printf '%s\n' "$SUPABASE_SECRET_KEY" > "$SECRET_FILE"; fi

PASS=0
FAIL=0
ok() { PASS=$((PASS + 1)); echo "  ok    $*"; }
ko() { FAIL=$((FAIL + 1)); echo "  FALLA $*"; }

# fetch METHOD PATH NAME [BASE] -> $WORK/NAME.headers y $WORK/NAME.body; imprime el código HTTP.
fetch() {
  local method="$1" path="$2" name="$3" base="${4:-$BASE}"
  curl -sS -o "$WORK/$name.body" -D "$WORK/$name.headers" -w '%{http_code}' -X "$method" \
    -H @"$AUTH" -H "User-Agent: loopitalab-verificar-produccion" --max-time 30 "$base$path" || true
}
header() { grep -i "^$2:" "$WORK/$1.headers" | tail -1 | cut -d: -f2- | tr -d '\r' | sed 's/^ *//'; }

access_blocked() {
  local code="$1" name="$2"
  [[ "$code" =~ ^30[1278]$ ]] && header "$name" location | grep -q "cloudflareaccess.com" && return 0
  [[ "$code" == "403" ]] && grep -qi "^cf-access" "$WORK/$name.headers" && return 0
  return 1
}

echo
echo "Verificando $BASE"

# Primera petición: ¿Access deja pasar?
code="$(fetch GET /api/salud salud)"
if access_blocked "$code" salud; then
  echo "Cloudflare Access bloqueó la petición: falta la credencial o no es válida (ver el encabezado del script)." >&2
  exit 3
fi

echo "1. /api/salud"
if [[ "$code" == "200" && "$(tr -d '\n' < "$WORK/salud.body")" == "ok" ]]; then ok "200 ok"; else ko "/api/salud respondió $code"; fi
if header salud cache-control | grep -q "no-store"; then ok "Cache-Control: no-store"; else ko "/api/salud sin Cache-Control: no-store"; fi

echo "2. /dev/* responde 404"
for path in /dev /dev/estudio /dev/amigurumi /dev/fibras-2d /dev/render-benchmark /dev/visor-3d /dev/webgl; do
  code="$(fetch GET "$path" dev)"
  if [[ "$code" == "404" ]]; then ok "$path 404"; else ko "$path respondió $code"; fi
done

echo "3. /api/subidas responde 404"
code="$(curl -sS -o /dev/null -w '%{http_code}' -X POST -H @"$AUTH" -H "Origin: $BASE" -H "Sec-Fetch-Site: same-origin" \
  -H "Content-Type: application/octet-stream" --data-binary "x" --max-time 30 "$BASE/api/subidas" || true)"
if [[ "$code" == "404" ]]; then ok "POST /api/subidas 404"; else ko "POST /api/subidas respondió $code"; fi
code="$(curl -sS -o /dev/null -w '%{http_code}' -X DELETE -H @"$AUTH" -H "Origin: $BASE" -H "Sec-Fetch-Site: same-origin" \
  --max-time 30 "$BASE/api/subidas/00000000-0000-0000-0000-000000000000" || true)"
if [[ "$code" == "404" ]]; then ok "DELETE /api/subidas/<id> 404"; else ko "DELETE /api/subidas/<id> respondió $code"; fi

echo "4. Cabeceras de seguridad"
code_home="$(fetch GET / home)"
fetch GET /no-existe-verificacion notfound > /dev/null
code_redirect="$(fetch GET /disenos redirect)"
static_path="$(grep -oE '/_next/static/[A-Za-z0-9._/-]+\.js' "$WORK/home.body" | head -1 || true)"
targets=(home notfound redirect salud)
if [[ -n "$static_path" ]]; then fetch GET "$static_path" static > /dev/null; targets+=(static); else ko "no se encontró un archivo /_next/static en la portada"; fi
[[ "$code_home" == "200" ]] || ko "la portada respondió $code_home"
[[ "$code_redirect" =~ ^30[1278]$ ]] || ko "/disenos sin sesión respondió $code_redirect (se esperaba una redirección a /ingresar)"
for name in "${targets[@]}"; do
  missing=()
  header "$name" content-security-policy | grep -q "frame-ancestors 'none'" || missing+=("CSP frame-ancestors")
  header "$name" strict-transport-security | grep -q "max-age=" || missing+=("HSTS")
  header "$name" x-frame-options | grep -qi "^DENY" || missing+=("X-Frame-Options")
  header "$name" x-content-type-options | grep -qi "^nosniff" || missing+=("X-Content-Type-Options")
  [[ -n "$(header "$name" referrer-policy)" ]] || missing+=("Referrer-Policy")
  [[ -n "$(header "$name" permissions-policy)" ]] || missing+=("Permissions-Policy")
  if header "$name" strict-transport-security | grep -qi "preload"; then missing+=("HSTS con preload (todavía no)"); fi
  if [[ ${#missing[@]} -eq 0 ]]; then ok "$name: todas"; else ko "$name: faltan ${missing[*]}"; fi
done

echo "5. La clave secreta no está en lo servido"
pages=(/ /ingresar /registro /recuperar /privacidad /terminos)
: > "$WORK/served"
: > "$WORK/assets"
i=0
for path in "${pages[@]}"; do
  i=$((i + 1))
  fetch GET "$path" "page$i" > /dev/null
  cat "$WORK/page$i.body" >> "$WORK/served"
  grep -oE '/_next/static/[A-Za-z0-9._/-]+\.(js|css)' "$WORK/page$i.body" >> "$WORK/assets" || true
done
# Los chunks cargados después (import dinámico) se nombran dentro de otros JS: una segunda pasada los incluye.
for pass in 1 2; do
  sort -u "$WORK/assets" -o "$WORK/assets"
  : > "$WORK/assets.next"
  while read -r asset; do
    safe="$(printf '%s' "$asset" | tr '/.' '__')"
    if [[ ! -f "$WORK/a$safe" ]]; then
      curl -sS -o "$WORK/a$safe" -H @"$AUTH" --max-time 30 "$BASE$asset" || true
      cat "$WORK/a$safe" >> "$WORK/served"
    fi
    grep -oE '_next/static/[A-Za-z0-9._/-]+\.(js|css)' "$WORK/a$safe" | sed 's|^|/|' >> "$WORK/assets.next" || true
  done < "$WORK/assets"
  cat "$WORK/assets.next" >> "$WORK/assets"
done
sort -u "$WORK/assets" -o "$WORK/assets"
count="$(wc -l < "$WORK/assets" | tr -d ' ')"
if grep -qE 'sb_secret_[A-Za-z0-9_-]{16,}' "$WORK/served"; then ko "aparece una clave con forma sb_secret_…"; else ok "sin claves sb_secret_ (${#pages[@]} páginas y $count archivos)"; fi
if [[ -s "$SECRET_FILE" ]]; then
  if grep -qF -f "$SECRET_FILE" "$WORK/served"; then ko "aparece el valor exacto de SUPABASE_SECRET_KEY"; else ok "sin el valor exacto de SUPABASE_SECRET_KEY"; fi
fi

echo "6. www redirige al apex"
if [[ "$HOST" =~ ^(localhost|127\.|\[) || "$HOST" == www.* ]]; then
  echo "  omitido (no es el dominio real)"
else
  code="$(fetch GET "/disenos?x=1" www "${BASE/:\/\//://www.}")"
  if access_blocked "$code" www; then
    echo "  omitido (Access también protege www y la credencial no vale ahí)"
  elif [[ "$code" == "301" && "$(header www location)" == "$BASE/disenos?x=1" ]]; then
    ok "www 301 a $BASE"
  else
    ko "www respondió $code hacia '$(header www location)'"
  fi
fi

echo
echo "Resultado: $PASS ok, $FAIL fallas."
[[ "$FAIL" -eq 0 ]]
