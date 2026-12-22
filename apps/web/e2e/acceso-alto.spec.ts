import { expect, test, waitForHydration } from "./support/estudio.ts";

/*
 * `/ingresar` cabe en la ventana sin desplazamiento vertical. El servidor de pruebas no tiene Google ni Turnstile, que
 * en producción sí aparecen: `reserva` es el alto que ocupan juntos en cada tamaño, y se agrega al formulario para
 * medir el caso real. En ventanas más bajas que estas la página desplaza a propósito (nada queda inalcanzable).
 */
const SIZES = [
  { width: 1920, height: 900, reserva: 257 },
  { width: 1440, height: 780, reserva: 175 },
  { width: 1366, height: 650, reserva: 160 },
  { width: 1280, height: 600, reserva: 160 },
  { width: 390, height: 750, reserva: 175 },
  { width: 390, height: 664, reserva: 160 },
  { width: 360, height: 640, reserva: 160 },
];

for (const { width, height, reserva } of SIZES) {
  test(`/ingresar sin desplazamiento vertical en ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/ingresar");
    await waitForHydration(page.locator("body a").first());
    await page.evaluate((alto) => {
      const hueco = document.createElement("div");
      hueco.style.height = `${alto}px`;
      document.querySelector(".acceso-formulario")!.prepend(hueco);
    }, reserva);
    const exceso = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
    expect(exceso, "alto de la página por sobre la ventana").toBeLessThanOrEqual(0);
    await expect(page.getByRole("link", { name: "Crear una cuenta" })).toBeInViewport({ ratio: 1 });
    for (const control of [page.getByLabel("Correo"), page.getByLabel("Contraseña"), page.getByRole("button", { name: "Ingresar" })]) {
      expect((await control.boundingBox())!.height, "alto táctil mínimo").toBeGreaterThanOrEqual(44);
    }
  });
}
