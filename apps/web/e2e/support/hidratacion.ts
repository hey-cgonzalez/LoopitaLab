import { expect, type Locator, type Page, type Response } from "@playwright/test";

/**
 * Espera a que React haya hidratado el elemento (tiene su fibra). El HTML del servidor ya trae los atributos del
 * editor (`data-cell-px`) y el texto de las partes; con vinext, los componentes de cliente llegan por `import()`
 * dinámico, que no retrasa el evento `load`. Sin esta espera, una prueba podía tocar o escribir antes de que la página
 * tuviera sus manejadores, y la hidratación deshacía lo escrito (prueba de viabilidad en Workers, P1a).
 */
export async function waitForHydration(locator: Locator): Promise<void> {
  await expect
    .poll(() => locator.evaluate((el) => Object.keys(el).some((k) => k.startsWith("__reactFiber$"))), { message: "la página se hidrató" })
    .toBe(true);
}

const patched = new WeakSet<Page>();

/**
 * Con el build de vinext (`E2E_SERVER=vinext`): después de cada `page.goto` y `page.reload` que devuelve HTML, espera a
 * que la aplicación termine de hidratar (`window.__NEXT_HYDRATED`, que vinext marca siempre). Así ninguna prueba toca
 * la página antes de que tenga sus manejadores. Con `next start` no hace nada: Next solo marca esa variable en su
 * modo de pruebas interno, y ahí la hidratación ya termina antes del evento `load`.
 */
export function awaitHydrationOnNavigation(page: Page): void {
  if (process.env.E2E_SERVER !== "vinext" || patched.has(page)) return;
  patched.add(page);
  const wait = async (response: Response | null): Promise<Response | null> => {
    if (response && (response.headers()["content-type"] ?? "").includes("text/html")) {
      await page.waitForFunction(() => (window as unknown as { __NEXT_HYDRATED?: boolean }).__NEXT_HYDRATED === true, null, { timeout: 30_000 });
    }
    return response;
  };
  const goto = page.goto.bind(page);
  const reload = page.reload.bind(page);
  page.goto = async (...args: Parameters<Page["goto"]>) => wait(await goto(...args));
  page.reload = async (...args: Parameters<Page["reload"]>) => wait(await reload(...args));
}
