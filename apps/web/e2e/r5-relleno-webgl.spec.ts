import { expect, test, type Page } from "@playwright/test";
import type { Visor3dDevApi } from "../src/app/dev/visor-3d/VisorDemo.tsx";

/*
 * R5, relleno estimado y asimetría (ADR 0015), WebGL por software (proyecto `webgl`), en `/dev/visor-3d` con el A/B
 * `setStuffing`:
 *
 * - R5-E1: "neutro = base" con una pieza inflada, 0 píxeles distintos;
 * - R5-E2 (parte de la CI): con la preferencia en "off", el escenario de referencia da los mismos píxeles antes y después
 *   de pasar por "auto" (la comparación contra `main` se hace con las capturas del README, fuera de la CI);
 * - R5-E3: `pick` sobre la pieza inflada; el muñeco con la cabeza inflada dibuja sin errores;
 * - R5-E4: cambiar la preferencia no compila programas;
 * - R5-E5: cambiar la preferencia da a lo más un horneado de la sombra, diferido;
 * - R5-E7: sin WebGL, siluetas (sin relleno) y sin estado de relleno;
 * - R5-P3 (parcial): latencia de cambiar la preferencia hasta el frame pintado, informada.
 *
 * R5-E6 (etiqueta "Relleno estimado", interruptores y "sin relleno" en las medidas) es de la interfaz del estudio
 * (frontend-editor), no de esta página.
 */
type Stats = { visor: { programs: number; programNames: string[]; contactShadowBakes: number; contactShadowPending: boolean; partsUploaded: number }; controlador: { buildScene: number; partsBuilt: number; partsKept: number } };
type Status = { stuffing: Array<{ partId: string; state: string }>; mode: string };
const call = <T, A = undefined>(page: Page, fn: (api: Visor3dDevApi, arg: A) => T | Promise<T>, arg?: A) =>
  page.evaluate(({ src, arg: x }) => (0, eval)(`(${src})`)(window.__loopitaVisor3d, x), { src: fn.toString(), arg: arg as A }) as Promise<T>;
const stats = (page: Page) => page.evaluate(() => window.__loopitaVisor3d!.stats()) as Promise<Stats>;
const status = (page: Page) => page.evaluate(() => window.__loopitaVisor3d!.status()) as Promise<Status>;

const GL_PROBLEM = /WebGLProgram|Shader Error|shader|GL_INVALID|INVALID_OPERATION|INVALID_VALUE|INVALID_ENUM|WebGL: /i;
function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (m) => {
    if ((m.type() === "error" || m.type() === "warning") && GL_PROBLEM.test(m.text())) problems.push(`${m.type()}: ${m.text().slice(0, 400)}`);
  });
  page.on("pageerror", (e) => problems.push(`excepción no capturada: ${e.message}`));
  return problems;
}

async function open(page: Page, query = "") {
  await page.goto(`/dev/visor-3d${query}`);
  await page.waitForFunction(() => window.__loopitaVisor3d?.ready === true, null, { timeout: 60_000 });
  await call(page, (a) => a.flatToPaint(false));
}

const settle = async (page: Page) => expect.poll(async () => (await stats(page)).visor.contactShadowPending, { message: "horneado pendiente" }).toBe(false);

test("R5-E1, E4 y E5: con relleno, neutro = base en 0 píxeles; cambiar la preferencia no compila y hornea a lo más una vez", async ({ page }) => {
  const problems = watchConsole(page);
  await open(page);
  await call(page, (a) => a.select("fixture-a"));
  await settle(page);
  const s0 = await stats(page);
  const canvas = page.getByTestId("visor-3d-lienzo");
  const offShot = await canvas.screenshot();
  expect((await status(page)).stuffing).toEqual([{ partId: "cuerpo", state: "off" }]);

  // A "auto": la pieza se infla; un solo armado de la parte, sin programas nuevos, a lo más un horneado diferido.
  await call(page, (a) => a.setStuffing("auto"));
  await settle(page);
  const s1 = await stats(page);
  expect((await status(page)).stuffing).toEqual([{ partId: "cuerpo", state: "inflated" }]);
  expect(s1.visor.programs, "R5-E4: no compila programas").toBe(s0.visor.programs);
  expect(s1.visor.contactShadowBakes - s0.visor.contactShadowBakes, "R5-E5: a lo más un horneado").toBeLessThanOrEqual(1);
  expect(s1.controlador.partsBuilt - s0.controlador.partsBuilt).toBe(1);
  const autoShot = await canvas.screenshot();
  expect(Buffer.compare(offShot, autoShot), "la pieza inflada se ve distinta").not.toBe(0);

  // Volver a "off": igual que al principio, también en píxeles.
  await call(page, (a) => a.setStuffing("off"));
  await settle(page);
  const s2 = await stats(page);
  expect(s2.visor.programs).toBe(s0.visor.programs);
  expect(s2.visor.contactShadowBakes - s1.visor.contactShadowBakes).toBeLessThanOrEqual(1);
  expect(Buffer.compare(offShot, await canvas.screenshot()), "off → auto → off vuelve a los mismos píxeles").toBe(0);

  // R5-E1: "neutro = base" con la pieza inflada.
  await call(page, (a) => a.setStuffing("auto"));
  await settle(page);
  await call(page, (a) => a.flatToPaint(true));
  const px = await call(page, (a) => a.neutralVsBase());
  console.log(`[r5] neutro frente a base, inflada: ${JSON.stringify(px)}`);
  expect(px.lit).toBeGreaterThan(px.pixels * 0.05);
  expect(px.differing).toBe(0);
  await call(page, (a) => a.flatToPaint(false));
  expect(problems, problems.join("\n")).toEqual([]);
});

test("R5-E2 y R5-P3: el escenario de referencia sin relleno no cambia al pasar por 'auto'; latencia de cambiar la preferencia", async ({ page }) => {
  const problems = watchConsole(page);
  await open(page);
  await call(page, (a) => a.select("referencia"));
  await settle(page);
  const canvas = page.getByTestId("visor-3d-lienzo");
  const before = await canvas.screenshot();
  const ms: number[] = [];
  for (let i = 0; i < 6; i++) {
    ms.push((await call(page, (a, m: "auto" | "off") => a.setStuffing(m), i % 2 === 0 ? "auto" : "off")).ms);
    await page.waitForTimeout(50);
  }
  const st = await status(page);
  expect(st.stuffing.every((x) => x.state === "off")).toBe(true);
  await settle(page);
  expect(Buffer.compare(before, await canvas.screenshot()), "sin relleno, los mismos píxeles").toBe(0);
  await call(page, (a) => a.setStuffing("auto"));
  expect((await status(page)).stuffing.every((x) => x.state === "inflated")).toBe(true);
  const sorted = [...ms].sort((a, b) => a - b);
  console.log(`[r5] cambiar la preferencia hasta el frame pintado (SwiftShader, escenario de referencia): ${ms.map((x) => x.toFixed(1)).join(", ")} ms; máximo ${sorted.at(-1)!.toFixed(1)}`);
  // En SwiftShader el frame del escenario cuesta decenas de ms; la cifra de R5-P3 (< 100 ms p95) es la del equipo de referencia.
  expect(sorted.at(-1)!).toBeLessThan(1_000);
  expect(problems, problems.join("\n")).toEqual([]);
});

test("R5-E3: pick sobre la pieza inflada; el muñeco con la cabeza inflada y orejas cosidas, y los hocicos asimétricos, dibujan sin errores", async ({ page }) => {
  const problems = watchConsole(page);
  await open(page, "?relleno=auto");
  await call(page, (a) => a.select("fixture-a"));
  expect((await status(page)).stuffing).toEqual([{ partId: "cuerpo", state: "inflated" }]);
  const hit = await call(page, (a) => a.pickAt(0, 0));
  expect(hit?.partId).toBe("cuerpo");
  expect(hit!.roundIndex).toBeGreaterThanOrEqual(0);
  await call(page, (a) => a.select("muneco"));
  const st = await status(page);
  const byPart = Object.fromEntries(st.stuffing.map((x) => [x.partId, x.state]));
  // Cuerpo (cilindro abierto), orejas y brazos abiertos: sin relleno. La cabeza (fixture B) es cerrada.
  expect(byPart).toEqual({ cuerpo: "open-end", cabeza: "inflated", oreja: "open-end", brazo: "open-end" });
  await call(page, (a) => a.viewFrom(90));
  await page.getByTestId("visor-3d-lienzo").screenshot();
  // Hocico cerrado con los aumentos de un lado: se infla (y solo así se corre hacia los aumentos).
  await call(page, (a) => a.select("hocico"));
  expect((await status(page)).stuffing).toEqual([{ partId: "hocico", state: "inflated" }]);
  await call(page, (a) => a.select("esfera-agrupada"));
  expect((await status(page)).stuffing).toEqual([{ partId: "esfera", state: "inflated" }]);
  expect(problems, problems.join("\n")).toEqual([]);
});

test("R5-E7: sin WebGL, siluetas sin relleno", async ({ page }) => {
  await page.goto("/dev/visor-3d?sinwebgl=1&relleno=auto");
  await expect(page.getByTestId("visor-3d-siluetas")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId("silueta").first()).toBeVisible();
});
