import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import type { Visor3dDevApi } from "../src/app/dev/visor-3d/VisorDemo.tsx";

/*
 * WebGL por software en la CI (T3, fase 4): comprueba que Chromium (con los flags de SwiftShader del proyecto
 * `webgl` de playwright.config.ts) entrega un contexto y dibuja. Es la base del E2E del visor 3D; no usa three.
 */
test("Chromium entrega un contexto WebGL y dibuja un triángulo", async ({ page }) => {
  await page.goto("/dev/webgl");
  const probe = page.getByTestId("webgl-probe");
  await expect(probe).toHaveAttribute("data-ready", "true");
  const context = await probe.getAttribute("data-context");
  const renderer = await probe.getAttribute("data-renderer");
  // El renderer queda en la salida: en la CI debe ser SwiftShader/SwANGLE; en local puede ser la GPU o Metal.
  console.log(`[webgl] contexto=${context} renderer=${renderer || "(no informado)"}`);
  test.info().annotations.push({ type: "renderer", description: renderer || "(no informado)" });
  expect(["webgl2", "webgl"]).toContain(context);
  // En la CI no hay GPU: si el renderer no es SwiftShader, los flags no se aplicaron y las mediciones del visor mentirían.
  if (process.env.CI) expect(renderer ?? "").toMatch(/swiftshader/i);
  await expect(probe).toHaveAttribute("data-drawn", "true");
});

/*
 * Visor 3D real (T11 de la fase 4; ADR 0010, secciones 5 a 8): `/dev/visor-3d` con `viewer-3d/three` y r3f, en
 * WebGL por software. Comprueba que dibuja, que cambiar aspectos, "Colores planos", la vista previa y el nivel de
 * detalle no recompilan (2 programas), la guardia de rendimiento (0 escenas y 0 atributos al cambiar aspectos),
 * que con aspectos neutros el píxel es el del material base (CA4-V8), el aviso de prototipo (CA4-V1), las siluetas
 * sin WebGL2 y con el contexto perdido (CA4-V5) y la degradación de la sección 6c. Adjunta capturas (CA4-V2, CA4-V8).
 */
type Api = Visor3dDevApi;
type Stats = {
  visor: { programs: number; programNames: string[]; calls: number; triangles: number; attributesMarked: number; stitches: number; mode: string; lod: string; contactShadowBakes: number; contactShadow: boolean; environment: boolean; lastContactShadowMs: number; contactShadowPending: boolean };
  controlador: { buildScene: number; partsBuilt: number; partsRecolored: number };
};
/** Programas de la escena (R1): la sombra de contacto (`SCENERY_PROGRAM_NAMES` de `viewer-3d/three`). */
const SCENERY_PROGRAMS = ["loopita-contact-blur-h", "loopita-contact-blur-v", "loopita-contact-depth", "loopita-contact-plane"];

async function openViewer(page: import("@playwright/test").Page, query = "") {
  await page.goto(`/dev/visor-3d${query}`);
  await page.waitForFunction(() => window.__loopitaVisor3d?.ready === true, null, { timeout: 60_000 });
  await page.evaluate(() => window.__loopitaVisor3d!.flatToPaint(false));
}
const stats = (page: import("@playwright/test").Page) => page.evaluate(() => window.__loopitaVisor3d!.stats()) as Promise<Stats>;
/** Corre `fn(api, arg)` en la página. `fn` no puede usar variables de la prueba: lo que necesite va en `arg`. */
const call = <T, A = undefined>(page: import("@playwright/test").Page, fn: (api: Api, arg: A) => T | Promise<T>, arg?: A) =>
  page.evaluate(({ src, arg: x }) => (0, eval)(`(${src})`)(window.__loopitaVisor3d, x), { src: fn.toString(), arg: arg as A }) as Promise<T>;

test("visor 3D: dibuja, el aviso de prototipo está visible y cambiar el aspecto no recompila", async ({ page }) => {
  await openViewer(page);
  const notice = page.getByTestId("visor-3d-aviso");
  await expect(notice).toBeVisible();
  await expect(notice).toContainText("redondea la pieza y puede cambiar sus medidas");
  // C3 de T21: "ganchillo" en crochet .
  await expect(notice).toContainText(/teje una muestra con tu ganchillo/);
  await expect(notice.getByRole("button")).toHaveCount(0); // no se puede cerrar
  await expect(page.getByTestId("visor-3d-medidas")).toContainText("estimación");

  const s0 = await stats(page);
  console.log(`[visor-3d] programas al montar: ${s0.visor.programs} ${JSON.stringify(s0.visor.programNames)}`);
  // R1: dos programas del material (relief y smooth) más los cuatro de la sombra de contacto, todos al montar.
  expect(s0.visor.programNames.filter((n) => n.startsWith("loopita-fiber")).sort()).toEqual(["loopita-fiber-relief", "loopita-fiber-smooth"]);
  expect(s0.visor.programNames.filter((n) => n.startsWith("loopita-contact")).sort()).toEqual(SCENERY_PROGRAMS);
  expect(s0.visor.programs).toBe(2 + SCENERY_PROGRAMS.length);
  expect(s0.visor.environment).toBe(true);
  expect(s0.visor.contactShadow).toBe(true);
  expect(s0.visor.stitches).toBe(1_800);
  expect(s0.visor.triangles).toBeGreaterThan(3_000);

  // Dibuja de verdad: con aspectos neutros, píxeles distintos del fondo, iguales a los del material base (CA4-V8).
  await call(page, (a) => a.select("fixture-b"));
  await call(page, (a) => a.flatToPaint(true));
  const px = await call(page, (a) => a.neutralVsBase());
  console.log(`[visor-3d] neutro frente a base: ${JSON.stringify(px)}`);
  expect(px.lit).toBeGreaterThan(px.pixels * 0.05);
  expect(px.differing).toBe(0);
  await call(page, (a) => a.flatToPaint(false));
  // El A/B creó los programas del material base: se cuentan desde aquí.
  const base = (await stats(page)).visor.programs;

  const before = await stats(page);
  for (const fiber of ["acrilico", "lana-mohair", "seda", "mohair", "algodon"]) await call(page, (a, f) => a.looksToPaint(f), fiber);
  await call(page, (a) => a.looksToPaint("algodon", "#BA222C"));
  await call(page, (a) => a.flatToPaint(true));
  await call(page, (a) => a.flatToPaint(false));
  await call(page, (a) => a.hoverToPaint("#25A8A6"));
  await call(page, (a) => a.hoverToPaint(null));
  const after = await stats(page);
  expect(after.visor.programs).toBe(base);
  // R1: aspectos, Colores planos y la vista previa no hornean la sombra de contacto.
  expect(after.visor.contactShadowBakes).toBe(before.visor.contactShadowBakes);
  // Guardia de rendimiento (sección 6b): 0 escenas, 0 mallas y 0 atributos al cambiar aspectos.
  expect(after.controlador.buildScene).toBe(before.controlador.buildScene);
  expect(after.visor.attributesMarked).toBe(before.visor.attributesMarked);

  // El nivel de detalle usa los dos programas compilados al montar.
  await call(page, (a) => a.setLod("smooth"));
  await call(page, (a) => a.setLod("relief"));
  expect((await stats(page)).visor.programs).toBe(base);

  // Cambiar la lana de una vuelta: recolorea, sin reconstruir la malla.
  await call(page, (a) => a.select("fixture-a"));
  const r0 = await stats(page);
  await call(page, (a) => a.recolorToPaint());
  const r1 = await stats(page);
  expect(r1.controlador.partsBuilt).toBe(r0.controlador.partsBuilt);
  expect(r1.controlador.partsRecolored).toBe(r0.controlador.partsRecolored + 1);
  expect(r1.visor.contactShadowBakes, "recolorear no hornea la sombra").toBe(r0.visor.contactShadowBakes);
  // Cambiar la forma sí la hornea, pero fuera de la edición: cuando el hilo queda libre (R1-15). Ediciones seguidas
  // se juntan, así que hay entre 1 y 6 horneados, y ninguno queda pendiente al final.
  const ms: number[] = [];
  for (let i = 0; i < 6; i++) {
    await call(page, (a) => a.editToPaint());
    ms.push((await stats(page)).visor.lastContactShadowMs);
  }
  await expect.poll(async () => (await stats(page)).visor.contactShadowPending, { message: "horneado pendiente" }).toBe(false);
  const baked = (await stats(page)).visor.contactShadowBakes - r0.visor.contactShadowBakes;
  expect(baked).toBeGreaterThanOrEqual(1);
  expect(baked).toBeLessThanOrEqual(6);
  console.log(`[r1] horneados para 6 ediciones: ${baked}`);
  console.log(`[r1] horneado de la sombra (CPU, ms): ${ms.map((x) => x.toFixed(2)).join(", ")}`);
});

/*
 * Calibración de la exposición (R1, enmienda R1-14): el color percibido de la pieza tiene que parecerse al de la lana
 * que la usuaria eligió, así que la escena nueva no puede aclarar ni oscurecer los colores frente al visor anterior.
 * `pieceColor` promedia en CIELAB solo los píxeles de cada parte (por `pick`, sin bordes, fondo ni sombra). La
 * referencia es la medición del visor de `main` (HemisphereLight + direccional) con las mismas escenas, el
 * 2026-11-28 en SwiftShader. Criterio: ΔE2000 ≤ 4 por parte y ≤ 3 de promedio. Con R1 sin calibrar daba 9,7 de
 * promedio (el crudo casi blanco); calibrado, 1,3. Las tolerancias dejan lugar a las diferencias de
 * rasterización entre SwiftShader local y la CI (el muestreo es por grilla y el promedio tiene miles de píxeles), y
 * una regresión de exposición se detecta: con las tres luces un 17 % más fuertes, el promedio da 3,5 y el
 * rosado 4,6 (no pasa); un 17 % más débiles, 2,8 de promedio y 3,4 de máximo (al límite).
 */
const EXPOSURE_REFERENCE: Record<string, [number, number, number]> = {
  "fixture-a/cuerpo": [75.01, -0.59, 11.19],
  "panel/panel": [65.03, 24.31, 2.03],
  "muneco/brazo": [6.8, 3.8, -14.0],
  "muneco/cabeza": [74.88, -0.51, 11.16],
  "muneco/cuerpo": [75.39, -0.59, 11.25],
  "muneco/oreja": [64.39, 24.13, 1.94],
};

/** ΔE2000 (Sharma, Wu y Dalal, 2005). */
function deltaE2000([L1, a1, b1]: number[], [L2, a2, b2]: number[]): number {
  const rad = Math.PI / 180;
  const C1 = Math.hypot(a1!, b1!);
  const C2 = Math.hypot(a2!, b2!);
  const Cb7 = ((C1 + C2) / 2) ** 7;
  const G = 0.5 * (1 - Math.sqrt(Cb7 / (Cb7 + 25 ** 7)));
  const a1p = a1! * (1 + G);
  const a2p = a2! * (1 + G);
  const C1p = Math.hypot(a1p, b1!);
  const C2p = Math.hypot(a2p, b2!);
  const hue = (b: number, a: number) => {
    const v = Math.atan2(b, a) / rad;
    return v < 0 ? v + 360 : v;
  };
  const h1 = hue(b1!, a1p);
  const h2 = hue(b2!, a2p);
  let dh = h2 - h1;
  if (C1p * C2p === 0) dh = 0;
  else if (dh > 180) dh -= 360;
  else if (dh < -180) dh += 360;
  const dL = L2! - L1!;
  const dC = C2p - C1p;
  const dH = 2 * Math.sqrt(C1p * C2p) * Math.sin((dh / 2) * rad);
  const Lb = (L1! + L2!) / 2;
  const Cbp = (C1p + C2p) / 2;
  let hb = h1 + h2;
  if (C1p * C2p !== 0) {
    hb = Math.abs(h1 - h2) > 180 ? (h1 + h2 + 360) / 2 : (h1 + h2) / 2;
    if (hb >= 360) hb -= 360;
  }
  const T = 1 - 0.17 * Math.cos((hb - 30) * rad) + 0.24 * Math.cos(2 * hb * rad) + 0.32 * Math.cos((3 * hb + 6) * rad) - 0.2 * Math.cos((4 * hb - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hb - 275) / 25) ** 2));
  const RC = 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7));
  const SL = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2);
  const SC = 1 + 0.045 * Cbp;
  const SH = 1 + 0.015 * Cbp * T;
  const RT = -Math.sin(2 * dTheta * rad) * RC;
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}

test("visor 3D: la exposición conserva el color de la lana (calibración R1, ΔE2000 contra el visor anterior)", async ({ page }) => {
  await openViewer(page);
  const rows: string[] = [];
  const errors: number[] = [];
  for (const key of ["fixture-a", "panel", "muneco"]) {
    await call(page, (a, k) => a.select(k), key);
    const parts = await call(page, (a) => a.pieceColor(3));
    for (const p of parts) {
      const ref = EXPOSURE_REFERENCE[`${key}/${p.partId}`];
      expect(ref, `referencia de ${key}/${p.partId}`).toBeDefined();
      expect(p.n, `${key}/${p.partId}: píxeles medidos`).toBeGreaterThan(100);
      const d = deltaE2000(ref!, p.lab);
      errors.push(d);
      rows.push(`${key}/${p.partId}: Lab ${p.lab.map((x) => x.toFixed(1)).join(" ")} ΔE00 ${d.toFixed(2)}`);
      expect(d, `${key}/${p.partId}: ΔE2000 contra la referencia`).toBeLessThanOrEqual(4);
    }
  }
  console.log(`[exposicion]\n${rows.join("\n")}`);
  expect(errors.length).toBe(Object.keys(EXPOSURE_REFERENCE).length);
  const mean = errors.reduce((s, x) => s + x, 0) / errors.length;
  expect(mean, "ΔE2000 medio").toBeLessThanOrEqual(3);
});

/*
 * Escena e iluminación (R1): la luz principal queda fija en el mundo, así que el lado de atrás lo iluminan el relleno
 * y el entorno. De espaldas, la pieza no puede quedar negra: su brillo medio es al menos la mitad del de frente. Bajo
 * la pieza, la sombra de contacto oscurece el suelo y no toca el fondo de las esquinas.
 */
test("visor 3D: de espaldas la pieza no queda negra y la sombra de contacto está bajo la pieza (R1)", async ({ page }, info) => {
  await openViewer(page);
  await call(page, (a) => a.select("fixture-b"));
  await call(page, (a, hex) => a.looksToPaint("algodon", hex), CALIBRATION_HEX);
  const canvas = page.getByTestId("visor-3d-lienzo");
  const front = await canvas.screenshot();
  await call(page, (a) => a.viewFrom(180));
  const back = await canvas.screenshot();
  await call(page, (a) => a.viewFrom(180));
  await info.attach("r1-frente.png", { body: front, contentType: "image/png" });
  await info.attach("r1-espaldas.png", { body: back, contentType: "image/png" });
  const mf = await lookMetrics(page, front);
  const mb = await lookMetrics(page, back);
  console.log(`[r1] frente ${JSON.stringify(mf)} espaldas ${JSON.stringify(mb)}`);
  expect(mf.mean).toBeGreaterThan(20);
  expect(mb.mean, "de espaldas, brillo medio de la pieza").toBeGreaterThan(mf.mean * 0.5);

  const floor = await floorMetrics(page, front);
  console.log(`[r1] suelo ${JSON.stringify(floor)}`);
  expect(floor.bottom, "la pieza se ve").toBeGreaterThan(0);
  expect(floor.below, "la sombra oscurece el suelo bajo la pieza").toBeLessThan(floor.bg - 15);
  expect(Math.abs(floor.corner - floor.bg), "las esquinas siguen siendo fondo").toBeLessThan(2);
});

/*
 * QA de R1: al perder y recuperar el contexto, `three` vuelve a crear los destinos vacíos. El renderer rehace el
 * entorno y hornea la sombra una vez (no es una edición): la pieza no queda sin entorno (más oscura) ni sin sombra.
 * En siluetas no se hornea nada y la sombra se oculta.
 */
test("visor 3D: tras perder y recuperar el contexto vuelven el entorno y la sombra de contacto; en siluetas no se hornea (R1)", async ({ page }, info) => {
  await openViewer(page);
  await call(page, (a) => a.select("fixture-b"));
  await call(page, (a, hex) => a.looksToPaint("algodon", hex), CALIBRATION_HEX);
  const canvas = page.getByTestId("visor-3d-lienzo");
  const before = await canvas.screenshot();
  const s0 = await stats(page);
  expect(s0.visor.contactShadow).toBe(true);

  expect(await call(page, (a) => a.loseContext())).toBe(true);
  await expect(canvas).toHaveAttribute("data-lost", "true");
  await call(page, (a) => a.restoreContext());
  await expect(canvas).toHaveAttribute("data-lost", "false");
  await call(page, (a) => a.viewFrom(0)); // dibuja un frame con el contexto nuevo
  const s1 = await stats(page);
  expect(s1.visor.environment, "entorno puesto otra vez").toBe(true);
  expect(s1.visor.contactShadow, "sombra visible otra vez").toBe(true);
  expect(s1.visor.contactShadowBakes, "un solo horneado al restaurar").toBe(s0.visor.contactShadowBakes + 1);
  expect(s1.controlador.buildScene, "restaurar no rearma la escena").toBe(s0.controlador.buildScene);
  const after = await canvas.screenshot();
  await info.attach("r1-antes-de-perder.png", { body: before, contentType: "image/png" });
  await info.attach("r1-restaurado.png", { body: after, contentType: "image/png" });
  const mb = await lookMetrics(page, before);
  const ma = await lookMetrics(page, after);
  console.log(`[r1-qa] antes ${JSON.stringify(mb)} restaurado ${JSON.stringify(ma)}`);
  expect(Math.abs(ma.mean - mb.mean), "mismo brillo medio de la pieza (el entorno volvió)").toBeLessThan(3);
  const fb = await floorMetrics(page, before);
  const fa = await floorMetrics(page, after);
  console.log(`[r1-qa] suelo antes ${JSON.stringify(fb)} restaurado ${JSON.stringify(fa)}`);
  expect(fa.bottom).toBeGreaterThan(0);
  expect(fa.below, "la sombra horneada otra vez oscurece el suelo").toBeLessThan(fa.bg - 15);
  expect(Math.abs(fa.below - fb.below), "la misma sombra que antes").toBeLessThan(3);

  // Siluetas: no se hornea ni se ve la sombra; al volver, se hornea una vez.
  await call(page, (a) => a.select("tope"));
  await expect(page.getByTestId("visor-3d-siluetas")).toBeVisible();
  const s2 = await stats(page);
  expect(s2.visor.mode).toBe("silhouettes");
  expect(s2.visor.contactShadow).toBe(false);
  expect(s2.visor.contactShadowBakes).toBe(s1.visor.contactShadowBakes);
  await call(page, (a) => a.select("fixture-b"));
  await expect(page.getByTestId("visor-3d-siluetas")).toHaveCount(0);
  const s3 = await stats(page);
  expect(s3.visor.contactShadow).toBe(true);
  expect(s3.visor.contactShadowBakes).toBe(s2.visor.contactShadowBakes + 1);
});

test("visor 3D: degradación fuera de los límites y siluetas (secciones 6c y 8; CA4-V5)", async ({ page }) => {
  await openViewer(page);
  await call(page, (a) => a.select("grande"));
  await expect(page.getByTestId("visor-3d-actualizando")).toHaveCount(0, { timeout: 30_000 });
  const st = (await call(page, (a) => a.status())) as { mode: string; policy: { lod: string; maxPixelRatio: number } };
  expect(st.mode).toBe("degraded");
  expect(st.policy).toMatchObject({ lod: "smooth", maxPixelRatio: 1 });
  await expect(page.getByText("supera los puntos recomendados")).toBeVisible();

  const builds = (await stats(page)).controlador.buildScene;
  await call(page, (a) => a.select("tope"));
  await expect(page.getByTestId("visor-3d-siluetas")).toBeVisible();
  const top = await stats(page);
  expect(top.controlador.buildScene).toBe(builds); // sobre el tope no se arma ninguna malla
  expect(top.visor.mode).toBe("silhouettes");
  await expect(page.getByTestId("visor-3d-aviso")).toBeVisible();

  await call(page, (a) => a.select("fixture-b"));
  await expect(page.getByTestId("visor-3d-siluetas")).toHaveCount(0);
  expect(await call(page, (a) => a.loseContext())).toBe(true);
  await expect(page.getByTestId("visor-3d-lienzo")).toHaveAttribute("data-lost", "true");
  await expect(page.getByTestId("visor-3d-siluetas")).toBeVisible();
  await expect(page.getByTestId("visor-3d-siluetas")).toContainText("el halo y el brillo solo se ven en la vista 3D");
  await call(page, (a) => a.restoreContext());
  await expect(page.getByTestId("visor-3d-lienzo")).toHaveAttribute("data-lost", "false");
});

test("visor 3D: sin WebGL2 muestra las siluetas con el aviso", async ({ page }) => {
  await page.goto("/dev/visor-3d?sinwebgl=1");
  await expect(page.getByTestId("visor-3d-siluetas")).toBeVisible();
  await expect(page.getByTestId("visor-3d-siluetas").locator("svg")).toHaveCount(1);
  await expect(page.getByTestId("visor-3d-aviso")).toBeVisible();
  await expect(page.getByText("no tiene WebGL 2")).toBeVisible();
});

test("visor 3D: capturas de los patrones de referencia y de las fibras (CA4-V2, CA4-V8)", async ({ page }, info) => {
  await openViewer(page);
  const canvas = page.getByTestId("visor-3d-lienzo");
  // Con E2E_CAPTURAS_DIR, las capturas también se guardan como archivos (para el PR y la revisión de T11c).
  const dir = process.env.E2E_CAPTURAS_DIR;
  if (dir) mkdirSync(dir, { recursive: true });
  const shot = async (name: string) => {
    const body = await canvas.screenshot();
    if (dir) writeFileSync(join(dir, name), body);
    await info.attach(name, { body, contentType: "image/png" });
  };
  for (const key of ["fixture-b", "fixture-a", "cilindro", "panel", "colores", "ondula", "muneco"]) {
    await call(page, (a, k) => a.select(k), key);
    await page.waitForTimeout(150);
    await shot(`visor-3d-${key}.png`);
  }
  await call(page, (a) => a.select("fixture-b"));
  for (const fiber of ["algodon", "acrilico", "lana-mohair", "seda"]) {
    await call(page, (a, f) => a.looksToPaint(f), fiber);
    await page.waitForTimeout(100);
    await shot(`visor-3d-fibra-${fiber}.png`);
  }
  await call(page, (a) => a.flatToPaint(true));
  await page.waitForTimeout(100);
  await shot("visor-3d-colores-planos.png");
});

/*
 * Calibración del aspecto por fibra (T11c de la fase 4; ADR 0010, sección 6b): las mismas lanas (mismo color, solo
 * cambia la composición) en el 3D (`/dev/visor-3d`) y en el 2D (`/dev/fibras-2d`). Con `E2E_CAPTURAS_DIR` guarda
 * `calib-3d-<lana>.png` y `calib-2d-<lana>.png` para compararlas.
 */
const CALIBRATION_HEX = "#BA222C";
const CALIBRATION_FIBERS = ["algodon", "acrilico", "lana-mohair", "seda", "algodon-lurex", "mohair"];

/** Suelo bajo la pieza roja de calibración (R1): fondo, fila más baja de la pieza, brillo justo debajo y una esquina. */
async function floorMetrics(page: import("@playwright/test").Page, png: Buffer) {
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const { data } = g.getImageData(0, 0, c.width, c.height);
    const at = (x: number, y: number) => {
      const i = (Math.floor(y) * c.width + Math.floor(x)) * 4;
      return [data[i]!, data[i + 1]!, data[i + 2]!];
    };
    const lum = ([r, gg, b]: number[]) => 0.2126 * r! + 0.7152 * gg! + 0.0722 * b!;
    const bg = lum(at(20, 20)); // lejos del borde redondeado del contenedor
    // Columna del centro: el píxel rojo más bajo es el borde de abajo de la pieza; justo debajo se ve el suelo.
    const x = c.width / 2;
    let bottom = -1;
    for (let y = 0; y < c.height; y++) {
      const [r, gg] = at(x, y);
      if (r! - gg! > 40) bottom = y;
    }
    const below: number[] = [];
    for (let y = bottom + 3; y < Math.min(c.height, bottom + 9); y++) below.push(lum(at(x, y)));
    return { bg, bottom, below: below.reduce((s, v) => s + v, 0) / Math.max(1, below.length), corner: lum(at(c.width - 20, c.height - 20)) };
  }, png.toString("base64"));
}

/** Métricas de una captura de una lana roja sobre fondo claro: brillo medio, brillo p98 (destellos), borde y contraste local. */
async function lookMetrics(page: import("@playwright/test").Page, png: Buffer) {
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const { data } = g.getImageData(0, 0, c.width, c.height);
    const W = c.width;
    const H = c.height;
    const lum = (i: number) => 0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!;
    const mask = new Uint8Array(W * H);
    for (let p = 0; p < W * H; p++) mask[p] = data[p * 4]! - data[p * 4 + 1]! > 40 ? 1 : 0;
    const R = 5;
    const ls: number[] = [];
    const edge: number[] = [];
    const core: number[] = [];
    let diff = 0;
    let nd = 0;
    for (let y = R; y < H - R; y++)
      for (let x = R; x < W - R; x++) {
        const p = y * W + x;
        if (!mask[p]) continue;
        const l = lum(p * 4);
        ls.push(l);
        const inner = mask[p - R] && mask[p + R] && mask[p - R * W] && mask[p + R * W];
        (inner ? core : edge).push(l);
        if (inner && mask[p + 1]) {
          diff += Math.abs(l - lum((p + 1) * 4));
          nd++;
        }
      }
    const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
    ls.sort((a, b) => a - b);
    return { mean: mean(ls), p98: ls[Math.floor(ls.length * 0.98)] ?? 0, edge: mean(edge), core: mean(core), contrast: nd ? diff / nd : 0 };
  }, png.toString("base64"));
}

test("calibración: capturas 3D y 2D de las mismas lanas (T11c, CA4-V8)", async ({ page }, info) => {
  const dir = process.env.E2E_CAPTURAS_DIR;
  if (dir) mkdirSync(dir, { recursive: true });
  const rows: string[] = [];
  const save = async (name: string, body: Buffer) => {
    if (dir) writeFileSync(join(dir, name), body);
    await info.attach(name, { body, contentType: "image/png" });
    const m = await lookMetrics(page, body);
    rows.push(`${name}: ${JSON.stringify(Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Math.round(v * 10) / 10])))}`);
  };
  await openViewer(page);
  await call(page, (a) => a.select("fixture-b"));
  const canvas = page.getByTestId("visor-3d-lienzo");
  // La esfera ocupa el centro del lienzo: se recorta para que el detalle del punto se vea.
  const shot3d = async () => {
    const box = (await canvas.boundingBox())!;
    return page.screenshot({ clip: { x: box.x + box.width / 2 - 165, y: box.y + box.height / 2 - 150, width: 330, height: 300 } });
  };
  for (const fiber of CALIBRATION_FIBERS) {
    await call(page, (a, a2) => a.looksToPaint(a2.f, a2.hex), { f: fiber, hex: CALIBRATION_HEX });
    await page.waitForTimeout(150);
    await save(`calib-3d-${fiber}.png`, await shot3d());
  }
  await call(page, (a) => a.flatToPaint(true));
  await page.waitForTimeout(150);
  await save("calib-3d-colores-planos.png", await shot3d());

  await page.goto(`/dev/fibras-2d?hex=${encodeURIComponent(CALIBRATION_HEX)}`);
  for (const id of [...CALIBRATION_FIBERS, "colores-planos"]) {
    const c = page.getByTestId(`fibra-2d-${id}`);
    await expect(c).toHaveAttribute("data-ready", "true");
    await page.waitForTimeout(100);
    await save(`calib-2d-${id}.png`, await c.screenshot());
  }
  console.log(`[calibracion]\n${rows.join("\n")}`);
});

/*
 * Estudio amigurumi con WebGL por software (T14 de la fase 4): el visor se monta con el almacén como fuente
 * (`subscribe` y `getSnapshot`) y deja el modo y la reconstrucción a `ViewerController`. Editar el texto de una parte
 * rearma solo esa malla; la vista previa de una lana y "Colores planos" no arman escena. Fuera del límite
 * recomendado, el editor responde aunque el 3D vaya diferido.
 */
type StudioHook = {
  store: { doc: { parts: Array<{ id: string }> } };
  viewer(): { controller: { counters: { buildScene: number; partsBuilt: number; looksOnly: number } } } | null;
};
const studioCounters = (page: import("@playwright/test").Page) =>
  page.evaluate(() => (window as unknown as { __loopitaAmigurumi: StudioHook }).__loopitaAmigurumi.viewer()!.controller.counters);

test("estudio amigurumi: editar una parte rearma solo su malla; la vista previa y Colores planos no arman escena", async ({ page }) => {
  await page.goto("/dev/amigurumi?demo=muneco");
  await page.waitForFunction(() => (window as unknown as { __loopitaAmigurumi?: StudioHook }).__loopitaAmigurumi?.viewer() != null, null, { timeout: 60_000 });
  await expect(page.getByTestId("visor-3d-lienzo")).toHaveAttribute("data-mode", "full");
  const before = await studioCounters(page);
  await page.getByTestId("part-text").evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  });
  // Un cierre no cambia la forma: se agrega una nota a la última vuelta, que sí cambia la parte pero no su perfil.
  await page.keyboard.type("\n> nota de prueba");
  await expect.poll(async () => (await studioCounters(page)).buildScene).toBeGreaterThan(before.buildScene);
  const after = await studioCounters(page);
  expect(after.partsBuilt - before.partsBuilt).toBeLessThanOrEqual(1);

  // "Colores planos": solo aspectos (sin escena).
  await page.getByTestId("visor-3d-colores-planos").check();
  await page.getByTestId("visor-3d-colores-planos").uncheck();
  const flat = await studioCounters(page);
  expect(flat.buildScene).toBe(after.buildScene);
  expect(flat.looksOnly).toBeGreaterThan(after.looksOnly);

  // Vista previa de un color al pasar el cursor por la paleta: no arma escena ni cambia el documento.
  const doc = await page.evaluate(() => JSON.stringify((window as unknown as { __loopitaAmigurumi: StudioHook }).__loopitaAmigurumi.store.doc));
  await page.locator("[data-zone=yarns]").getByRole("button", { name: "Editar lana A" }).click();
  await page.locator("[data-testid=color-picker] [data-swatch]").nth(3).hover();
  await page.locator("[data-testid=color-picker] [data-swatch]").nth(5).hover();
  expect((await studioCounters(page)).buildScene).toBe(after.buildScene);
  expect(await page.evaluate(() => JSON.stringify((window as unknown as { __loopitaAmigurumi: StudioHook }).__loopitaAmigurumi.store.doc))).toBe(doc);
});

test("estudio amigurumi: sobre el límite recomendado, el editor responde y el 3D se actualiza diferido", async ({ page }) => {
  await page.goto("/dev/amigurumi?demo=grande");
  await page.waitForFunction(() => (window as unknown as { __loopitaAmigurumi?: StudioHook }).__loopitaAmigurumi?.viewer() != null, null, { timeout: 60_000 });
  await expect(page.getByTestId("limits-meter")).toHaveAttribute("data-tone", "over");
  await expect(page.getByTestId("scene-stitches-tone")).toContainText("Supera el límite recomendado");
  await expect(page.getByTestId("visor-3d-lienzo")).toHaveAttribute("data-mode", "degraded");
  await page.getByTestId("part-text").evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    const at = el.value.indexOf("V11-30");
    el.setSelectionRange(at + "V11-30: 60 pb (60)".length, at + "V11-30: 60 pb (60)".length);
  });
  // Una flecha ida y vuelta: el editor sigue el cursor con el teclado y el puntero (no con una selección programática).
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("caret-count")).toContainText("V11–30: 60 puntos cada una");
  const before = await studioCounters(page);
  // Una nota en la meseta cambia la parte: el texto se lee al instante y el 3D se rearma en un turno aparte.
  await page.keyboard.type("\n> nota");
  await expect(page.getByTestId("part-text")).toHaveValue(/V11-30: 60 pb \(60\)\n> nota/);
  await expect(page.getByTestId("part-text-editor")).toHaveAttribute("data-status", "synced");
  await expect.poll(async () => (await studioCounters(page)).buildScene, { timeout: 15_000 }).toBeGreaterThan(before.buildScene);
  await expect(page.getByTestId("visor-3d-actualizando")).toHaveCount(0, { timeout: 15_000 });
});

/*
 * Editor de bloques (T15 de la fase 4) con WebGL por software: una acción de bloques (cantidad, insertar vuelta)
 * rearma el 3D igual que el texto, y solo la parte editada.
 */
test("estudio amigurumi: editar en bloques rearma solo la malla de su parte", async ({ page }) => {
  await page.goto("/dev/amigurumi?demo=muneco");
  await page.waitForFunction(() => (window as unknown as { __loopitaAmigurumi?: StudioHook }).__loopitaAmigurumi?.viewer() != null, null, { timeout: 60_000 });
  await expect(page.getByTestId("visor-3d-lienzo")).toHaveAttribute("data-mode", "full");
  await page.getByTestId("tab-blocks").click();
  await expect(page.getByTestId("block-editor")).toBeVisible();
  const before = await studioCounters(page);
  const first = page.locator('[data-round="0"]').getByTestId("block-insert-after");
  await first.click();
  await expect.poll(async () => (await studioCounters(page)).buildScene, { timeout: 15_000 }).toBeGreaterThan(before.buildScene);
  const after = await studioCounters(page);
  expect(after.partsBuilt - before.partsBuilt).toBeLessThanOrEqual(1);
  await expect(page.getByTestId("visor-3d-lienzo")).toHaveAttribute("data-mode", "full");
  await expect(page.getByTestId("visor-3d-actualizando")).toHaveCount(0, { timeout: 15_000 });
});

/*
 * Posicionado (T16 de la fase 4; decisión 3; ADR 0010, T10-2 y T11-1): en "Posicionar", tocar la cabeza fija el ancla
 * de la oreja en la vuelta visible (`concreteRounds(cabeza)[roundIndex].number`) y el punto (`stitchInRound`) que da
 * `pick`, y la vista previa del ancla (marco de `surfaceFrame` con la malla del anfitrión) cae sobre el punto tocado.
 * El guardado y la recarga, con sesión, están en `sesion/posicionar.spec.ts`.
 */
type PickHit = { partId: string; copy: number; roundIndex: number; stitchInRound: number; point: [number, number, number] };
type PlaceHook = {
  store: { doc: { parts: Array<{ id: string; rounds: Array<{ number: number; through?: number }> }>; layout?: { placements: Array<{ target: { part: string; copy: number }; at: { type: string; round?: number; stitch?: number; rotationDeg?: number[] } }> } } };
  viewer(): {
    renderer: { pick(x: number, y: number): PickHit | null };
    controller: { anchorFrame(t: { part: string; copy: number }): { position: [number, number, number]; anchor: [number, number, number]; round: number; stitch: number; clamped: boolean } | null };
  } | null;
};

test("estudio amigurumi: Posicionar una oreja tocando la cabeza y girarla (T16)", async ({ page }) => {
  await page.goto("/dev/amigurumi?demo=armar");
  await page.waitForFunction(() => (window as unknown as { __loopitaAmigurumi?: PlaceHook }).__loopitaAmigurumi?.viewer() != null, null, { timeout: 60_000 });
  const canvas = page.getByTestId("visor-3d-lienzo");
  await expect(canvas).toHaveAttribute("data-mode", "full");
  await page.getByTestId("position-mode").click();
  const panel = page.getByTestId("position-panel");
  await panel.getByTestId("position-target").selectOption({ label: "Oreja (1 de 2)" });
  await panel.getByTestId("position-mode-surface").check();
  // El panel va debajo del visor: se lleva el lienzo a la vista antes de medir dónde tocar.
  await canvas.scrollIntoViewIfNeeded();
  const box = (await canvas.boundingBox())!;
  // Lo que se ve: la columna del visor se desplaza sola (overflow), y la página tiene su alto.
  const column = (await page.locator("[data-column=view]").boundingBox())!;
  const viewport = page.viewportSize()!;
  // Un punto de la pantalla sobre la cabeza, buscado con el mismo `pick` del visor (antes de cambiar la escena).
  const found = await page.evaluate(() => {
    const v = (window as unknown as { __loopitaAmigurumi: PlaceHook }).__loopitaAmigurumi.viewer()!;
    const out: Array<{ ndc: [number, number]; hit: PickHit }> = [];
    for (let y = 0.6; y >= -0.6; y -= 0.05) {
      for (let x = -0.9; x <= 0.9; x += 0.05) {
        const hit = v.renderer.pick(x, y);
        if (hit && hit.partId === "cabeza" && hit.roundIndex >= 3 && hit.roundIndex <= 9) out.push({ ndc: [x, y], hit });
      }
    }
    return out;
  });
  const toScreen = (ndc: [number, number]) => ({ x: box.x + ((ndc[0] + 1) / 2) * box.width, y: box.y + ((1 - ndc[1]) / 2) * box.height });
  const target = found.find((f) => {
    const p = toScreen(f.ndc);
    return p.y > Math.max(0, column.y) + 2 && p.y < Math.min(viewport.height, column.y + column.height) - 2 && p.x > 0 && p.x < viewport.width;
  });
  expect(target, "la cabeza se ve en el lienzo").toBeDefined();
  const { x: px, y: py } = toScreen(target!.ndc);
  await page.mouse.click(px, py);
  const hit = target!.hit;

  // Vuelta visible con rango (V5–9): roundIndex 4 es la V5. La cabeza no tiene vueltas antes de la V1.
  const number = hit.roundIndex + 1;
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __loopitaAmigurumi: PlaceHook }).__loopitaAmigurumi.store.doc.layout?.placements[0] ?? null))
    .toEqual({ target: { part: "oreja", copy: 0 }, at: { type: "surface", host: { part: "cabeza", copy: 0 }, round: number, stitch: hit.stitchInRound, attach: "end", rotationDeg: [0, 0, 0] } });
  await expect(canvas).toHaveAttribute("data-anchor", `${number}:${hit.stitchInRound}`);

  // El marco del ancla cae sobre el punto tocado: a menos de un punto del lugar del toque (pick da el punto del mundo,
  // con la raíz girada −90° sobre x: (x, y, z) de la escena se ve como (x, z, −y)).
  const frame = await page.evaluate(() => (window as unknown as { __loopitaAmigurumi: PlaceHook }).__loopitaAmigurumi.viewer()!.controller.anchorFrame({ part: "oreja", copy: 0 }));
  expect(frame).not.toBeNull();
  expect(frame!.clamped).toBe(false);
  const [wx, wy, wz] = hit.point;
  const scenePoint = [wx, -wz, wy];
  const d = Math.hypot(frame!.position[0] - scenePoint[0]!, frame!.position[1] - scenePoint[1]!, frame!.position[2] - scenePoint[2]!);
  expect(d, `distancia entre el ancla y el toque: ${d.toFixed(2)} cm`).toBeLessThan(1);

  // Girarla: "Girar" escribe rotationDeg[0] (sobre la normal).
  await panel.getByTestId("position-rot-normal").fill("45");
  await panel.getByTestId("position-rot-normal").press("Enter");
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __loopitaAmigurumi: PlaceHook }).__loopitaAmigurumi.store.doc.layout?.placements[0]?.at.rotationDeg))
    .toEqual([45, 0, 0]);
  await expect(page.locator('[data-testid=where-list] li[data-part="oreja"][data-copy="0"]')).toContainText(`entre la V${number} y la V${number + 1}, contando desde el anillo mágico`);
  // Sin avisos de "no se pudo".
  await expect(page.getByTestId("position-notice")).toHaveCount(0);
});
