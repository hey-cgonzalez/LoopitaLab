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
  await expect(notice).toContainText("El relleno es una estimación");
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
 * Calibración de la exposición (R1, enmienda R1-14; **recalibrada en R4, enmienda RR4-9**): el color percibido de la pieza
 * tiene que parecerse al de la lana que la usuaria eligió. `pieceColor` promedia en CIELAB solo los píxeles de cada parte
 * (por `pick`, sin bordes, fondo ni sombra).
 *
 * - R1 fijó la exposición contra el visor anterior (`main` antes de R1), que ya dejaba el crudo unos 10 ΔE00 más oscuro
 *   que su hex. R4 compara ACES con AgX contra el **hex de la lana** (AgX queda peor con cualquier exposición) y sube las
 *   tres intensidades × 1,35: el ΔE2000 medio contra el hex baja de 7,55 a 4,6 (las 6 partes y la esfera en 8 lanas).
 * - Por eso la **referencia cambia** (es la medición de R4, 2026-11-28, SwiftShader) y se agrega una **aserción nueva
 *   contra el hex**, que el visor de antes no pasa (crudo 10,5 a 11,1; promedio 8,97 en las 6 partes; rojo `#BA222C` en
 *   algodón 7,5). La guardia contra la referencia queda igual de estricta (ΔE2000 ≤ 4 por parte y ≤ 3 de promedio): una
 *   regresión de exposición se sigue detectando.
 * - Las tolerancias dejan lugar a las diferencias de rasterización entre SwiftShader local y la CI (el muestreo es por
 *   grilla y el promedio tiene miles de píxeles).
 */
const EXPOSURE_REFERENCE: Record<string, [number, number, number]> = {
  "fixture-a/cuerpo": [80.2, -0.84, 8.8],
  "panel/panel": [71.38, 20.82, 0.6],
  "muneco/brazo": [17.94, 3.61, -14.16],
  "muneco/cabeza": [79.35, -0.82, 8.86],
  "muneco/cuerpo": [79.79, -0.86, 8.98],
  "muneco/oreja": [69.74, 21.25, 0.69],
};
/** Hex de la lana de cada parte de la escena de exposición (`demo-patterns.ts`). */
const EXPOSURE_HEX: Record<string, string> = {
  "fixture-a/cuerpo": "#E9DDBE",
  "panel/panel": "#EC9DB0",
  "muneco/brazo": "#1A2540",
  "muneco/cabeza": "#E9DDBE",
  "muneco/cuerpo": "#E9DDBE",
  "muneco/oreja": "#EC9DB0",
};

/** CIELAB (D65) de un #RRGGBB en sRGB. */
function hexLab(hex: string): [number, number, number] {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16))) as [number, number, number];
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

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

test("visor 3D: la exposición conserva el color de la lana (R1-14, recalibrada en R4 contra el hex de la lana)", async ({ page }) => {
  await openViewer(page);
  const rows: string[] = [];
  const errors: number[] = [];
  const toHex: number[] = [];
  for (const key of ["fixture-a", "panel", "muneco"]) {
    await call(page, (a, k) => a.select(k), key);
    const parts = await call(page, (a) => a.pieceColor(3));
    for (const p of parts) {
      const id = `${key}/${p.partId}`;
      const ref = EXPOSURE_REFERENCE[id];
      expect(ref, `referencia de ${id}`).toBeDefined();
      expect(p.n, `${id}: píxeles medidos`).toBeGreaterThan(100);
      const d = deltaE2000(ref!, p.lab);
      const h = deltaE2000(hexLab(EXPOSURE_HEX[id]!), p.lab);
      errors.push(d);
      toHex.push(h);
      rows.push(`${id}: Lab ${p.lab.map((x) => x.toFixed(1)).join(" ")} ΔE00 ${d.toFixed(2)} (contra el hex ${h.toFixed(2)})`);
      expect(d, `${id}: ΔE2000 contra la referencia`).toBeLessThanOrEqual(4);
      expect(h, `${id}: ΔE2000 contra el hex de la lana (R4)`).toBeLessThanOrEqual(9);
    }
  }
  // R4: el rojo de la calibración en algodón (aspecto por fibra) y con Colores planos, contra su hex.
  await call(page, (a) => a.select("fixture-b"));
  await call(page, (a) => a.looksToPaint("algodon", "#BA222C"));
  const [red] = await call(page, (a) => a.pieceColor(3));
  const redHex = deltaE2000(hexLab("#BA222C"), red!.lab);
  rows.push(`fixture-b/algodon #BA222C: Lab ${red!.lab.map((x) => x.toFixed(1)).join(" ")} (contra el hex ${redHex.toFixed(2)})`);
  console.log(`[exposicion]\n${rows.join("\n")}`);
  expect(redHex, "rojo #BA222C en algodón contra su hex (R4)").toBeLessThanOrEqual(4);
  expect(errors.length).toBe(Object.keys(EXPOSURE_REFERENCE).length);
  const mean = errors.reduce((s, x) => s + x, 0) / errors.length;
  expect(mean, "ΔE2000 medio contra la referencia").toBeLessThanOrEqual(3);
  const meanHex = toHex.reduce((s, x) => s + x, 0) / toHex.length;
  expect(meanHex, "ΔE2000 medio contra el hex (R4; antes de R4, 8,97)").toBeLessThanOrEqual(7);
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
const CALIBRATION_FIBERS = ["algodon", "acrilico", "lana-mohair", "seda", "algodon-lurex", "mohair", "alpaca", "lurex"];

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
  const metrics: Record<string, Awaited<ReturnType<typeof lookMetrics>>> = {};
  const save = async (name: string, body: Buffer) => {
    if (dir) writeFileSync(join(dir, name), body);
    await info.attach(name, { body, contentType: "image/png" });
    const m = await lookMetrics(page, body);
    metrics[name.replace(/\.png$/, "")] = m;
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

  // R4: cada fibra contra el algodón, en el 3D y en el 2D (diferencias de brillo medio, destellos p98, borde y contraste).
  // Sin fotos (referencia-pb-3d §5), lo que se calibra es el **orden** entre fibras contra el 2D, como en T11c.
  const delta = (kind: "3d" | "2d", fiber: string) => {
    const a = metrics[`calib-${kind}-algodon`]!;
    const b = metrics[`calib-${kind}-${fiber}`]!;
    return { mean: b.mean - a.mean, p98: b.p98 - a.p98, edge: b.edge - a.edge, contrast: b.contrast - a.contrast };
  };
  // Razones contra el algodón (la exposición del 3D y la del 2D no son la misma: se comparan proporciones, no niveles).
  const ratio = (kind: "3d" | "2d", fiber: string, k: "mean" | "p98" | "edge" | "contrast") => metrics[`calib-${kind}-${fiber}`]![k] / Math.max(1e-6, metrics[`calib-${kind}-algodon`]![k]);
  const table = CALIBRATION_FIBERS.filter((f) => f !== "algodon").map((f) => {
    const [d3, d2] = [delta("3d", f), delta("2d", f)];
    const r = (x: number) => (x >= 0 ? "+" : "") + x.toFixed(1);
    const q = (k: "mean" | "p98" | "edge" | "contrast") => `${ratio("3d", f, k).toFixed(2)}/${ratio("2d", f, k).toFixed(2)}`;
    return `${f}: 3D Δmedia ${r(d3.mean)} Δp98 ${r(d3.p98)} Δborde ${r(d3.edge)} Δcontraste ${r(d3.contrast)} | 2D Δmedia ${r(d2.mean)} Δp98 ${r(d2.p98)} Δborde ${r(d2.edge)} Δcontraste ${r(d2.contrast)} | razón 3D/2D: media ${q("mean")} p98 ${q("p98")} borde ${q("edge")} contraste ${q("contrast")}`;
  });
  console.log(`[calibracion-contra-algodon]\n${table.join("\n")}`);
  // Orden que el 3D tiene que respetar (el del 2D): brillo (p98), halo (borde) y definición (contraste).
  const d3 = (f: string) => delta("3d", f);
  expect(d3("acrilico").p98, "acrílico = algodón (mismos niveles)").toBeCloseTo(0, 0);
  for (const f of ["seda", "mohair", "lana-mohair", "algodon-lurex", "lurex"]) expect(d3(f).p98, `${f}: más destellos que el algodón`).toBeGreaterThan(0);
  // La seda (brillo alto) va sobre el mohair y la alpaca (medio).
  expect(d3("seda").p98, "seda: más destellos que el mohair y la alpaca").toBeGreaterThan(Math.max(d3("mohair").p98, d3("alpaca").p98));
  expect(d3("lurex").p98, "100 % lurex brilla más que la mezcla 85/15").toBeGreaterThan(d3("algodon-lurex").p98);
  // Lurex (revisión de `experto-tejido`, R4): brilla en puntos, no en general. A escala de esfera la mezcla 85/15 queda
  // casi tan mate como el algodón (las chispas se apagan con la distancia y no se promedian como brillo). Aquí el 3D se
  // aparta del 2D a propósito: el 2D dibuja el lurex como brillo general (p98 1,07 del algodón en 85/15 y 1,84 en 100 %).
  const ratio3 = (f: string, k: "mean" | "p98") => metrics[`calib-3d-${f}`]![k] / metrics["calib-3d-algodon"]![k];
  expect(ratio3("algodon-lurex", "mean"), "85/15 algodón y lurex: media cerca del algodón").toBeLessThanOrEqual(1.05);
  expect(ratio3("algodon-lurex", "p98"), "85/15 algodón y lurex: destellos (p98) cerca del algodón").toBeLessThanOrEqual(1.1);
  expect(d3("mohair").edge, "halo: mohair > alpaca").toBeGreaterThan(d3("alpaca").edge);
  expect(d3("alpaca").edge, "halo: alpaca > 70/30").toBeGreaterThan(d3("lana-mohair").edge);
  expect(d3("mohair").mean, "halo de frente: el mohair aclara el color (media) más que la alpaca").toBeGreaterThan(d3("alpaca").mean);
  expect(d3("alpaca").edge, "halo: alpaca > algodón").toBeGreaterThan(0);
  expect(d3("lana-mohair").edge, "halo: 70/30 > algodón").toBeGreaterThan(0);
  expect(d3("mohair").contrast, "definición: el mohair difumina el punto").toBeLessThan(0);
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

/*
 * "Posicionar" ampliado en escritorio: la vista ocupa todo el estudio, con el 3D en una mitad y las opciones en la otra.
 * Las columnas de partes y editor se ocultan sin desmontarse, y al cerrar vuelve la vista de tres columnas.
 */
test("estudio amigurumi: Posicionar amplía la vista, con el 3D en una mitad y las opciones en la otra", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dev/amigurumi?demo=armar");
  await page.waitForFunction(() => (window as unknown as { __loopitaAmigurumi?: PlaceHook }).__loopitaAmigurumi?.viewer() != null, null, { timeout: 60_000 });
  const canvas = page.getByTestId("visor-3d-lienzo");
  await expect(canvas).toHaveAttribute("data-mode", "full");
  const view = page.locator("[data-column=view]");
  const before = (await canvas.boundingBox())!;

  await page.getByTestId("position-mode").click();
  await expect(view).toHaveAttribute("data-expanded", "true");
  await expect(page.locator("[data-column=editor]")).toBeHidden();
  await expect(page.locator("[data-column=parts]")).toBeHidden();
  const layout = (await page.getByTestId("written-layout").boundingBox())!;
  const model = (await page.getByTestId("view-pane-model").boundingBox())!;
  const options = (await page.getByTestId("view-pane-options").boundingBox())!;
  // Dos mitades lado a lado que llenan el ancho del estudio.
  expect(Math.abs(model.width - options.width)).toBeLessThanOrEqual(2);
  expect(model.x + model.width).toBeLessThanOrEqual(options.x);
  expect(model.width + options.width).toBeGreaterThan(layout.width * 0.9);
  await expect(page.getByTestId("position-panel")).toBeVisible();
  // El panel queda a la derecha del 3D, no debajo.
  expect((await page.getByTestId("position-panel").boundingBox())!.x).toBeGreaterThanOrEqual(options.x);
  // El lienzo crece: más ancho y más alto que en la vista de tres columnas, y cabe en su mitad.
  await expect.poll(async () => (await canvas.boundingBox())!.height).toBeGreaterThan(before.height);
  const grown = (await canvas.boundingBox())!;
  expect(grown.width).toBeGreaterThan(before.width);
  expect(grown.y + grown.height).toBeLessThanOrEqual(model.y + model.height + 1);

  // Cerrar "Posicionar" devuelve las tres columnas y el alto de siempre.
  await page.getByTestId("position-mode").click();
  await expect(view).not.toHaveAttribute("data-expanded", "true");
  await expect(page.locator("[data-column=editor]")).toBeVisible();
  await expect.poll(async () => Math.round((await canvas.boundingBox())!.height)).toBe(Math.round(before.height));
});
