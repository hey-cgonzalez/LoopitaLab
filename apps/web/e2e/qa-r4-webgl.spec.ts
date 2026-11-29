import { expect, test } from "@playwright/test";
import type { Visor3dDevApi } from "../src/app/dev/visor-3d/VisorDemo.tsx";

/*
 * QA de R4 ("Material y halo"), WebGL por software (proyecto `webgl`). Lo que `r4-material-webgl.spec.ts` no cubría:
 *
 * - cambiar la calidad en caliente (la casilla de `/dev/visor-3d` vuelve a montar el visor): de estándar a alta y de
 *   vuelta, sin errores de WebGL y con la cuenta de programas de antes al volver;
 * - el pelaje con copias de partes (muñeco): una malla de pelaje por malla de parte, y `pick` igual con y sin pelaje;
 * - las lanas con lurex no compilan programas nuevos con la calidad estándar (2 + 4 al montar, igual después).
 */
type Api = Visor3dDevApi;
type Stats = { visor: { quality: string; furShells: number; furMeshes: number; meshes: number; programs: number; programNames: string[]; contactShadowBakes: number } };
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

async function waitQuality(page: import("@playwright/test").Page, quality: "standard" | "high") {
  await page.waitForFunction(
    (q) => {
      const api = window.__loopitaVisor3d;
      return api?.ready === true && (api.stats() as { visor: { quality: string } }).visor.quality === q;
    },
    quality,
    { timeout: 60_000 },
  );
}

test("QA R4: la calidad cambia en caliente (vuelve a montar) sin errores, y al volver a estándar no queda pelaje ni su programa", async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto("/dev/visor-3d");
  await waitQuality(page, "standard");
  await call(page, (a) => a.flatToPaint(false));
  const s0 = await stats(page);
  expect(s0.visor.programNames).not.toContain("loopita-fur");
  const programs0 = s0.visor.programs;

  const box = page.getByTestId("visor-3d-calidad-alta");
  await box.check();
  await waitQuality(page, "high");
  await call(page, (a) => a.flatToPaint(false));
  await call(page, (a) => a.select("muneco"));
  await call(page, (a) => a.looksToPaint("mohair"));
  const high = await stats(page);
  expect(high.visor.programNames).toContain("loopita-fur");
  expect(high.visor.furShells).toBeGreaterThan(0);
  // Una malla de pelaje por malla de parte (copias incluidas).
  expect(high.visor.furMeshes).toBe(high.visor.meshes);
  // `pick` no ve el pelaje: el centro del lienzo da la misma parte y vuelta con pelaje y sin él (material base).
  const withFur = await call(page, (a) => a.pickAt(0, 0));
  await call(page, (a) => a.setVariant("base"));
  const withoutFur = await call(page, (a) => a.pickAt(0, 0));
  await call(page, (a) => a.setVariant("fiber"));
  expect(withFur).toEqual(withoutFur);

  await box.uncheck();
  await waitQuality(page, "standard");
  await call(page, (a) => a.flatToPaint(false));
  const back = await stats(page);
  expect(back.visor.programNames).not.toContain("loopita-fur");
  expect(back.visor.furShells).toBe(0);
  expect(back.visor.furMeshes).toBe(0);
  expect(back.visor.programs).toBe(programs0);
  expect(problems, problems.join("\n")).toEqual([]);
});

test("QA R4: con calidad estándar, las lanas con lurex no compilan programas nuevos ni hornean la sombra", async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto("/dev/visor-3d");
  await waitQuality(page, "standard");
  await call(page, (a) => a.flatToPaint(false));
  await call(page, (a) => a.select("fixture-b"));
  const before = await stats(page);
  expect(before.visor.programNames.filter((n) => n.startsWith("loopita-fiber")).sort()).toEqual(["loopita-fiber-relief", "loopita-fiber-smooth"]);
  for (const fiber of ["lurex", "algodon-lurex", "seda", "algodon"]) await call(page, (a, f) => a.looksToPaint(f), fiber);
  await call(page, (a) => a.hoverToPaint("#25A8A6"));
  await call(page, (a) => a.hoverToPaint(null));
  const after = await stats(page);
  expect(after.visor.programs).toBe(before.visor.programs);
  expect(after.visor.contactShadowBakes).toBe(before.visor.contactShadowBakes);
  expect(problems, problems.join("\n")).toEqual([]);
});
