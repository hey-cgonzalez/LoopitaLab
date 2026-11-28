import type { Page } from "@playwright/test";
import { caretToEnd, partText } from "./support/amigurumi.ts";
import { expect, test } from "./support/estudio.ts";

/*
 * QA de la ayuda de sintaxis (complementa `amigurumi-ayuda-sintaxis.spec.ts`): deshacer y rehacer de «Insertar» en un
 * solo paso, selección activa, F1 sin ayuda del navegador, «/» normal en el texto y claves corruptas en `localStorage`.
 */

const help = (page: Page) => page.getByTestId("syntax-help");
const toggle = (page: Page) => page.getByTestId("syntax-help-toggle");
const search = (page: Page) => page.getByTestId("syntax-help-search");
const KEY = "loopitalab:amigurumi:ayuda-sintaxis";

async function open(page: Page) {
  await page.goto("/dev/amigurumi");
  await expect(partText(page)).toBeVisible();
}

test.describe("QA ayuda de sintaxis (escritorio)", () => {
  test("Insertar es un solo paso del deshacer y del rehacer", async ({ page }) => {
    await open(page);
    const original = await partText(page).inputValue();
    await caretToEnd(page);
    await toggle(page).click();
    await search(page).fill("Rnd");
    await help(page).locator('[data-example="vuelta"]').getByTestId("syntax-help-insert").click();
    const inserted = await partText(page).inputValue();
    expect(inserted).not.toBe(original);
    const added = inserted.split("\n").length - original.split("\n").length;
    expect(added).toBe(1);
    await expect(page.getByTestId("undo")).toBeEnabled();
    await page.getByTestId("undo").click();
    // Un solo clic basta: la línea insertada desaparece y no queda nada más por deshacer.
    await expect.poll(async () => (await partText(page).inputValue()).split("\n").length).toBe(original.split("\n").length);
    await expect(page.getByTestId("undo")).toBeDisabled();
    await expect(page.getByTestId("redo")).toBeEnabled();
    await page.getByTestId("redo").click();
    // Rehacer devuelve la vuelta insertada (al deshacer y rehacer el texto se muestra en su forma canónica: «aum x6» pasa a «6 aum»).
    await expect.poll(async () => (await partText(page).inputValue()).split("\n").length).toBe(inserted.split("\n").length);
    await expect(partText(page)).toHaveValue(/\nV2: .*\(12\)$/);
    await expect(page.getByTestId("redo")).toBeDisabled();
  });

  test("Insertar con texto seleccionado reemplaza la selección y deja el resto intacto", async ({ page }) => {
    await open(page);
    await partText(page).fill("Parte: Cabeza\nInicio: AM\nV1: 6 pb en AM (6)\nV2: 6 aum");
    // Selección hecha con el teclado, como la usuaria: «6 aum» al final de la última línea.
    await caretToEnd(page);
    for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowLeft");
    await toggle(page).click();
    await search(page).fill("hebra trasera");
    await help(page).locator('[data-example="ht"]').getByTestId("syntax-help-insert").click();
    await expect(partText(page)).toHaveValue("Parte: Cabeza\nInicio: AM\nV1: 6 pb en AM (6)\nV2: pb ht");
  });

  test("F1 y Ctrl+/ cancelan el evento (el navegador no abre su ayuda) y Mayús+F1 no se toma", async ({ page }) => {
    await open(page);
    const press = (init: { key: string; ctrlKey?: boolean; shiftKey?: boolean }) =>
      page.evaluate((i) => {
        const ev = new KeyboardEvent("keydown", { ...i, bubbles: true, cancelable: true });
        document.body.dispatchEvent(ev);
        return ev.defaultPrevented;
      }, init);
    expect(await press({ key: "F1" })).toBe(true);
    await expect(help(page)).toBeVisible();
    expect(await press({ key: "/", ctrlKey: true })).toBe(true);
    await expect(help(page)).toHaveCount(0);
    // Con Mayús o Alt no se toma F1 (es otra combinación del sistema) y no se cancela.
    expect(await press({ key: "F1", shiftKey: true })).toBe(false);
    await expect(help(page)).toHaveCount(0);
  });

  test("escribir «/» normal, o con Mayús, en el texto no abre la ayuda", async ({ page }) => {
    await open(page);
    await caretToEnd(page);
    await page.keyboard.type("\nV2: aum x6 / 2");
    await page.keyboard.press("Shift+7"); // «/» en teclados donde pide Mayús: sin Ctrl ni Cmd
    await expect(partText(page)).toHaveValue(/aum x6 \/ 2/);
    await expect(help(page)).toHaveCount(0);
    // Con AltGr (Ctrl+Alt en Windows) tampoco: ahí es escribir.
    await page.evaluate(() => {
      document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "/", ctrlKey: true, altKey: true, bubbles: true, cancelable: true }));
    });
    await expect(help(page)).toHaveCount(0);
  });

  test("Escape con el foco en un ejemplo cierra la ayuda y devuelve el foco al botón", async ({ page }) => {
    await open(page);
    await toggle(page).focus();
    await page.keyboard.press("Enter");
    await expect(search(page)).toBeFocused();
    await help(page).getByTestId("syntax-help-example").first().locator("pre").focus();
    await page.keyboard.press("Escape");
    await expect(help(page)).toHaveCount(0);
    await expect(toggle(page)).toBeFocused();
  });

  for (const value of ["", "basura", "{\"a\":1}", "\u0000", "2", "null", "x".repeat(5000)]) {
    test(`una clave corrupta en localStorage (${JSON.stringify(value.slice(0, 12))}) no rompe el estudio`, async ({ page }) => {
      await page.addInitScript(([k, v]) => window.localStorage.setItem(k as string, v as string), [KEY, value]);
      await open(page);
      await expect(help(page)).toHaveCount(0);
      await toggle(page).click();
      await expect(help(page)).toBeVisible();
      await page.getByTestId("syntax-help-close").click();
      await expect(help(page)).toHaveCount(0);
    });
  }

  test("sin acceso a localStorage el estudio y la ayuda siguen funcionando", async ({ page }) => {
    await page.addInitScript(() => {
      const boom = () => {
        throw new DOMException("denegado", "SecurityError");
      };
      Object.defineProperty(window, "localStorage", { get: boom, configurable: true });
    });
    await page.goto("/dev/amigurumi");
    await expect(partText(page)).toBeVisible();
    await toggle(page).click();
    await expect(help(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(help(page)).toHaveCount(0);
  });

  test("Insertar con el cursor al inicio del texto no rompe la lectura de lo que ya estaba", async ({ page }) => {
    await open(page);
    await partText(page).evaluate((el: HTMLTextAreaElement) => {
      el.focus();
      el.setSelectionRange(0, 0);
    });
    await toggle(page).click();
    await search(page).fill("Rnd");
    await help(page).locator('[data-example="vuelta"]').getByTestId("syntax-help-insert").click();
    // Se pega como línea nueva debajo de la primera; la primera línea queda como estaba.
    const lines = (await partText(page).inputValue()).split("\n");
    expect(lines.length).toBeGreaterThan(2);
    await expect(page.getByTestId("read-status")).toBeVisible();
  });
});
