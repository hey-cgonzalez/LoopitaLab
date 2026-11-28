import type { Page } from "@playwright/test";
import { caretToEnd, partText, textLines } from "./support/amigurumi.ts";
import { expect, test } from "./support/estudio.ts";

/*
 * Ayuda de sintaxis del estudio amigurumi, sobre `/dev/amigurumi` (sin sesión). Es un panel NO modal junto al editor
 * de texto: se abre con el botón o con Ctrl/Cmd + «/», se busca, se pliega por secciones, «Insertar» pega en el
 * cursor y recuerda si quedó abierta. En pantallas angostas es una hoja inferior. Cada ejemplo se prueba con el lector
 * real en `test/amigurumi-ayuda-sintaxis.test.ts`; aquí se prueba la interfaz.
 */

const help = (page: Page) => page.getByTestId("syntax-help");
const toggle = (page: Page) => page.getByTestId("syntax-help-toggle");
const search = (page: Page) => page.getByTestId("syntax-help-search");
const noHScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

async function open(page: Page) {
  await page.goto("/dev/amigurumi");
  await expect(partText(page)).toBeVisible();
}

test.describe("Ayuda de sintaxis (escritorio)", () => {
  test("se abre y se cierra con el botón, con foco en el buscador, y Escape devuelve el foco", async ({ page }) => {
    await open(page);
    await expect(help(page)).toHaveCount(0);
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
    await toggle(page).click();
    await expect(help(page)).toBeVisible();
    await expect(help(page)).toHaveAccessibleName("Ayuda para escribir el patrón");
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
    await expect(search(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(help(page)).toHaveCount(0);
    await expect(toggle(page)).toBeFocused();
    await toggle(page).click();
    await page.getByTestId("syntax-help-close").click();
    await expect(help(page)).toHaveCount(0);
    await expect(toggle(page)).toBeFocused();
  });

  test("el atajo Ctrl o Cmd + / la abre y la cierra, también desde el texto", async ({ page }) => {
    await open(page);
    await partText(page).focus();
    await page.keyboard.press("Control+/");
    await expect(help(page)).toBeVisible();
    await expect(search(page)).toBeFocused();
    await page.keyboard.press("Control+/");
    await expect(help(page)).toHaveCount(0);
    await expect(partText(page)).toBeFocused();
  });

  test("F1 es una alternativa al atajo con la barra, y el botón muestra el atajo", async ({ page }) => {
    await open(page);
    await expect(toggle(page)).toHaveAttribute("aria-keyshortcuts", /F1/);
    await expect(toggle(page)).toContainText("Ctrl o Cmd + /");
    await partText(page).focus();
    await page.keyboard.press("F1");
    await expect(help(page)).toBeVisible();
    await expect(search(page)).toBeFocused();
    await page.keyboard.press("F1");
    await expect(help(page)).toHaveCount(0);
    await expect(partText(page)).toBeFocused();
  });

  test("a 1100 px es una hoja inferior que no tapa el cuadro de texto", async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    await open(page);
    await toggle(page).click();
    const box = (await help(page).boundingBox())!;
    expect(box.y).toBeGreaterThan(300);
    // La zona de trabajo termina donde empieza la hoja: se puede desplazar el editor sobre ella.
    const column = (await page.locator('[data-column="editor"]').boundingBox())!;
    expect(column.y + column.height).toBeLessThanOrEqual(box.y + 1);
    expect(await noHScroll(page)).toBe(true);
  });

  test("con poca altura, al bajar la página la columna del editor termina sobre la hoja", async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 520 });
    await open(page);
    await toggle(page).click();
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const box = (await help(page).boundingBox())!;
    const column = (await page.locator('[data-column="editor"]').boundingBox())!;
    expect(column.y + column.height).toBeLessThanOrEqual(box.y + 1);
    expect(await noHScroll(page)).toBe(true);
  });

  test("en horizontal con menos de 450 px de alto la ayuda es una columna lateral y el editor queda visible", async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 400 });
    await open(page);
    await toggle(page).click();
    const box = (await help(page).boundingBox())!;
    expect(box.x).toBeGreaterThan(800 * 0.4);
    expect(box.height).toBeGreaterThan(380);
    const text = (await partText(page).boundingBox())!;
    expect(text.x + text.width).toBeLessThanOrEqual(box.x + 1);
    expect(text.width).toBeGreaterThan(200);
    expect(await noHScroll(page)).toBe(true);
  });

  test("a 1280 px el panel de la derecha no tapa el cuadro de texto", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page);
    await toggle(page).click();
    const box = (await help(page).boundingBox())!;
    const text = (await partText(page).boundingBox())!;
    expect(box.x).toBeGreaterThan(640);
    expect(text.x + text.width).toBeLessThanOrEqual(box.x + 1);
  });

  test("no es modal: el texto sigue editable con la ayuda abierta y no hay desplazamiento horizontal", async ({ page }) => {
    await open(page);
    await toggle(page).click();
    await expect(help(page)).toBeVisible();
    await caretToEnd(page);
    await page.keyboard.type("\nV2: aum x6 (12)");
    await expect(page.getByTestId("read-status")).toContainText("El patrón se leyó bien.");
    expect(await noHScroll(page)).toBe(true);
    // El panel cabe en la ventana y no tapa el cuadro de texto.
    const box = await help(page).boundingBox();
    const text = await partText(page).boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x + box!.width).toBeLessThanOrEqual(1440);
    expect(text!.x + text!.width).toBeLessThanOrEqual(box!.x + 1);
  });

  test("recuerda si quedó abierta al recargar y si se cerró", async ({ page }) => {
    await open(page);
    await toggle(page).click();
    await expect(help(page)).toBeVisible();
    await page.reload();
    await expect(partText(page)).toBeVisible();
    await expect(help(page)).toBeVisible();
    // Abrirla por haber quedado abierta no le roba el foco al texto.
    await expect(search(page)).not.toBeFocused();
    await page.getByTestId("syntax-help-close").click();
    await page.reload();
    await expect(partText(page)).toBeVisible();
    await expect(help(page)).toHaveCount(0);
  });

  test("las secciones se pliegan con el teclado", async ({ page }) => {
    await open(page);
    await toggle(page).click();
    const section = help(page).locator('[data-section="inicio"]');
    await expect(section).toBeVisible();
    await expect(section).not.toHaveAttribute("open", "");
    await section.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(section).toHaveAttribute("open", "");
    await expect(section.getByTestId("syntax-help-example").first()).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(section).not.toHaveAttribute("open", "");
  });

  test("el buscador filtra, anuncia los resultados y avisa si no hay", async ({ page }) => {
    await open(page);
    await toggle(page).click();
    await search(page).fill("hebra trasera");
    await expect(page.getByTestId("syntax-help-count")).toContainText("resultado");
    const sections = help(page).getByTestId("syntax-help-section");
    await expect(sections.first()).toHaveAttribute("open", "");
    await expect(help(page).locator('[data-example="ht"]')).toBeVisible();
    await expect(help(page).locator('[data-example="inicio-am"]')).toHaveCount(0);
    // Sin tildes ni mayúsculas.
    await search(page).fill("CONSTRUCCION");
    await expect(help(page).locator('[data-section="construccion"]')).toBeVisible();
    await search(page).fill("zzzzqqq");
    await expect(page.getByTestId("syntax-help-empty")).toBeVisible();
    await expect(page.getByTestId("syntax-help-count")).toHaveText("Sin resultados.");
    // Escape en el buscador borra la búsqueda y no cierra la ayuda.
    await search(page).focus();
    await page.keyboard.press("Escape");
    await expect(search(page)).toHaveValue("");
    await expect(help(page)).toBeVisible();
  });

  test("Insertar pega un trozo en el cursor y una vuelta, renumerada, en su propia línea", async ({ page }) => {
    await open(page);
    await caretToEnd(page);
    await page.keyboard.type("\nV2: 6 aum");
    await toggle(page).click();
    // Trozo: se agrega la coma que falta y queda en el texto.
    await search(page).fill("hebra trasera");
    await help(page).locator('[data-example="ht"]').getByTestId("syntax-help-insert").click();
    await expect(page.getByTestId("syntax-help-said")).toContainText(/Se insertó «.+» en el texto, en el cursor\./);
    await expect(partText(page)).toHaveValue(/V2: 6 aum, pb ht$/);
    // Línea: va debajo, con el número que sigue.
    await search(page).fill("Rnd");
    await help(page).locator('[data-example="vuelta"]').getByTestId("syntax-help-insert").click();
    const lines = await textLines(page);
    expect(lines.at(-1)).toBe("V3: aum x6 (12)");
    // El cambio llegó al documento (el conteo de la vuelta del cursor sale del motor).
    await expect(partText(page)).toBeFocused();
    await expect(page.getByTestId("caret-count")).toContainText("V3");
  });

  test("los errores frecuentes muestran el mensaje real del editor", async ({ page }) => {
    await open(page);
    await toggle(page).click();
    await search(page).fill("PARSE_GROUP_TIMES");
    const err = help(page).locator('[data-error="grupo-sin-veces"]');
    await expect(err).toBeVisible();
    await expect(err).toContainText("necesita cuántas veces se repite");
    await search(page).fill("remate");
    await expect(help(page).locator('[data-error="remate"]')).toContainText("Encabezado «Remate» desconocido".replace(/«|»/g, '"'));
  });

  test("«No se acepta» muestra el mensaje real y el aviso de varias partes sale en el editor y en la ayuda", async ({ page }) => {
    await open(page);
    await toggle(page).click();
    await search(page).fill("arco de cadeneta");
    const row = help(page).locator('[data-error="na-arco"]');
    await expect(row).toBeVisible();
    await expect(row).toContainText("No reconozco el punto");
    await search(page).fill("PARSE_MULTIPLE_PARTS");
    await expect(help(page).locator('[data-error="varias-partes"]')).toContainText("más de una línea");
    // En el editor, el mismo aviso aparece ubicado en su línea.
    await caretToEnd(page);
    await page.keyboard.type("\nParte: Otra");
    const warn = page.getByTestId("read-warning");
    await expect(warn).toHaveAttribute("data-code", "PARSE_MULTIPLE_PARTS");
    await expect(warn).toContainText("Línea 6");
    await expect(page.locator('[data-testid=text-gutter] [data-line="6"]')).toHaveAttribute("data-marker", "warning");
  });

  test("la tabla de abreviaturas marca la terminología de la cuenta", async ({ page }) => {
    await page.goto("/dev/amigurumi?dialecto=uk");
    await expect(partText(page)).toBeVisible();
    await toggle(page).click();
    await search(page).fill("abreviaturas");
    const table = page.getByTestId("syntax-help-table");
    await expect(table).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /Reino Unido/ })).toContainText("en tu cuenta");
    await expect(table.locator('[data-stitch="sc"]')).toContainText("pb");
    await expect(table.locator('[data-stitch="sc"]')).toContainText("dc");
    await expect(page.getByTestId("syntax-help-ojo")).toContainText("«dc» es punto alto en EE. UU.");
  });

  test("con la pestaña Bloques, la ayuda se lee pero no ofrece Insertar", async ({ page }) => {
    await open(page);
    await toggle(page).click();
    await search(page).fill("Cantidad");
    await expect(help(page).locator('[data-example="cantidad"]').getByTestId("syntax-help-insert")).toBeVisible();
    await page.getByTestId("tab-blocks").click();
    await expect(help(page)).toBeVisible();
    await expect(help(page).getByTestId("syntax-help-insert")).toHaveCount(0);
    await expect(help(page)).toContainText("Para insertar, abre la pestaña «Texto».");
  });
});

test.describe("Ayuda de sintaxis (móvil) @movil", () => {
  test("es una hoja inferior que se abre, se busca y se cierra, sin desplazamiento horizontal", async ({ page }) => {
    await open(page);
    await expect(toggle(page)).toBeVisible();
    await toggle(page).click();
    await expect(help(page)).toBeVisible();
    const box = await help(page).boundingBox();
    const vp = page.viewportSize()!;
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(vp.width + 1);
    expect(box!.y + box!.height).toBeLessThanOrEqual(vp.height + 1);
    expect(box!.y).toBeGreaterThan(vp.height * 0.3);
    expect(await noHScroll(page)).toBe(true);
    await search(page).fill("aum3");
    await expect(help(page).locator('[data-example="aum3"]')).toBeVisible();
    await help(page).locator('[data-example="aum3"]').getByTestId("syntax-help-insert").click();
    await expect(partText(page)).toHaveValue(/aum3 x6/);
    // Zonas táctiles de al menos 44 px y la zona de trabajo termina donde empieza la hoja.
    for (const target of [toggle(page), search(page), page.getByTestId("syntax-help-close")]) {
      expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(43.5);
    }
    const column = (await page.locator('[data-column="editor"]').boundingBox())!;
    expect(column.y + column.height).toBeLessThanOrEqual(box!.y + 1);
    await page.getByTestId("syntax-help-close").click();
    await expect(help(page)).toHaveCount(0);
    expect(await noHScroll(page)).toBe(true);
  });
});
