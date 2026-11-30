import { expect, test } from "./support/estudio.ts";

/*
 * R5-E7 y aviso (ADR 0015), proyectos `escritorio` y `movil` (sin depender de WebGL): sin WebGL 2 el estudio muestra
 * las siluetas, que son sin relleno, con su texto, sin etiqueta "Relleno estimado" ni interruptores por parte; el
 * aviso de prototipo lleva la frase del relleno. El flujo con relleno inflado (R5-E6) está en `r5-relleno-ui-webgl.spec.ts`.
 */
const KEY = "loopita:vista:relleno";

test.describe("Relleno estimado sin WebGL", () => {
  for (const tag of ["", " @movil"]) test(`R5-E7: siluetas sin relleno, con su texto, aun con la preferencia en "auto"${tag}`, async ({ page, isMobile }) => {
    await page.addInitScript(([k]) => localStorage.setItem(k, "auto"), [KEY] as const);
    await page.goto("/dev/amigurumi?demo=fixture-a&sinwebgl=1");
    if (isMobile) await page.getByRole("tablist", { name: "Zonas del estudio" }).getByRole("tab", { name: "3D" }).click();
    await expect(page.getByTestId("visor-3d")).toHaveAttribute("data-mode", "sin-webgl");
    await expect(page.getByTestId("silueta-sin-relleno")).toContainText("Las siluetas se muestran sin relleno");
    await expect(page.getByTestId("silueta").first()).toContainText("Silueta sin relleno");
    await expect(page.getByTestId("visor-3d-relleno-etiqueta")).toHaveCount(0);
    await expect(page.getByTestId("visor-3d-sin-relleno-parte")).toHaveCount(0);
    await expect(page.getByTestId("visor-3d-medidas")).toHaveCount(0);
    await expect(page.getByTestId("visor-3d-aviso")).toContainText("El relleno que ves es estimado: lo dibujamos solo en piezas que empiezan y terminan cerradas");
    await expect(page.getByTestId("visor-3d-aviso")).toContainText("las medidas que mostramos son sin relleno");
    // La preferencia de vista no se toca ni entra al documento.
    expect(await page.evaluate((k) => localStorage.getItem(k), KEY)).toBe("auto");
  });

  test("el aviso de prototipo sigue siempre visible y sin botón para cerrarlo", async ({ page }) => {
    await page.goto("/dev/amigurumi?sinwebgl=1");
    const aviso = page.getByTestId("visor-3d-aviso");
    await expect(aviso).toBeVisible();
    await expect(aviso.getByRole("button")).toHaveCount(0);
  });
});
