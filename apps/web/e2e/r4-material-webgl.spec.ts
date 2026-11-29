import { expect, test } from "@playwright/test";
import type { Visor3dDevApi } from "../src/app/dev/visor-3d/VisorDemo.tsx";

/*
 * R4 ("Material y halo", `docs/plan-realismo-3d.md` §3), WebGL por software (proyecto `webgl`):
 *
 * - el pelaje por capas solo existe con `quality: "high"` (en `/dev/visor-3d`, `?calidad=alta`) y en lanas con halo
 *   ≥ 0,5: su programa se compila al montar y cambiar de lana no recompila;
 * - con la calidad por omisión no hay pelaje ni programa de pelaje (la aplicación no la pide hasta R7);
 * - brillo a lo largo de la hebra (seda), destellos (lurex), pelaje y la variante física del A/B (`"sheen"`) dibujan sin
 *   errores de WebGL en la consola, en los dos niveles de detalle y de espaldas.
 */
type Api = Visor3dDevApi;
type Stats = { visor: { quality: string; furShells: number; furMeshes: number; programs: number; programNames: string[]; attributesMarked: number } };
const call = <T, A = undefined>(page: import("@playwright/test").Page, fn: (api: Api, arg: A) => T | Promise<T>, arg?: A) =>
  page.evaluate(({ src, arg: x }) => (0, eval)(`(${src})`)(window.__loopitaVisor3d, x), { src: fn.toString(), arg: arg as A }) as Promise<T>;
const stats = (page: import("@playwright/test").Page) => page.evaluate(() => window.__loopitaVisor3d!.stats()) as Promise<Stats>;

const GL_PROBLEM = /WebGLProgram|Shader Error|shader|GL_INVALID|INVALID_OPERATION|INVALID_VALUE|INVALID_ENUM|WebGL: /i;

function watchConsole(page: import("@playwright/test").Page): string[] {
  const problems: string[] = [];
  page.on("console", (m) => {
    if ((m.type() === "error" || m.type() === "warning") && GL_PROBLEM.test(m.text())) problems.push(`${m.type()}: ${m.text().slice(0, 400)}`);
  });
  page.on("pageerror", (e) => problems.push(`excepción no capturada: ${e.message}`));
  return problems;
}

async function open(page: import("@playwright/test").Page, query = "") {
  await page.goto(`/dev/visor-3d${query}`);
  await page.waitForFunction(() => window.__loopitaVisor3d?.ready === true, null, { timeout: 60_000 });
  await call(page, (a) => a.flatToPaint(false));
}

test("R4: el pelaje por capas solo aparece con calidad alta y halo ≥ 0,5, se compila al montar y no recompila al cambiar de lana", async ({ page }) => {
  const problems = watchConsole(page);
  // Calidad por omisión: ni pelaje ni su programa, aunque la lana sea mohair.
  await open(page);
  await call(page, (a) => a.select("fixture-b"));
  await call(page, (a) => a.looksToPaint("mohair"));
  let s = await stats(page);
  expect(s.visor.quality).toBe("standard");
  expect(s.visor.furShells).toBe(0);
  expect(s.visor.programNames).not.toContain("loopita-fur");

  // Calidad alta.
  await open(page, "?calidad=alta");
  expect(await call(page, (a) => a.rendererOptions())).toEqual({ quality: "high", toneMapping: "canvas" });
  s = await stats(page);
  expect(s.visor.quality).toBe("high");
  expect(s.visor.programNames, "el pelaje se compila al montar").toContain("loopita-fur");
  expect(s.visor.programNames.filter((n) => n.startsWith("loopita-fiber")).sort()).toEqual(["loopita-fiber-relief", "loopita-fiber-smooth"]);
  const programs = s.visor.programs;

  await call(page, (a) => a.select("fixture-b"));
  const canvas = page.getByTestId("visor-3d-lienzo");
  const capas: Record<string, number> = {};
  for (const fiber of ["algodon", "lana-mohair", "alpaca", "mohair"]) {
    await call(page, (a, f) => a.looksToPaint(f), fiber);
    s = await stats(page);
    capas[fiber] = s.visor.furShells;
  }
  console.log(`[r4] capas de pelaje por lana: ${JSON.stringify(capas)}`);
  // Algodón (halo 0) y 70/30 lana y mohair (halo 0,3): sin pelaje. Alpaca (0,5): el mínimo. Mohair (1): el máximo.
  expect(capas.algodon).toBe(0);
  expect(capas["lana-mohair"]).toBe(0);
  expect(capas.alpaca).toBeGreaterThan(0);
  expect(capas.mohair).toBeGreaterThan(capas.alpaca!);
  expect(s.visor.furMeshes).toBeGreaterThan(0);
  const withFur = await canvas.screenshot();
  // El A/B con el material base no dibuja pelaje; al volver, vuelve.
  await call(page, (a) => a.setVariant("base"));
  expect((await stats(page)).visor.furShells).toBe(0);
  await call(page, (a) => a.setVariant("fiber"));
  expect((await stats(page)).visor.furShells).toBe(capas.mohair);
  // De espaldas y en smooth (sin pelaje), sin errores.
  await call(page, (a) => a.viewFrom(180));
  await call(page, (a) => a.setLod("smooth"));
  expect((await stats(page)).visor.furShells).toBe(0);
  await call(page, (a) => a.setLod("relief"));
  await call(page, (a) => a.viewFrom(180));
  const cost = await call(page, (a) => a.renderCost(10));
  console.log(`[r4] frame con pelaje (SwiftShader, fixture B, mohair): p50 ${cost.p50.toFixed(1)} ms`);
  // Cambiar de lana no recompila (salvo los programas del A/B, que se compilan al elegirlo).
  const after = await stats(page);
  expect(after.visor.programNames.filter((n) => !n.startsWith("loopita-base")).length).toBe(programs);
  expect(withFur.length).toBeGreaterThan(0);
  expect(problems, problems.join("\n")).toEqual([]);
});

test("R4: brillo de la hebra, destellos de lurex y la variante física dibujan sin errores de WebGL", async ({ page }) => {
  const problems = watchConsole(page);
  await open(page);
  await call(page, (a) => a.select("cilindro"));
  const canvas = page.getByTestId("visor-3d-lienzo");
  const shots: Buffer[] = [];
  for (const fiber of ["seda", "lurex", "algodon-lurex", "mohair", "algodon"]) {
    await call(page, (a, f) => a.looksToPaint(f), fiber);
    shots.push(await canvas.screenshot());
  }
  // Seda y lurex no dan la misma imagen que el algodón (brillo de la hebra, destellos).
  expect(Buffer.compare(shots[0]!, shots[4]!)).not.toBe(0);
  expect(Buffer.compare(shots[1]!, shots[4]!)).not.toBe(0);
  // Borde abierto desde arriba (relieve propio del borde) y de espaldas.
  await call(page, (a) => a.viewFrom(0, 50));
  await call(page, (a) => a.viewFrom(180));
  await call(page, (a) => a.setLod("smooth"));
  await call(page, (a) => a.setLod("relief"));
  // A/B físico: `sheen` en lugar del borde de Fresnel. Compila al elegirlo y vuelve al material del visor.
  const before = await stats(page);
  await call(page, (a) => a.setVariant("sheen"));
  await call(page, (a) => a.looksToPaint("mohair"));
  await canvas.screenshot();
  const sheen = await stats(page);
  expect(sheen.visor.programNames).toContain("loopita-sheen-relief");
  expect(sheen.visor.programNames).not.toContain("loopita-sheen-smooth");
  await call(page, (a) => a.setVariant("fiber"));
  expect(before.visor.programNames).not.toContain("loopita-sheen-relief");
  expect(problems, problems.join("\n")).toEqual([]);
});
