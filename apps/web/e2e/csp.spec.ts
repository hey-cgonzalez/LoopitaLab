import { expect, test, waitForHydration } from "./support/estudio.ts";

/*
 * P3.1: CSP completa con nonce por solicitud. Cada página lleva la cabecera con un nonce nuevo, los scripts de la
 * página lo llevan, y nada se bloquea: ni scripts, ni estilos, ni conexiones (el evento `securitypolicyviolation`
 * queda en cero). La suite completa corre con esta CSP, así que un script bloqueado también rompería la hidratación.
 */
const PAGES = ["/", "/ingresar", "/registro", "/recuperar", "/privacidad", "/terminos", "/dev/estudio", "/dev/amigurumi"];

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { __csp: string[] };
    w.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
});

for (const path of PAGES) {
  test(`CSP con nonce en ${path}: sin bloqueos`, async ({ page }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    const csp = (await response!.allHeaders())["content-security-policy"] ?? "";
    const nonce = /'nonce-([^']+)'/.exec(csp)?.[1];
    expect(nonce, "la CSP trae nonce").toBeTruthy();
    expect(csp).toContain("'strict-dynamic'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-(inline|eval)'/);
    // Una página con nonce no puede quedar en un caché compartido: se reutilizaría el nonce (revisión de P3, hallazgo 3).
    expect((await response!.allHeaders())["cache-control"] ?? "", "Cache-Control de la página").toMatch(/no-store/);
    await waitForHydration(page.locator("body a").first());
    await page.waitForLoadState("networkidle");
    // Todos los scripts del HTML del servidor llevan el nonce de esta respuesta. Los que el runtime carga después
    // (chunks diferidos, Turnstile) no lo necesitan: los permite `'strict-dynamic'`.
    const tags = (await response!.text()).match(/<script\b[^>]*>/g) ?? [];
    expect(tags.length).toBeGreaterThan(0);
    for (const tag of tags) expect(tag, tag).toContain(`nonce="${nonce}"`);
    expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp)).toEqual([]);
  });
}

test("el nonce cambia en cada solicitud", async ({ page }) => {
  const a = (await (await page.goto("/ingresar"))!.allHeaders())["content-security-policy"];
  const b = (await (await page.goto("/ingresar"))!.allHeaders())["content-security-policy"];
  expect(/'nonce-([^']+)'/.exec(a!)?.[1]).not.toBe(/'nonce-([^']+)'/.exec(b!)?.[1]);
});

test("robots.txt y sitemap.xml: solo las rutas públicas", async ({ request }) => {
  const robots = await request.get("/robots.txt");
  expect(robots.status()).toBe(200);
  const r = await robots.text();
  for (const p of ["/disenos", "/proyectos", "/cuenta", "/api", "/dev"]) expect(r).toContain(`Disallow: ${p}`);
  expect(r).toMatch(/Sitemap: https?:\/\/[^\s]+\/sitemap\.xml/);
  const sitemap = await request.get("/sitemap.xml");
  expect(sitemap.status()).toBe(200);
  const locs = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]!).pathname);
  expect(locs).toEqual(["/", "/privacidad", "/terminos"]);
});

test("beta a la vista en el acceso, el registro y las páginas legales", async ({ page }) => {
  for (const ruta of ["/ingresar", "/registro", "/recuperar", "/privacidad", "/terminos"]) {
    await page.goto(ruta);
    await expect(page.getByTestId("beta-badge"), ruta).toBeVisible();
  }
  await page.goto("/registro");
  await expect(page.getByTestId("beta-notice")).toContainText("Estás entrando a una beta");
});

test("portada: marca de beta, aviso de prototipo y metadatos Open Graph", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("beta-badge")).toHaveText("Beta");
  await expect(page.getByTestId("beta-notice")).toContainText("Versión beta");
  await expect(page.getByTestId("beta-note")).toContainText("teje siempre una muestra");
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "LoopitaLab");
  await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute("content", "es_CL");
  await expect(page.getByRole("link", { name: "Política de privacidad" })).toBeVisible();
});
