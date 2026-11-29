/**
 * Destellos de lurex o hilo metalizado (R4), puros y deterministas: sin azar ni reloj. Cada punto se divide en
 * `SPARKLE_CELLS_U × SPARKLE_CELLS_V` celdas; cada celda tiene o no una chispa según un hash entero de la **semilla del
 * punto** (atributo `seed` de R3) y del **índice de la celda** (la posición en el punto). La chispa tiene un centro y una
 * faceta inclinada propios, así que brilla solo cuando la luz se refleja en ella hacia la cámara: chispas discretas que
 * aparecen y desaparecen al girar, no un brillo general.
 *
 * El sombreador (`SPARKLE_GLSL`) usa **el mismo hash** con enteros sin signo de GLSL ES 3.00 (multiplicación módulo
 * 2³²), y la parte fraccionaria toma los 24 bits altos (exactos en `float`): la versión en TypeScript es la referencia de
 * las pruebas. Con `metallic = 0` (fibra sin metalizado o aspecto neutro) no hay ninguna chispa.
 */
import { SPARKLE_CELLS_U, SPARKLE_CELLS_V, SPARKLE_DENSITY, SPARKLE_TILT } from "./constants.ts";

/** Hash entero de 32 bits ("lowbias32", de Chris Wellons): mezcla con desplazamientos y dos multiplicaciones. */
export function sparkleHash(x: number): number {
  let h = x >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/** 24 bits altos del hash en [0, 1) (exactos en un `float` de GLSL). */
export const unitOf = (h: number): number => (h >>> 8) / 16777216;

/** Constante con que se separa la primera llamada del hash de la clave de la celda. */
export const SPARKLE_SALT = 0x9e3779b9;

export interface SparkleCell {
  /** Centro de la chispa dentro de la celda (0 a 1). */
  cx: number;
  cy: number;
  /** Inclinación de la faceta a lo ancho y a lo alto del punto (−`SPARKLE_TILT` a `SPARKLE_TILT`). */
  tx: number;
  ty: number;
}

/** Fracción de celdas con chispa para un contenido metalizado `metallic` (0 a 1). Valores no finitos cuentan como 0. */
export function sparkleDensity(metallic: number): number {
  const m = Number.isFinite(metallic) ? Math.min(1, Math.max(0, metallic)) : 0;
  return Math.min(1, m * SPARKLE_DENSITY);
}

/**
 * Chispa de la celda `(iu, iv)` del punto de semilla `seed` (0 a 255), o `null` si la celda no tiene. Determinista.
 */
export function sparkleCell(seed: number, iu: number, iv: number, metallic: number): SparkleCell | null {
  const density = sparkleDensity(metallic);
  if (density <= 0) return null;
  const s = Math.max(0, Math.min(255, Math.floor(Number.isFinite(seed) ? seed : 0)));
  const cu = ((Math.floor(iu) % SPARKLE_CELLS_U) + SPARKLE_CELLS_U) % SPARKLE_CELLS_U;
  const cv = ((Math.floor(iv) % SPARKLE_CELLS_V) + SPARKLE_CELLS_V) % SPARKLE_CELLS_V;
  const key = ((s << 8) | (cv * SPARKLE_CELLS_U + cu)) >>> 0;
  const h0 = sparkleHash((key + SPARKLE_SALT) >>> 0);
  if (!(unitOf(h0) < density)) return null;
  const h1 = sparkleHash(h0);
  const h2 = sparkleHash(h1);
  const h3 = sparkleHash(h2);
  // La faceta sale de un solo hash: 16 bits para cada inclinación.
  return { cx: 0.2 + 0.6 * unitOf(h1), cy: 0.2 + 0.6 * unitOf(h2), tx: (2 * ((h3 >>> 16) / 65536) - 1) * SPARKLE_TILT, ty: (2 * ((h3 & 0xffff) / 65536) - 1) * SPARKLE_TILT };
}

/** Celda de un punto `(u, v)` del punto (u y v se toman módulo 1). */
export function sparkleCellOf(u: number, v: number): [number, number] {
  const fu = u - Math.floor(u);
  const fv = v - Math.floor(v);
  return [Math.min(SPARKLE_CELLS_U - 1, Math.floor(fu * SPARKLE_CELLS_U)), Math.min(SPARKLE_CELLS_V - 1, Math.floor(fv * SPARKLE_CELLS_V))];
}

const hex = (x: number): string => `0x${(x >>> 0).toString(16)}u`;

/**
 * Funciones GLSL (ES 3.00) del destello: el mismo hash y la misma regla que `sparkleCell`. `fiberSparkle` devuelve
 * `vec4(cx, cy, tx, ty)` y deja `fiberActive` en 1 si la celda tiene chispa.
 */
export const SPARKLE_GLSL = `uint fiberHash(uint x) {
  x ^= x >> 16u;
  x *= ${hex(0x7feb352d)};
  x ^= x >> 15u;
  x *= ${hex(0x846ca68b)};
  x ^= x >> 16u;
  return x;
}
float fiberUnit(uint h) { return float(h >> 8u) / 16777216.0; }
vec4 fiberSparkle(uint seed, int iu, int iv, float density, out float fiberActive) {
  uint key = (seed << 8u) | uint(iv * ${SPARKLE_CELLS_U} + iu);
  uint h0 = fiberHash(key + ${hex(SPARKLE_SALT)});
  fiberActive = fiberUnit(h0) < density ? 1.0 : 0.0;
  uint h1 = fiberHash(h0);
  uint h2 = fiberHash(h1);
  uint h3 = fiberHash(h2);
  return vec4(0.2 + 0.6 * fiberUnit(h1), 0.2 + 0.6 * fiberUnit(h2), (2.0 * float(h3 >> 16u) / 65536.0 - 1.0) * SPARKLE_TILT, (2.0 * float(h3 & 65535u) / 65536.0 - 1.0) * SPARKLE_TILT);
}`;
