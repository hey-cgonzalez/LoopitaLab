import { expect, test, type Page } from "@playwright/test";
import type { Visor3dDevApi } from "../src/app/dev/visor-3d/VisorDemo.tsx";

/*
 * QA de R5 (relleno estimado y asimetría, ADR 0015), WebGL por software (proyecto `webgl`), en `/dev/visor-3d`:
 *
 * - `pick` sobre la pieza inflada es estable: la misma rejilla de rayos da las mismas partes y vueltas antes y después
 *   de pasar por "off" (la malla y su esfera de `bounds` se suben enteras al volver);
 * - `offParts` en caliente: apagar una parte del escenario de referencia rearma y sube solo esa parte, sin programas
 *   nuevos, y volver a encenderla deja los mismos píxeles;
 * - el selector A/B de la página se usa con el teclado.
 */
type Stats = { visor: { programs: number; partsUploaded: number; contactShadowPending: boolean }; controlador: { partsBuilt: number } };
type Status = { stuffing: Array<{ partId: string; state: string }> };
const call = <T, A = undefined>(page: Page, fn: (api: Visor3dDevApi, arg: A) => T | Promise<T>, arg?: A) =>
  page.evaluate(({ src, arg: x }) => (0, eval)(`(${src})`)(window.__loopitaVisor3d, x), { src: fn.toString(), arg: arg as A }) as Promise<T>;
const stats = (page: Page) => page.evaluate(() => window.__loopitaVisor3d!.stats()) as Promise<Stats>;
const status = (page: Page) => page.evaluate(() => window.__loopitaVisor3d!.status()) as Promise<Status>;
const settle = async (page: Page) => expect.poll(async () => (await stats(page)).visor.contactShadowPending).toBe(false);

async function open(page: Page, query = "") {
  await page.goto(`/dev/visor-3d${query}`);
  await page.waitForFunction(() => window.__loopitaVisor3d?.ready === true, null, { timeout: 60_000 });
  await call(page, (a) => a.flatToPaint(false));
}

const grid = (page: Page) =>
  call(page, (a) => {
    const out: string[] = [];
    for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
      const h = a.pickAt(i / 7, j / 7);
      out.push(h ? `${h.partId}:${h.roundIndex}` : "-");
    }
    return out;
  });

test("QA R5: pick sobre la pieza inflada es estable al pasar por 'off' y vuelve a los mismos puntos", async ({ page }) => {
  await open(page, "?relleno=auto");
  await call(page, (a) => a.select("fixture-a"));
  await settle(page);
  expect((await status(page)).stuffing).toEqual([{ partId: "cuerpo", state: "inflated" }]);
  const auto1 = await grid(page);
  const hits = auto1.filter((x) => x !== "-").length;
  expect(hits, "la rejilla toca la pieza").toBeGreaterThan(20);
  expect(auto1.filter((x) => x !== "-").every((x) => x.startsWith("cuerpo:"))).toBe(true);
  await call(page, (a) => a.setStuffing("off"));
  await settle(page);
  const off = await grid(page);
  await call(page, (a) => a.setStuffing("auto"));
  await settle(page);
  expect(await grid(page)).toEqual(auto1);
  console.log(`[qa-r5] rejilla de pick: ${hits} toques con relleno, ${off.filter((x) => x !== "-").length} sin relleno, ${auto1.filter((x, i) => x !== off[i]).length} rayos distintos`);
});

test("QA R5: offParts en caliente rearma y sube solo esa parte, sin programas nuevos; encenderla de vuelta deja los mismos píxeles", async ({ page }) => {
  await open(page, "?relleno=auto");
  await call(page, (a) => a.select("referencia"));
  await settle(page);
  const canvas = page.getByTestId("visor-3d-lienzo");
  const before = await canvas.screenshot();
  const s0 = await stats(page);
  await call(page, (a) => a.setStuffing("auto", ["oreja"]));
  await settle(page);
  const s1 = await stats(page);
  const st = (await status(page)).stuffing;
  expect(st.find((x) => x.partId === "oreja")!.state).toBe("off");
  expect(st.filter((x) => x.partId !== "oreja").every((x) => x.state === "inflated")).toBe(true);
  expect(s1.controlador.partsBuilt - s0.controlador.partsBuilt, "solo la oreja se rearma").toBe(1);
  expect(s1.visor.partsUploaded - s0.visor.partsUploaded, "solo la oreja se sube").toBe(1);
  expect(s1.visor.programs).toBe(s0.visor.programs);
  await call(page, (a) => a.setStuffing("auto"));
  await settle(page);
  expect(Buffer.compare(before, await canvas.screenshot()), "los mismos píxeles al volver").toBe(0);
});

test("QA R5: el selector A/B del relleno se usa con el teclado", async ({ page }) => {
  await open(page);
  await call(page, (a) => a.select("fixture-a"));
  const select = page.getByTestId("visor-3d-relleno");
  await select.focus();
  // Búsqueda por la primera letra ("Automático"), que en Chromium cambia el valor del select cerrado en todas las plataformas.
  await page.keyboard.type("A");
  await expect.poll(async () => (await status(page)).stuffing).toEqual([{ partId: "cuerpo", state: "inflated" }]);
  await expect(select).toHaveValue("auto");
});
