import { expect, test } from "./support/estudio.ts";
import type { Page } from "@playwright/test";

/*
 * R5-E6 (ADR 0015): interfaz del relleno estimado en el estudio amigurumi, con WebGL por software (proyecto `webgl`):
 *
 * - la etiqueta "Relleno estimado" aparece si y solo si alguna parte está inflada;
 * - "Ver sin relleno" (global, recordado en `loopita:vista:relleno`) y "Ver esta pieza sin relleno (solo por ahora)" (por
 *   parte, solo en la sesión) se usan con el teclado, tienen nombre accesible y anuncian su estado;
 * - las medidas de la pieza inflada dicen "sin relleno" y la descripción accesible menciona el relleno estimado;
 * - la preferencia no entra al documento; el aviso de prototipo lleva la frase del relleno;
 * - lo mismo a 390 px (pestaña "3D").
 */
const KEY = "loopita:vista:relleno";

async function open(page: Page, demo: string, opts: { stored?: string; mobile?: boolean } = {}) {
  if (opts.stored !== undefined) await page.addInitScript(([k, v]) => localStorage.setItem(k, v), [KEY, opts.stored] as const);
  if (opts.mobile) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/dev/amigurumi?demo=${demo}`);
  if (opts.mobile) await page.getByRole("tablist", { name: "Zonas del estudio" }).getByRole("tab", { name: "3D" }).click();
  await expect(page.getByTestId("visor-3d-lienzo")).toHaveAttribute("data-mode", "full", { timeout: 60_000 });
  await expect(page.getByTestId("visor-3d-actualizando")).toHaveCount(0, { timeout: 30_000 });
  await page.waitForFunction(() => (window as unknown as { __loopitaAmigurumi?: { viewer(): unknown } }).__loopitaAmigurumi?.viewer() != null, null, { timeout: 30_000 });
}

const label = (page: Page) => page.getByTestId("visor-3d-relleno-etiqueta");
const global = (page: Page) => page.getByRole("checkbox", { name: "Ver sin relleno" });
const perPart = (page: Page) => page.getByTestId("visor-3d-sin-relleno-parte");
const docOf = (page: Page) => page.evaluate(() => JSON.stringify((window as unknown as { __loopitaAmigurumi: { store: { doc: unknown } } }).__loopitaAmigurumi.store.doc));

for (const mobile of [false, true]) {
  const where = mobile ? "390 px" : "escritorio";

  test(`R5-E6 (${where}): etiqueta, interruptor global con teclado, medidas y descripción`, async ({ page }) => {
    await open(page, "fixture-a", { mobile });
    // Por omisión "auto": la pieza cerrada se infla y se etiqueta.
    await expect(page.getByTestId("visor-3d")).toHaveAttribute("data-stuffing-mode", "auto");
    await expect(label(page)).toHaveText("Relleno estimado");
    if (mobile) {
      // 390×844: el visor se ve en la primera pantalla de la pestaña 3D (al menos 300 px) y la etiqueta va pegada a él.
      const canvas = (await page.getByTestId("visor-3d-lienzo").boundingBox())!;
      expect(canvas.y + 300, "el visor entra en la primera pantalla").toBeLessThanOrEqual(844);
      const tag = (await label(page).boundingBox())!;
      expect(tag.y).toBeGreaterThanOrEqual(canvas.y);
      expect(tag.y + tag.height).toBeLessThanOrEqual(canvas.y + canvas.height);
    }
    await expect(label(page)).toHaveAttribute("aria-describedby", /.+/);
    await expect(page.getByTestId("visor-3d-relleno-explicacion")).toBeVisible();
    await expect(page.getByTestId("visor-3d-medidas")).toContainText("(estimado, sin relleno)");
    await expect(page.getByTestId("visor-3d-descripcion")).toContainText("Cuerpo, con relleno estimado");
    await expect(page.getByTestId("visor-3d-aviso")).toContainText("El relleno es una estimación");
    await expect(global(page)).not.toBeChecked();
    await expect(global(page)).toHaveAccessibleDescription("Muestra las piezas sin relleno. No cambia el diseño.");
    const doc0 = await docOf(page);

    // Teclado: foco en la casilla y Espacio.
    await global(page).focus();
    await page.keyboard.press("Space");
    await expect(global(page)).toBeChecked();
    await expect(label(page)).toHaveCount(0);
    await expect(perPart(page)).toHaveCount(0);
    await expect(page.getByTestId("visor-3d-medidas")).not.toContainText("(estimado, sin relleno)");
    await expect(page.getByTestId("visor-3d-descripcion")).not.toContainText("relleno estimado");
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe("off");
    await expect(page.getByTestId("visor-3d")).toHaveAttribute("data-stuffing-mode", "off");

    // Recarga: la preferencia se recuerda y no entró al documento.
    expect(await docOf(page)).toBe(doc0);
    await page.reload();
    if (mobile) await page.getByRole("tablist", { name: "Zonas del estudio" }).getByRole("tab", { name: "3D" }).click();
    await expect(page.getByTestId("visor-3d-lienzo")).toHaveAttribute("data-mode", "full", { timeout: 60_000 });
    await expect(global(page)).toBeChecked();
    await expect(label(page)).toHaveCount(0);

    // Y se puede volver a "auto".
    await global(page).focus();
    await page.keyboard.press("Space");
    await expect(label(page)).toBeVisible();
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe("auto");
  });

  test(`R5-E6 (${where}): "Ver esta pieza sin relleno" por parte, solo en la sesión`, async ({ page }) => {
    await open(page, "muneco", { mobile });
    const status = () => page.evaluate(() => (window as unknown as { __loopitaAmigurumi: { viewer(): { controller: { status: { stuffing: Array<{ partId: string; state: string }> } } } } }).__loopitaAmigurumi.viewer().controller.status.stuffing);
    const inflatedIds = async () => (await status()).filter((s) => s.state === "inflated").map((s) => s.partId);
    const inflated = await inflatedIds();
    expect(inflated.length, "el muñeco tiene piezas cerradas").toBeGreaterThan(0);
    const total = (await status()).length;
    // El interruptor se ofrece solo a las piezas inflada.
    await expect(perPart(page)).toHaveCount(inflated.length);
    expect(inflated.length, "hay piezas no inflada (abiertas) sin interruptor").toBeLessThan(total);
    const first = perPart(page).first();
    await expect(first).toHaveAttribute("aria-pressed", "false");
    await expect(first).toHaveAccessibleName(/^Ver esta pieza sin relleno \(solo por ahora\) ?: .+/);
    await expect(page.getByTestId("visor-3d")).toContainText("Vale solo en esta sesión");
    const id = (await first.getAttribute("data-part-id"))!;
    const doc0 = await docOf(page);

    await first.focus();
    await page.keyboard.press("Enter");
    await expect.poll(inflatedIds).toEqual(inflated.filter((x) => x !== id));
    // La pieza apagada sigue ofreciendo el interruptor, ahora presionado, para volver a verla con relleno.
    await expect(page.locator(`[data-testid=visor-3d-sin-relleno-parte][data-part-id="${id}"]`)).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("visor-3d-relleno-anuncio")).toContainText("se muestra sin relleno");
    expect(await docOf(page)).toBe(doc0);
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY), "lo de una pieza no se guarda").toBeNull();

    // Si todas las inflada se apagan, la etiqueta se va; al volver a encender una, vuelve.
    for (const other of inflated.filter((x) => x !== id)) {
      await page.locator(`[data-testid=visor-3d-sin-relleno-parte][data-part-id="${other}"]`).click();
    }
    await expect(label(page)).toHaveCount(0);
    await page.locator(`[data-testid=visor-3d-sin-relleno-parte][data-part-id="${id}"]`).press("Space");
    await expect(label(page)).toBeVisible();
    await expect(page.getByTestId("visor-3d-relleno-anuncio")).toContainText("se muestra con relleno estimado");

    // Solo en la sesión: al recargar vuelve el relleno.
    await page.locator(`[data-testid=visor-3d-sin-relleno-parte][data-part-id="${id}"]`).click();
    await page.reload();
    if (mobile) await page.getByRole("tablist", { name: "Zonas del estudio" }).getByRole("tab", { name: "3D" }).click();
    await expect(page.getByTestId("visor-3d-lienzo")).toHaveAttribute("data-mode", "full", { timeout: 60_000 });
    await expect(perPart(page)).toHaveCount(inflated.length);
    await expect(page.locator(`[data-testid=visor-3d-sin-relleno-parte][data-part-id="${id}"]`)).toHaveAttribute("aria-pressed", "false");
  });
}

test("R5-E6: sin pieza inflada no hay etiqueta ni interruptores (panel plano y pieza abierta)", async ({ page }) => {
  await open(page, "panel");
  await expect(label(page)).toHaveCount(0);
  await expect(perPart(page)).toHaveCount(0);
  await expect(page.getByTestId("visor-3d-medidas")).not.toContainText("(estimado, sin relleno)");
  await expect(page.getByTestId("visor-3d-descripcion")).not.toContainText("relleno estimado");
  // El interruptor global sigue disponible (preferencia de vista).
  await expect(global(page)).toBeVisible();
});

test("R5-E6: la preferencia guardada con un valor inválido se lee como \"auto\"", async ({ page }) => {
  await open(page, "fixture-a", { stored: "cualquier-cosa" });
  await expect(page.getByTestId("visor-3d")).toHaveAttribute("data-stuffing-mode", "auto");
  await expect(label(page)).toBeVisible();
});

test("R5-E6: la preferencia \"off\" guardada arranca sin relleno", async ({ page }) => {
  await open(page, "fixture-a", { stored: "off" });
  await expect(global(page)).toBeChecked();
  await expect(label(page)).toHaveCount(0);
});
