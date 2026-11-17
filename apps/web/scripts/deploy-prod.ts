/**
 * Build y despliegue de producción en Cloudflare Workers (plan de despliegue, P1b).
 *
 *   pnpm deploy:prod:dry-run           construye, valida y corre `cf deploy --prebuilt --dry-run` (no sube nada)
 *   pnpm deploy:prod                   construye, valida, corre el dry-run y despliega
 *   pnpm deploy:prod -- --skip-build   igual, sobre la salida ya construida (la CI: un build, dry-run y despliegue)
 *
 * Garantiza o falla:
 * 1. Todas las variables del build (`PRODUCTION_BUILD_ENV`, cloudflare/production.ts) se definen de forma explícita.
 *    vinext carga `.env.local` en `process.env` al construir sin pisar las claves ya definidas, así que ninguna de
 *    esas variables puede salir de `.env.local`. Las demás claves que haya en los `.env*` de apps/web se definen
 *    vacías (y se nombran, sin valores). `cloudflare.config.ts` vuelve a comprobarlo y falla si no coinciden.
 * 2. Si el entorno del proceso trae `SUPABASE_SECRET_KEY` con valor, falla: la clave va solo como secreto del Worker.
 * 3. Después del build revisa la configuración generada (nombre, dominios, `workers_dev`, CPU, cron, bindings) y que
 *    ningún valor secreto de los `.env*` ni del entorno, ni una clave `sb_secret_…`, aparezca en la salida.
 *
 * Nunca imprime valores de variables. Nunca carga secretos (no usa `--secrets-file`).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  KEEPALIVE_CRON,
  PRODUCTION_BUILD_ENV,
  PRODUCTION_CPU_MS,
  PRODUCTION_DOMAINS,
  PRODUCTION_PUBLIC_ENV,
  PRODUCTION_WORKER_NAME,
} from "../cloudflare/production.ts";

const WEB = fileURLToPath(new URL("..", import.meta.url));
const OUTPUT = join(WEB, ".cloudflare", "output");
const DIST = join(WEB, "dist");
const WORKER_CONFIG = join(OUTPUT, "v0", "workers", "default", "worker.config.json");
/** Los que lee vinext con `mode = production` (config/dotenv.js), más `.env.development*` por si acaso. */
const DOTENV_FILES = [".env", ".env.local", ".env.production", ".env.production.local", ".env.development", ".env.development.local"];
/** Nombres de variables cuyo valor se trata como secreto al revisar la salida. */
const SECRET_NAME = /SECRET|TOKEN|PASSWORD|PASSWD|PRIVATE|SERVICE_ROLE|API_KEY/i;
/** Una clave secreta de Supabase real (supabase-js solo contiene el prefijo, para validar el formato). */
const SB_SECRET_VALUE = /sb_secret_[A-Za-z0-9_-]{16,}/;

const dryRun = process.argv.includes("--dry-run");
const skipBuild = process.argv.includes("--skip-build");

function fail(message: string): never {
  console.error(`\ndeploy:prod: ${message}`);
  process.exit(1);
}

function step(message: string): void {
  console.log(`\n== ${message}`);
}

/** Claves y valores de un `.env` (formato simple; basta para nombrar claves y buscar valores). */
function parseDotenv(content: string): Map<string, string> {
  const entries = new Map<string, string>();
  for (const line of content.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([\w.-]+)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    let value = match[2]!.trim();
    const quoted = /^(['"`])([\s\S]*)\1$/.exec(value);
    value = quoted ? quoted[2]! : value.replace(/\s+#.*$/, "").trim();
    entries.set(match[1]!, value);
  }
  return entries;
}

function readDotenvFiles(): Map<string, string>[] {
  return DOTENV_FILES.map((name) => join(WEB, name))
    .filter((path) => existsSync(path))
    .map((path) => parseDotenv(readFileSync(path, "utf8")));
}

function* walk(dir: string): Generator<string> {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* walk(path);
    else yield path;
  }
}

function run(command: string, args: string[], env: NodeJS.ProcessEnv): void {
  const result = spawnSync(command, args, { cwd: WEB, env, stdio: "inherit" });
  if (result.error) fail(`no se pudo ejecutar ${command}: ${result.error.message}`);
  if (result.status !== 0) fail(`${command} ${args.join(" ")} terminó con código ${result.status}`);
}

// ---------------------------------------------------------------- 1. entorno explícito del build

step("Entorno del build de producción");

const inheritedSecret = process.env.SUPABASE_SECRET_KEY;
if (inheritedSecret !== undefined && inheritedSecret !== "") {
  fail(
    "SUPABASE_SECRET_KEY tiene valor en el entorno del proceso. No se usa al construir: es un secreto del Worker " +
      "(wrangler secret put SUPABASE_SECRET_KEY --name loopitalab). Quítala del entorno y vuelve a intentar.",
  );
}
const conflicting = Object.keys(PRODUCTION_PUBLIC_ENV).filter((key) => {
  const value = process.env[key];
  return value !== undefined && value !== PRODUCTION_BUILD_ENV[key];
});
if (conflicting.length > 0) {
  fail(`el entorno del proceso define ${conflicting.join(", ")} con otro valor. Los de producción salen de cloudflare/production.ts.`);
}

const dotenvs = readDotenvFiles();
const neutralized = new Set<string>();
for (const entries of dotenvs) {
  for (const key of entries.keys()) {
    if (!(key in PRODUCTION_BUILD_ENV) && process.env[key] === undefined) neutralized.add(key);
  }
}

const buildEnv: NodeJS.ProcessEnv = {
  ...process.env,
  ...Object.fromEntries([...neutralized].map((key) => [key, ""])),
  ...PRODUCTION_BUILD_ENV,
  NEXT_TELEMETRY_DISABLED: "1",
};

console.log(`Definidas de forma explícita: ${Object.keys(PRODUCTION_BUILD_ENV).join(", ")}.`);
if (neutralized.size > 0) {
  console.log(`Claves de los .env* de apps/web que el build ve vacías: ${[...neutralized].sort().join(", ")}.`);
}

// ---------------------------------------------------------------- 2. build

if (skipBuild) {
  step("Sin build (--skip-build): se revisa y despliega la salida existente");
} else {
  step("Build de vinext (vite build)");
  rmSync(OUTPUT, { recursive: true, force: true });
  rmSync(DIST, { recursive: true, force: true });
  run("pnpm", ["exec", "vite", "build"], buildEnv);
}

// ---------------------------------------------------------------- 3. revisión de la salida

step("Revisión de la configuración generada");

if (!existsSync(WORKER_CONFIG)) fail(`no existe ${relative(WEB, WORKER_CONFIG)}: el build no generó la salida esperada.`);
type Binding = { type: string; value?: unknown };
type GeneratedConfig = {
  name?: string;
  workersDev?: boolean;
  previewUrls?: boolean;
  domains?: unknown[];
  triggers?: { type?: string; schedule?: string }[];
  limits?: { cpuMs?: number };
  env?: Record<string, Binding>;
};
const generated = JSON.parse(readFileSync(WORKER_CONFIG, "utf8")) as GeneratedConfig;
const problems: string[] = [];
const env = generated.env ?? {};
const domainNames = (generated.domains ?? []).map((d) => (typeof d === "string" ? d : (d as { hostname?: string }).hostname));

if (generated.name !== PRODUCTION_WORKER_NAME) problems.push(`nombre del Worker distinto de ${PRODUCTION_WORKER_NAME}`);
if (generated.workersDev !== false) problems.push("workersDev no es false");
if (generated.previewUrls !== false) problems.push("previewUrls no es false");
if (JSON.stringify([...domainNames].sort()) !== JSON.stringify([...PRODUCTION_DOMAINS].sort())) problems.push("dominios distintos de los de producción");
if (!(generated.triggers ?? []).some((t) => t.type === "scheduled" && t.schedule === KEEPALIVE_CRON)) problems.push("falta el Cron Trigger de salud");
if (generated.limits?.cpuMs !== PRODUCTION_CPU_MS) problems.push(`limits.cpuMs distinto de ${PRODUCTION_CPU_MS}`);
for (const [key, expected] of Object.entries({ NODE_ENV: "production", LOOPITA_ENV: "production", LOOPITA_DEV_PAGES: "", ...PRODUCTION_PUBLIC_ENV })) {
  const binding = env[key];
  if (binding?.type !== "text" || binding.value !== expected) problems.push(`binding ${key} distinto del de producción`);
}
if (env.SUPABASE_SECRET_KEY?.type !== "secret" || "value" in (env.SUPABASE_SECRET_KEY ?? {})) problems.push("SUPABASE_SECRET_KEY no es un secreto sin valor");
if ("LOOPITA_UPLOADS_ENABLED" in env) problems.push("LOOPITA_UPLOADS_ENABLED no debe declararse");
if (problems.length > 0) fail(`la configuración generada no es la de producción:\n  - ${problems.join("\n  - ")}`);
console.log("Configuración correcta: Worker, dominios, workers.dev y vistas previas apagados, CPU, cron y bindings.");

step("Búsqueda de secretos y de valores locales en la salida");

const secretValues = new Set<string>();
const localPublicValues = new Set<string>();
const collect = (key: string, value: string | undefined) => {
  if (!value) return;
  if (key.startsWith("NEXT_PUBLIC_")) {
    if (value.length >= 8 && value !== PRODUCTION_BUILD_ENV[key]) localPublicValues.add(value);
  } else if (SECRET_NAME.test(key) && value.length >= 12) {
    secretValues.add(value);
  }
};
for (const entries of dotenvs) for (const [key, value] of entries) collect(key, value);
for (const [key, value] of Object.entries(process.env)) collect(key, value);
// Valores públicos legítimos que pudieran coincidir con un patrón de nombre (no es el caso hoy, pero por si acaso).
for (const value of Object.values(PRODUCTION_PUBLIC_ENV)) {
  secretValues.delete(value);
  localPublicValues.delete(value);
}

let scanned = 0;
const leaks: string[] = [];
for (const file of [...walk(OUTPUT), ...walk(DIST)]) {
  const content = readFileSync(file, "latin1");
  scanned += 1;
  const where = relative(WEB, file);
  if (SB_SECRET_VALUE.test(content)) leaks.push(`${where}: una clave con forma sb_secret_…`);
  for (const value of secretValues) if (content.includes(value)) leaks.push(`${where}: el valor de una variable secreta del entorno o de un .env*`);
  for (const value of localPublicValues) if (content.includes(value)) leaks.push(`${where}: un valor NEXT_PUBLIC_* local (no el de producción)`);
}
if (leaks.length > 0) fail(`la salida contiene valores que no deben estar ahí (no se despliega):\n  - ${leaks.join("\n  - ")}`);

const assetsDir = join(OUTPUT, "v0", "workers", "default", "assets");
const hasProductionUrl = [...walk(assetsDir)].some((file) => readFileSync(file, "latin1").includes(PRODUCTION_PUBLIC_ENV.NEXT_PUBLIC_SUPABASE_URL));
if (!hasProductionUrl) fail("el bundle del navegador no contiene la URL de Supabase de producción: NEXT_PUBLIC_* no se incrustó.");
console.log(
  `Revisados ${scanned} archivos: sin claves sb_secret_, sin los ${secretValues.size} valores secretos conocidos y sin valores públicos locales; el bundle apunta al proyecto de producción.`,
);

// ---------------------------------------------------------------- 4. despliegue

const commit = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: WEB, encoding: "utf8" }).stdout.trim() || "sin-commit";
const deployArgs = ["exec", "cf", "deploy", "--prebuilt", "--message", `loopitalab ${commit}`];
// El despliegue no necesita las variables del build; sí la sesión de cf o CLOUDFLARE_API_TOKEN del entorno.
const deployEnv: NodeJS.ProcessEnv = { ...process.env, SUPABASE_SECRET_KEY: "", CF_SEND_TELEMETRY: "false" };

step("cf deploy --prebuilt --dry-run (no sube nada)");
run("pnpm", [...deployArgs, "--dry-run"], deployEnv);
if (!dryRun) {
  step(`cf deploy --prebuilt (Worker ${PRODUCTION_WORKER_NAME}, commit ${commit})`);
  run("pnpm", deployArgs, deployEnv);
}

console.log(
  dryRun
    ? "\nListo (dry-run). Nada se subió."
    : "\nDesplegado. Siguiente: scripts/verificar-produccion.sh https://loopitalab.cl (ver docs/despliegue-publico.md).",
);
