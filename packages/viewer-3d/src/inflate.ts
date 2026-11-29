/**
 * Relleno estimado: relajación determinista del meridiano (ADR 0015, sección 2, opción A-c). Un punto por anillo,
 * `Pⱼ = (rⱼ, zⱼ)`, con límites de estiramiento a lo largo de la vuelta (`HOOP`) y del meridiano (`MERIDIAN`).
 *
 * 1. **Forma límite** (cerrada, sin iterar): cada radio en su tope de vuelta, `r⁰ × INFLATE_HOOP_STRETCH`, acotado para
 *    que ningún tramo pase su tope de meridiano (`radialFix`), y cada tramo del meridiano en su tope,
 *    `ℓ × INFLATE_MERIDIAN_STRETCH`, conservando el paso radial y el sentido del paso vertical (en un tramo plano, hacia
 *    +z: la tapa de abajo queda con el centro más bajo que su borde y la de arriba más alta). Es la forma en que la
 *    presión ya alcanzó los límites de la tela: "la magnitud final la fijan los límites de estiramiento" (ADR 0015).
 * 2. **Relajación** (`INFLATE_ITERATIONS`, cantidad fija, tipo Jacobi: cada paso lee el estado anterior): la presión
 *    lleva cada anillo hacia la forma límite (`INFLATE_PRESSURE`) y el suavizado (rigidez de flexión) hacia el promedio
 *    de sus vecinos (`INFLATE_SMOOTHING`), salvo en los anillos bisagra; después, `INFLATE_CONSTRAINT_PASSES` pasadas de
 *    proyección de las restricciones. Redondea los quiebres de la forma límite (el borde de una tapa, el eje).
 * 3. **Barrido final** exacto (`radialFix` y `sweep`): las restricciones quedan dentro del redondeo.
 *
 * Desviación del ADR 0015 (sección 2, medida en R5): con la presión aplicada por la normal, la relajación no converge
 * en 64 iteraciones (entre 64 y 128 el fixture A se movía 1,3 anchos de punto) y su punto fijo, el de máximo volumen,
 * daba +31 % a +42 % de alto en el fixture A (las tapas se vuelven conos). Con la presión como atracción hacia la forma
 * límite, el error se reduce a un factor `(1 − INFLATE_PRESSURE − …)` por iteración: con 64 iteraciones, el fixture A
 * cambia menos de 1e-6 anchos de punto al doblarlas (R5-S5).
 *
 * **Determinismo**: este módulo usa solo `+ − × ÷` y la raíz cuadrada en `Float64` (IEEE 754 exige redondearlas de forma
 * exacta), más comparaciones. Ninguna función trascendente, ni azar ni reloj: el mismo documento da los mismos bits en
 * cualquier motor de JS que cumpla la norma. Una prueba revisa el texto de este archivo (R5-S3). No hay criterio de
 * parada por tolerancia: cambiaría la cantidad de pasos entre plataformas. Las pasadas de proyección van en un orden
 * fijo (del anillo 1 al último), así que son deterministas aunque no sean de tipo Jacobi.
 *
 * Todas las cifras son **supuestos** (no hay fuente para la forma de una pieza rellena): se recalibran con las fotos de
 * `docs/referencia-pb-3d.md` §5, preguntas 10 a 17. Los contratos no dependen de los valores.
 */
import type { RingGeometry } from "./geometry.ts";

/** Iteraciones de la relajación. Numérica (R5-S5 exige convergencia con el doble). */
export const INFLATE_ITERATIONS = 64;
/** Pasadas de proyección de las restricciones por iteración. Numérica. */
export const INFLATE_CONSTRAINT_PASSES = 2;
/**
 * Presión: fracción del camino hacia la forma límite que recorre cada anillo por iteración (0 a 1). Con el suavizado
 * fija qué tan redondos quedan los quiebres, no la magnitud. Supuesto, validar con fotos (referencia-pb-3d §5,
 * preguntas 10 y 11). El ADR proponía 0,05 anchos de punto por la normal; ver la desviación arriba.
 */
export const INFLATE_PRESSURE = 0.25;
/** Suavizado (rigidez de flexión), 0 a 1 por iteración. Supuesto, validar con fotos (referencia-pb-3d §5, preguntas 10 y 11). */
export const INFLATE_SMOOTHING = 0.25;
/**
 * Cuánto puede abrirse la circunferencia de una vuelta: es la **firmeza del relleno**. Supuesto, validar con fotos
 * (referencia-pb-3d §5, preguntas 10, 11 y 12).
 */
export const INFLATE_HOOP_STRETCH = 1.04;
/** Cuánto puede cerrarse. Supuesto, validar con fotos (referencia-pb-3d §5, preguntas 10, 11 y 12). */
export const INFLATE_HOOP_MIN = 0.98;
/**
 * Estiramiento del meridiano entre dos anillos. **1,045 y no el 1,06 del ADR**: con 1,06 el fixture A crecía un 24 %
 * de alto, fuera del ± 15 % de R5-S5 (las tapas planas se abomban `√(M² − H²)` del radio). Supuesto, validar con fotos
 * (referencia-pb-3d §5, preguntas 11 y 12).
 */
export const INFLATE_MERIDIAN_STRETCH = 1.045;
/** Supuesto, validar con fotos (referencia-pb-3d §5, preguntas 11 y 12). */
export const INFLATE_MERIDIAN_MIN = 0.97;
/** Comprobación final: ningún anillo se aleja de su radio más que esto por el radio máximo. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 10). */
export const INFLATE_MAX_RADIAL_GAIN = 0.12;
/**
 * Una vuelta es **bisagra** (su anillo de abajo no se suaviza, la esquina sigue marcada) si trabaja esta fracción de sus
 * puntos o más solo en hebra trasera o solo en hebra delantera. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 16).
 */
export const INFLATE_HINGE_LOOP_FRACTION = 0.5;
/** Tolerancia relativa de las restricciones en la comprobación final (ADR 0015, sección 2). */
export const INFLATE_CONSTRAINT_TOLERANCE = 1e-6;

export interface InflatedRings {
  /** Radio de cada anillo, en cm. */
  r: Float64Array;
  /** Altura de cada anillo, en cm (el anillo 0 en 0). */
  z: Float64Array;
  /** Estiramiento del meridiano por tramo (largo nuevo / largo de reposo); 1 en el anillo 0. Dato, no se dibuja en R5. */
  stretch: Float64Array;
}

/**
 * Infla el meridiano de una pieza cerrada. `hinge[j] = 1` marca los anillos que no se suavizan (bisagra de hebra
 * trasera o delantera). Devuelve `null` si no pasa las comprobaciones finales (todo finito, meridiano sin cruces,
 * restricciones dentro de `INFLATE_CONSTRAINT_TOLERANCE` y ganancia radial acotada): la parte se dibuja sin inflar y su
 * estado es `"unstable"`. Nunca lanza. `iterations` solo existe para la prueba de convergencia (R5-S5).
 */
export function inflateRings(base: RingGeometry, ctx: { stitchWidthCm: number; hinge: Uint8Array; iterations?: number }): InflatedRings | null {
  const n = base.count;
  const w = ctx.stitchWidthCm;
  if (!(n >= 3) || !(w > 0) || !(w < Infinity)) return null;
  const J = n - 1;
  const r0 = base.r;
  const z0 = base.z;
  const rest = new Float64Array(n);
  for (let j = 1; j < n; j++) {
    const dr = r0[j]! - r0[j - 1]!;
    const dz = z0[j]! - z0[j - 1]!;
    rest[j] = Math.sqrt(dr * dr + dz * dz);
  }

  // 1. Forma límite.
  const lr = new Float64Array(n);
  const lz = new Float64Array(n);
  for (let j = 0; j < n; j++) lr[j] = r0[j]! * INFLATE_HOOP_STRETCH;
  radialFix(lr, r0, rest);
  for (let j = 1; j < n; j++) {
    const dr = lr[j]! - lr[j - 1]!;
    const hi = rest[j]! * INFLATE_MERIDIAN_STRETCH;
    const nd = hi * hi > dr * dr ? Math.sqrt(hi * hi - dr * dr) : 0;
    lz[j] = lz[j - 1]! + (z0[j]! - z0[j - 1]! < 0 ? -nd : nd);
  }

  // 2. Relajación desde la forma sin relleno.
  let r = Float64Array.from(r0);
  let z = Float64Array.from(z0);
  let rn = new Float64Array(n);
  let zn = new Float64Array(n);
  const hinge = ctx.hinge;
  const p = INFLATE_PRESSURE;
  const s = INFLATE_SMOOTHING;
  const it = ctx.iterations;
  const iterations = typeof it === "number" && it >= 0 && it <= 4096 ? it - (it % 1) : INFLATE_ITERATIONS;
  for (let k = 0; k < iterations; k++) {
    for (let j = 0; j < n; j++) {
      let pr = r[j]! + p * (lr[j]! - r[j]!);
      let pz = z[j]! + p * (lz[j]! - z[j]!);
      if (hinge[j] !== 1) {
        // Vecinos; en los extremos, el espejo del vecino respecto del eje (la tapa es lisa en el eje).
        const ar = j > 0 && j < J ? 0.5 * (r[j - 1]! + r[j + 1]!) : 0;
        const az = j === 0 ? z[1]! : j === J ? z[J - 1]! : 0.5 * (z[j - 1]! + z[j + 1]!);
        pr += s * (ar - r[j]!);
        pz += s * (az - z[j]!);
      }
      rn[j] = pr;
      zn[j] = pz;
    }
    [r, rn] = [rn, r];
    [z, zn] = [zn, z];
    for (let q = 0; q < INFLATE_CONSTRAINT_PASSES; q++) project(r, z, r0, z0, rest);
  }

  // 3. Barrido final exacto.
  radialFix(r, r0, rest);
  sweep(r, z, rest);
  const shift = z[0]!;
  if (shift !== 0) for (let j = 0; j < n; j++) z[j] = z[j]! - shift;

  // Comprobaciones finales.
  let maxR0 = 0;
  for (let j = 0; j < n; j++) if (r0[j]! > maxR0) maxR0 = r0[j]!;
  const stretch = new Float64Array(n);
  stretch[0] = 1;
  for (let j = 0; j < n; j++) {
    const rj = r[j]!;
    const zj = z[j]!;
    if (!(rj >= 0) || !(rj < Infinity) || !(zj > -Infinity) || !(zj < Infinity)) return null;
    const tol = INFLATE_CONSTRAINT_TOLERANCE * (r0[j]! > 0 ? r0[j]! : w);
    if (rj < r0[j]! * INFLATE_HOOP_MIN - tol || rj > r0[j]! * INFLATE_HOOP_STRETCH + tol) return null;
    const gain = rj - r0[j]!;
    if ((gain < 0 ? -gain : gain) > INFLATE_MAX_RADIAL_GAIN * maxR0) return null;
    if (j === 0) continue;
    const dr = rj - r[j - 1]!;
    const dz = zj - z[j - 1]!;
    const d = Math.sqrt(dr * dr + dz * dz);
    const l = rest[j]!;
    const lt = INFLATE_CONSTRAINT_TOLERANCE * (l > 0 ? l : w);
    if (d < l * INFLATE_MERIDIAN_MIN - lt || d > l * INFLATE_MERIDIAN_STRETCH + lt) return null;
    stretch[j] = l > 0 ? d / l : 1;
  }
  if (crosses(r, z)) return null;
  return { r, z, stretch };
}

/**
 * Una pasada de proyección: los tramos del meridiano a `[ℓ × MIN, ℓ × STRETCH]` (en orden fijo, del anillo 1 al último:
 * cada tramo mueve sus dos extremos la mitad), después cada radio a `[r⁰ × HOOP_MIN, r⁰ × HOOP_STRETCH]` (y ≥ 0), y por
 * último el anillo 0 vuelve al origen en altura (traslación de toda la pieza, que no cambia la forma).
 */
function project(r: Float64Array, z: Float64Array, r0: Float64Array, z0: Float64Array, rest: Float64Array): void {
  const n = r.length;
  for (let j = 1; j < n; j++) {
    const l = rest[j]!;
    let dr = r[j]! - r[j - 1]!;
    let dz = z[j]! - z[j - 1]!;
    const d = Math.sqrt(dr * dr + dz * dz);
    const lo = l * INFLATE_MERIDIAN_MIN;
    const hi = l * INFLATE_MERIDIAN_STRETCH;
    let target: number;
    if (d > hi) target = hi;
    else if (d < lo) target = lo;
    else continue;
    if (!(d > 1e-12)) {
      // Anillos coincidentes: se separan en la dirección de reposo.
      if (!(l > 0)) continue;
      dr = r0[j]! - r0[j - 1]!;
      dz = z0[j]! - z0[j - 1]!;
      const half = (0.5 * target) / l;
      r[j - 1] = r[j - 1]! - dr * half;
      z[j - 1] = z[j - 1]! - dz * half;
      r[j] = r[j]! + dr * half;
      z[j] = z[j]! + dz * half;
      continue;
    }
    const c = (0.5 * (d - target)) / d;
    r[j - 1] = r[j - 1]! + dr * c;
    z[j - 1] = z[j - 1]! + dz * c;
    r[j] = r[j]! - dr * c;
    z[j] = z[j]! - dz * c;
  }
  for (let j = 0; j < n; j++) {
    const lo = r0[j]! * INFLATE_HOOP_MIN;
    const hi = r0[j]! * INFLATE_HOOP_STRETCH;
    const x = r[j]!;
    r[j] = x < lo ? lo : x > hi ? hi : x < 0 ? 0 : x;
  }
  const shift = z[0]!;
  if (shift !== 0) for (let j = 0; j < n; j++) z[j] = z[j]! - shift;
}

/**
 * Radios dentro de su rango de vuelta y con pasos radiales que caben en el tope del meridiano: dos idas y vueltas fijas
 * (del anillo 1 al último y de vuelta), cada anillo acotado por su vecino ya ajustado. Cada radio queda siempre dentro de
 * su rango de vuelta; si un paso no cabe, lo descarta la comprobación final.
 */
function radialFix(r: Float64Array, r0: Float64Array, rest: Float64Array): void {
  const n = r.length;
  const clampTo = (i: number, other: number, m: number): void => {
    let lo = other - m;
    let hi = other + m;
    const hl = r0[i]! * INFLATE_HOOP_MIN;
    const hh = r0[i]! * INFLATE_HOOP_STRETCH;
    if (hl > lo) lo = hl;
    if (hh < hi) hi = hh;
    if (lo < 0) lo = 0;
    if (lo <= hi) r[i] = r[i]! < lo ? lo : r[i]! > hi ? hi : r[i]!;
  };
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 1; j < n; j++) clampTo(j, r[j - 1]!, rest[j]! * INFLATE_MERIDIAN_STRETCH);
    for (let j = n - 1; j >= 1; j--) clampTo(j - 1, r[j]!, rest[j]! * INFLATE_MERIDIAN_STRETCH);
  }
}

/**
 * Barrido final, del anillo 1 al último: con el anillo anterior ya fijo, cada tramo conserva su paso radial y el sentido
 * de su paso vertical, y lleva su largo a `[ℓ × MIN, ℓ × STRETCH]` cambiando solo el paso vertical (lo de arriba sube o
 * baja con él). Exacto salvo el redondeo de la raíz.
 */
function sweep(r: Float64Array, z: Float64Array, rest: Float64Array): void {
  const n = r.length;
  let shift = 0;
  for (let j = 1; j < n; j++) {
    z[j] = z[j]! + shift;
    const l = rest[j]!;
    const lo = l * INFLATE_MERIDIAN_MIN;
    const hi = l * INFLATE_MERIDIAN_STRETCH;
    const dr = r[j]! - r[j - 1]!;
    const dz = z[j]! - z[j - 1]!;
    const d2 = dr * dr + dz * dz;
    let nd: number;
    if (d2 > hi * hi) nd = hi * hi > dr * dr ? Math.sqrt(hi * hi - dr * dr) : 0;
    else if (d2 < lo * lo) nd = Math.sqrt(lo * lo - dr * dr);
    else continue;
    const next = z[j - 1]! + (dz < 0 ? -nd : nd);
    shift += next - z[j]!;
    z[j] = next;
  }
}

/** Orientación de (a, b, c): > 0 antihoraria, < 0 horaria, 0 alineados. */
const orient = (ar: number, az: number, br: number, bz: number, cr: number, cz: number): number => (br - ar) * (cz - az) - (bz - az) * (cr - ar);

/** true si dos tramos del meridiano que no son vecinos se cortan (O(J²): 10.000 pares con 100 anillos). */
function crosses(r: Float64Array, z: Float64Array): boolean {
  const n = r.length;
  for (let i = 1; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      const d1 = orient(r[i - 1]!, z[i - 1]!, r[i]!, z[i]!, r[j - 1]!, z[j - 1]!);
      const d2 = orient(r[i - 1]!, z[i - 1]!, r[i]!, z[i]!, r[j]!, z[j]!);
      const d3 = orient(r[j - 1]!, z[j - 1]!, r[j]!, z[j]!, r[i - 1]!, z[i - 1]!);
      const d4 = orient(r[j - 1]!, z[j - 1]!, r[j]!, z[j]!, r[i]!, z[i]!);
      if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
    }
  }
  return false;
}
