import { expect, test } from "@playwright/test";
import type { Visor3dDevApi } from "../src/app/dev/visor-3d/VisorDemo.tsx";

/*
 * QA de R3 ("punto bajo convincente"), WebGL por software (proyecto `webgl`). `webgl.spec.ts` comprueba los dos
 * programas al montar y "neutro = base", pero no lee la consola: si el sombreador del parallax o la cavidad no
 * compilara en algún nivel de detalle, `three` lo informa con `console.error` y la prueba solo lo notaría de forma
 * indirecta. Aquí se recorren las fibras (presencia de fibra > 0: parallax y variación por punto activos), los dos
 * niveles de detalle y vistas de lado y de espaldas, y se exige consola sin errores de WebGL ni de programas.
 */
type Api = Visor3dDevApi;
const call = <T, A = undefined>(page: import("@playwright/test").Page, fn: (api: Api, arg: A) => T | Promise<T>, arg?: A) =>
  page.evaluate(({ src, arg: x }) => (0, eval)(`(${src})`)(window.__loopitaVisor3d, x), { src: fn.toString(), arg: arg as A }) as Promise<T>;

const GL_PROBLEM = /WebGLProgram|Shader Error|shader|GL_INVALID|INVALID_OPERATION|INVALID_VALUE|INVALID_ENUM|WebGL: /i;

test("QA R3: relieve con parallax y cavidad sin errores de WebGL en las fibras, los dos niveles de detalle y de lado o de espaldas", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (m) => {
    if ((m.type() === "error" || m.type() === "warning") && GL_PROBLEM.test(m.text())) problems.push(`${m.type()}: ${m.text().slice(0, 400)}`);
  });
  page.on("pageerror", (e) => problems.push(`excepción no capturada: ${e.message}`));
  await page.goto("/dev/visor-3d");
  await page.waitForFunction(() => window.__loopitaVisor3d?.ready === true, null, { timeout: 60_000 });
  await call(page, (a) => a.flatToPaint(false));
  await call(page, (a) => a.select("fixture-b"));
  const canvas = page.getByTestId("visor-3d-lienzo");

  await call(page, (a) => a.setLod("relief"));
  await call(page, (a) => a.flatToPaint(true));
  const neutral = await canvas.screenshot();
  await call(page, (a) => a.flatToPaint(false));
  for (const fiber of ["acrilico", "lana-mohair", "seda", "mohair", "algodon"]) await call(page, (a, f) => a.looksToPaint(f), fiber);
  const fiberRelief = await canvas.screenshot();
  // Con fibra, el relieve (variación por punto, parallax, halo) cambia la imagen frente al aspecto neutro.
  expect(Buffer.compare(neutral, fiberRelief), "con fibra la imagen difiere de la neutra").not.toBe(0);

  // De lado (en el contorno de la pieza el ángulo es rasante y el parallax llega a su tope) y de espaldas (cara de atrás, tbn volteado).
  for (const deg of [80, 180, 280]) await call(page, (a, d) => a.viewFrom(d), deg);
  await call(page, (a) => a.setLod("smooth"));
  await canvas.screenshot();
  await call(page, (a) => a.setLod("relief"));
  await canvas.screenshot();

  const s = (await page.evaluate(() => window.__loopitaVisor3d!.stats())) as { visor: { programNames: string[] } };
  expect(s.visor.programNames.filter((n) => n.startsWith("loopita-fiber")).sort()).toEqual(["loopita-fiber-relief", "loopita-fiber-smooth"]);
  expect(problems, problems.join("\n")).toEqual([]);
});
