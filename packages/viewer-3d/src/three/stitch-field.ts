/**
 * Campo de alturas del punto bajo por el derecho (R3; `docs/referencia-pb-3d.md` §1.2 y §1.4), puro y sin GPU: de él
 * salen el mapa de normales, la cavidad (oclusión de la luz indirecta) y la altura del parallax. Sin archivos de imagen
 * ni fotos de lanas (regla de oro 9). Reemplaza la "V de jersey" anterior, que la referencia (§0) marca como error de
 * dominio: en el pb la V ocupa la parte baja y media del punto, y arriba va la fila de lazadas del tope.
 *
 * Elementos (todas las cifras son supuestos, en `constants.ts`):
 * - E0, fondo entre hebras (`PB_FLOOR_H`);
 * - E1 y E2, las dos hebras de la V: cápsulas de perfil redondeado que se **ensanchan hacia arriba** (de 0,36 a 0,46
 *   del punto), inclinadas ≈ 16,5° de la vertical y **abiertas hacia arriba** (la fila 0 de la textura es v = 0, la
 *   base del punto; `flipY = false`). Arriba casi tocan a las del punto vecino y abajo se funden: en un amigurumi
 *   apretado la tela se ve densa y las V llenan el punto;
 * - E2v, el vértice donde se juntan abajo;
 * - E3, la fila de lazadas del tope (v de 0,71 a 1,05): dos lóbulos de media anchura inclinados ±6°, casi continua
 *   entre puntos; las patas montan sobre ella (se toma el máximo);
 * - E4, el surco entre las dos hebras;
 * - cabos: estrías finas que cruzan cada hebra en diagonal (hélice, `PLY_LAY_DEG`).
 *
 * Las distancias se miden en anchos de punto, con v escalada por h/w (`PB_ASPECT_H_OVER_W`, §1.4): una hebra redonda
 * se ve redonda aunque el punto no sea cuadrado. El campo es **periódico en u y en v** (cada elemento se evalúa también
 * corrido un punto a cada lado y una vuelta arriba y abajo): se repite sin costura entre puntos, y la fila E3 de una
 * vuelta empalma con la base de la siguiente. La deriva de la espiral (`lean`) lo cizalla, u' = u + lean × (v − 0,5);
 * con `lean = 0` (el valor de hoy) no hay cizalle.
 */
import { RIM_DEPTH_YARNS, RIM_HEIGHT_YARNS, RIM_UV_EDGE, RIM_UV_GUARD, RIM_UV_SPAN, RIM_YARN_TO_STITCH_RATIO } from "../rim.ts";
import {
  CAVITY_DEPTH_WEIGHT,
  CAVITY_GAIN,
  CAVITY_RADIUS,
  PB_ASPECT_H_OVER_W,
  PB_FLOOR_H,
  PB_GROOVE_H,
  PB_GROOVE_V,
  PB_GROOVE_WIDTH,
  PB_LEG_BOTTOM,
  PB_LEG_H,
  PB_LEG_TOP,
  PB_LEG_WIDTH_BOTTOM,
  PB_LEG_WIDTH_TOP,
  PB_NORMAL_SLOPE,
  PB_TOP_LOOPS_H,
  PB_TOP_LOOPS_HALF,
  PB_TOP_LOOPS_TILT_DEG,
  PB_TOP_LOOPS_V,
  PB_VERTEX_CENTER,
  PB_VERTEX_H,
  PB_VERTEX_RADIUS,
  PB_YARN_TO_STITCH_RATIO,
  PLY_COUNT,
  PLY_DEPTH,
  PLY_LAY_DEG,
  RIM_STRAND_CENTER_S,
  RIM_STRAND_CONVERGE_S,
  RIM_STRAND_H,
  RIM_STRAND_HALF_S,
  STITCH_NORMAL_MAP_SIZE,
} from "./constants.ts";

/** Mano con que se teje (deriva de la espiral, referencia §2). */
export type Handedness = "right" | "left";

/**
 * Deriva efectiva de la espiral vista desde afuera, en puntos por vuelta. La zurda es el **espejo** exacto de la diestra
 * (el signo se invierte) y una pieza tejida del revés hacia afuera (*inside out*) también lo invierte (referencia §2,
 * deducción por validar con fotos). Con las dos, vuelve al signo original. Valores no finitos cuentan como 0.
 */
export function spiralLean(lean: number, opts: { handedness?: Handedness; insideOut?: boolean } = {}): number {
  if (!Number.isFinite(lean) || lean === 0) return 0;
  const sign = (opts.handedness === "left" ? -1 : 1) * (opts.insideOut === true ? -1 : 1);
  return lean * sign;
}

export interface StitchFieldOptions {
  /** Deriva de la espiral en puntos por vuelta, ya con su signo (`spiralLean`). Omitida = 0, sin cizalle. */
  lean?: number;
  /** Cantidad de cabos de cada hebra; 0 = hebras lisas. Omitida = `PLY_COUNT`. */
  plies?: number;
}

const A = PB_ASPECT_H_OVER_W;
/** H más alta de todos los elementos (normaliza la altura del parallax). */
export const STITCH_FIELD_MAX_H = Math.max(PB_LEG_H, PB_VERTEX_H, PB_TOP_LOOPS_H);

/**
 * Cápsula de `(x0, y0)` a `(x1, y1)` (coordenadas físicas: x = u, y = v × h/w), radio `r0` en el primer extremo y `r1`
 * en el segundo (lineal a lo largo del eje), cresta `h`.
 */
interface Capsule {
  x0: number;
  y0: number;
  dx: number;
  dy: number;
  len2: number;
  /** Largo del eje (para la torsión de los cabos). */
  len: number;
  /** Normal unitaria al eje (para la fase de los cabos). */
  nx: number;
  ny: number;
  r0: number;
  r1: number;
  h: number;
  /** Caja (en coordenadas físicas) donde la cápsula sube sobre el fondo. */
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

function capsule(x0: number, y0: number, x1: number, y1: number, r0: number, h: number, r1: number = r0): Capsule {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  // La caja de recorte usa el radio mayor.
  const r = Math.max(r0, r1);
  return {
    x0,
    y0,
    dx,
    dy,
    len2: dx * dx + dy * dy,
    len,
    nx: len > 0 ? -dy / len : 1,
    ny: len > 0 ? dx / len : 0,
    r0,
    r1,
    h,
    minX: Math.min(x0, x1) - r,
    maxX: Math.max(x0, x1) + r,
    minY: Math.min(y0, y1) - r,
    maxY: Math.max(y0, y1) + r,
  };
}

/** Elementos del pb en coordenadas físicas (E1, E2, E2v como cápsula de largo 0, y los dos lóbulos de E3). */
function elements(): Capsule[] {
  const rb = PB_LEG_WIDTH_BOTTOM / 2;
  const rt = PB_LEG_WIDTH_TOP / 2;
  const [bx, by] = PB_LEG_BOTTOM;
  const [tx, ty] = PB_LEG_TOP;
  const left = capsule(bx, by * A, tx, ty * A, rb, PB_LEG_H, rt);
  const right = capsule(1 - bx, by * A, 1 - tx, ty * A, rb, PB_LEG_H, rt);
  const [vx, vy] = PB_VERTEX_CENTER;
  const vertex = capsule(vx, vy * A, vx, vy * A, PB_VERTEX_RADIUS, PB_VERTEX_H);
  // E3: el lóbulo izquierdo va de u ≈ 0 a u ≈ 0,5 subiendo `PB_TOP_LOOPS_TILT_DEG`; el derecho es su espejo.
  const th = (PB_TOP_LOOPS_TILT_DEG * Math.PI) / 180;
  const half = 0.25;
  const cy = PB_TOP_LOOPS_V * A;
  const ex = half * Math.cos(th);
  const ey = half * Math.sin(th);
  const loopR = PB_TOP_LOOPS_HALF * A;
  const loopL = capsule(0.25 - ex, cy - ey, 0.25 + ex, cy + ey, loopR, PB_TOP_LOOPS_H);
  const loopRgt = capsule(0.75 + ex, cy - ey, 0.75 - ex, cy + ey, loopR, PB_TOP_LOOPS_H);
  return [left, right, vertex, loopL, loopRgt];
}

const ELEMENTS = elements();
const PLY_LAY = Math.tan((PLY_LAY_DEG * Math.PI) / 180);

/**
 * Altura de una cápsula en el punto físico (x, y), o −1 si queda fuera. Perfil circular (hebra redonda) de radio
 * r(t) = r0 + (r1 − r0) t a lo largo del eje, con cabos en hélice.
 */
function capsuleHeight(c: Capsule, x: number, y: number, plies: number): number {
  if (x < c.minX || x > c.maxX || y < c.minY || y > c.maxY) return -1;
  const px = x - c.x0;
  const py = y - c.y0;
  let t = c.len2 > 0 ? (px * c.dx + py * c.dy) / c.len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = px - t * c.dx;
  const qy = py - t * c.dy;
  const r = c.r0 + (c.r1 - c.r0) * t;
  const d2 = (qx * qx + qy * qy) / (r * r);
  if (d2 >= 1) return -1;
  let p = Math.sqrt(1 - d2);
  if (plies > 0 && c.len2 > 0) {
    // Fase a través de la hebra (−1 a 1 de borde a borde), corrida a lo largo del eje por la torsión: las estrías
    // entre cabos cruzan la hebra en diagonal (s' = s + a lo largo × tan(PLY_LAY_DEG) / r).
    const along = t * c.len;
    const s = (px * c.nx + py * c.ny) / r + (along * PLY_LAY) / r;
    const phase = (plies * (s + 1)) / 2;
    p *= 1 - PLY_DEPTH * (0.5 + 0.5 * Math.cos(2 * Math.PI * phase));
  }
  return PB_FLOOR_H + (c.h - PB_FLOOR_H) * p;
}

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Muestra del campo en un punto: altura H y la **dirección local de la hebra** que domina ahí (R4, brillo a lo largo de
 * la hebra). `dx`, `dy` es el eje de la hebra en coordenadas físicas (x = u, y = v × h/w; unitario) y `w` su peso de 0 a
 * 1 (el perfil de la hebra: 1 en la cresta, 0 en el borde o donde manda el fondo, el vértice E2v o el surco E4).
 */
export interface StrandSample {
  h: number;
  dx: number;
  dy: number;
  w: number;
}

/**
 * Altura de una cápsula y su perfil `p` (0 a 1), o `null` fuera. Igual que `capsuleHeight`, pero devuelve también el
 * perfil (para el peso de la dirección).
 */
function capsuleSample(c: Capsule, x: number, y: number, plies: number, out: { h: number; p: number }): boolean {
  const e = capsuleHeight(c, x, y, plies);
  if (e < 0) return false;
  out.h = e;
  out.p = c.h > PB_FLOOR_H ? (e - PB_FLOOR_H) / (c.h - PB_FLOOR_H) : 0;
  return true;
}

const tmpSample = { h: 0, p: 0 };

/**
 * Altura H (0 a 1) del pb por el derecho en (u, v) y la hebra que domina. Periódica en u y en v con `lean = 0`. Pura:
 * se prueba sin GPU.
 */
export function stitchSampleAt(u: number, v: number, opts: StitchFieldOptions = {}): StrandSample {
  const lean = Number.isFinite(opts.lean) ? (opts.lean as number) : 0;
  const plies = opts.plies === undefined ? PLY_COUNT : Math.max(0, Math.floor(opts.plies));
  let uu = u + lean * (v - 0.5);
  uu -= Math.floor(uu);
  const vv = v - Math.floor(v);
  const y = vv * A;
  let h = PB_FLOOR_H;
  let best: Capsule | null = null;
  let bestP = 0;
  for (const c of ELEMENTS) {
    // El elemento y sus copias en el punto de al lado y en la vuelta de arriba y de abajo.
    for (let k = -1; k <= 1; k++) {
      for (let m = -1; m <= 1; m++) {
        if (capsuleSample(c, uu + k, y + m * A, plies, tmpSample) && tmpSample.h > h) {
          h = tmpSample.h;
          best = c;
          bestP = tmpSample.p;
        }
      }
    }
  }
  // E4: surco entre las dos hebras (un techo que baja la altura en u = 0,5, solo en su rango de v).
  const [g0, g1] = PB_GROOVE_V;
  const inV = smoothstep(g0 - 0.05, g0 + 0.05, vv) * (1 - smoothstep(g1 - 0.05, g1 + 0.05, vv));
  const ceiling = PB_GROOVE_H + (1 - PB_GROOVE_H) * smoothstep(0, PB_GROOVE_WIDTH / 2, Math.abs(uu - 0.5)) + (1 - inV);
  if (h > ceiling) {
    const cut = Math.max(PB_FLOOR_H, ceiling);
    bestP *= h > PB_FLOOR_H ? (cut - PB_FLOOR_H) / (h - PB_FLOOR_H) : 0;
    h = cut;
  }
  // El vértice E2v es una cápsula de largo 0: no tiene eje, así que no aporta dirección.
  if (!best || best.len === 0) return { h, dx: 1, dy: 0, w: 0 };
  return { h, dx: best.dx / best.len, dy: best.dy / best.len, w: Math.min(1, Math.max(0, bestP)) };
}

/**
 * Altura H (0 a 1) del pb por el derecho en (u, v), en coordenadas del punto. Periódica en u y en v con `lean = 0`.
 * Pura: se prueba sin GPU.
 */
export function stitchHeightAt(u: number, v: number, opts: StitchFieldOptions = {}): number {
  return stitchSampleAt(u, v, opts).h;
}

/** Alturas H del relieve (0 a 1), fila mayor, `size × size`; la fila 0 es v = 0 (la base del punto). Pura. */
export function stitchHeightField(size: number = STITCH_NORMAL_MAP_SIZE, opts: StitchFieldOptions = {}): Float32Array {
  const n = Math.max(1, Math.floor(size));
  const h = new Float32Array(n * n);
  for (let y = 0; y < n; y++) {
    const v = (y + 0.5) / n;
    for (let x = 0; x < n; x++) h[y * n + x] = stitchHeightAt((x + 0.5) / n, v, opts);
  }
  return h;
}

/**
 * Dirección de la hebra en cada texel (R4): `size × size × 2`, fila mayor, como **ángulo doble** por su peso
 * (cos 2θ · w, sin 2θ · w). El eje de una hebra no tiene sentido (θ y θ + π son la misma hebra), y el ángulo doble se
 * puede filtrar (mipmaps, interpolación) sin que dos hebras casi iguales se anulen. Pura.
 */
export function stitchStrandField(size: number = STITCH_NORMAL_MAP_SIZE, opts: StitchFieldOptions = {}): Float32Array {
  const n = Math.max(1, Math.floor(size));
  const out = new Float32Array(n * n * 2);
  for (let y = 0; y < n; y++) {
    const v = (y + 0.5) / n;
    for (let x = 0; x < n; x++) {
      const s = stitchSampleAt((x + 0.5) / n, v, opts);
      const k = (y * n + x) * 2;
      out[k] = (s.dx * s.dx - s.dy * s.dy) * s.w;
      out[k + 1] = 2 * s.dx * s.dy * s.w;
    }
  }
  return out;
}

// ---------------------------------------------------------------- Relieve propio del borde (R4)

/**
 * Perímetro de la sección del tubo del borde (R2), en anchos de punto: elipse de semiejes `RIM_DEPTH_YARNS · d / 2`
 * (radial) y `RIM_HEIGHT_YARNS · d / 2` (alto), con d = `RIM_YARN_TO_STITCH_RATIO` (fórmula de Ramanujan). Es la escala
 * física de la coordenada `s` (0 a 1 alrededor del tubo) del campo del borde.
 */
export const RIM_PERIMETER_WIDTHS: number = (() => {
  const a = (RIM_DEPTH_YARNS * RIM_YARN_TO_STITCH_RATIO) / 2;
  const b = (RIM_HEIGHT_YARNS * RIM_YARN_TO_STITCH_RATIO) / 2;
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)));
})();

const P = RIM_PERIMETER_WIDTHS;

/**
 * Las dos hebras del borde (la delantera y la trasera de cada punto: la "V acostada", referencia §1.1 y §4), en
 * coordenadas físicas x = u, y = s × perímetro. Recorren el punto a lo largo (u de 0 a 1) y se juntan hacia u = 0: en
 * u = 0 las dos hebras quedan más cerca del lomo del tubo (s = ½) y el surco entre ellas es bajo; en u = 1 se separan.
 */
function rimElements(): Capsule[] {
  const r = RIM_STRAND_HALF_S * P;
  const s0 = RIM_STRAND_CENTER_S + RIM_STRAND_CONVERGE_S;
  const s1 = RIM_STRAND_CENTER_S;
  const front = capsule(0, s0 * P, 1, s1 * P, r, RIM_STRAND_H);
  const back = capsule(0, (1 - s0) * P, 1, (1 - s1) * P, r, RIM_STRAND_H);
  return [front, back];
}
const RIM_ELEMENTS = rimElements();

/**
 * Campo del borde en (u, s): `u` de 0 a 1 a lo largo del punto (como en el punto) y `s` de 0 a 1 alrededor del tubo,
 * desde abajo (donde el tubo entra en la tela) por afuera, el lomo (s = ½) y por adentro. Periódico en u y en s. Las
 * hebras del borde montan en el tubo; abajo (s cerca de 0 o 1) queda el pliegue con la tela, a la altura del fondo.
 * Mismas unidades de H que el punto, así que las normales salen con la misma pendiente. Puro.
 */
export function rimSampleAt(u: number, s: number, opts: { plies?: number } = {}): StrandSample {
  const plies = opts.plies === undefined ? PLY_COUNT : Math.max(0, Math.floor(opts.plies));
  const uu = u - Math.floor(u);
  const y = (s - Math.floor(s)) * P;
  let h = PB_FLOOR_H;
  let best: Capsule | null = null;
  let bestP = 0;
  for (const c of RIM_ELEMENTS) {
    for (let k = -1; k <= 1; k++) {
      for (let m = -1; m <= 1; m++) {
        if (capsuleSample(c, uu + k, y + m * P, plies, tmpSample) && tmpSample.h > h) {
          h = tmpSample.h;
          best = c;
          bestP = tmpSample.p;
        }
      }
    }
  }
  if (!best) return { h, dx: 1, dy: 0, w: 0 };
  return { h, dx: best.dx / best.len, dy: best.dy / best.len, w: Math.min(1, Math.max(0, bestP)) };
}

// ---------------------------------------------------------------- Filtros sobre el campo

/** Promedio de caja separable de `w × h` con borde que se repite (radios en texeles, en x y en y). */
function boxBlurRect(src: Float32Array, w: number, h: number, rx: number, ry: number): Float32Array {
  const ax = Math.max(0, Math.floor(rx));
  const ay = Math.max(0, Math.floor(ry));
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const wrapX = (i: number) => ((i % w) + w) % w;
  const wrapY = (i: number) => ((i % h) + h) % h;
  const kx = 1 / (2 * ax + 1);
  const ky = 1 / (2 * ay + 1);
  for (let y = 0; y < h; y++) {
    let acc = 0;
    for (let i = -ax; i <= ax; i++) acc += src[y * w + wrapX(i)]!;
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = acc * kx;
      acc += src[y * w + wrapX(x + ax + 1)]! - src[y * w + wrapX(x - ax)]!;
    }
  }
  for (let x = 0; x < w; x++) {
    let acc = 0;
    for (let i = -ay; i <= ay; i++) acc += tmp[wrapY(i) * w + x]!;
    for (let y = 0; y < h; y++) {
      out[y * w + x] = acc * ky;
      acc += tmp[wrapY(y + ay + 1) * w + x]! - tmp[wrapY(y - ay) * w + x]!;
    }
  }
  return out;
}

/** Cavidad de un campo de `w × rows` con `rowsPerWidth` filas por ancho de punto (mismo criterio que `stitchCavity`). */
function cavityRect(h: Float32Array, w: number, rows: number, rowsPerWidth: number): Float32Array {
  const blur = boxBlurRect(h, w, rows, CAVITY_RADIUS * w, CAVITY_RADIUS * rowsPerWidth);
  const ao = new Float32Array(w * rows);
  const span = STITCH_FIELD_MAX_H - PB_FLOOR_H;
  for (let i = 0; i < w * rows; i++) {
    const hi = h[i]!;
    const local = Math.max(0, blur[i]! - hi) * CAVITY_GAIN;
    const depth = 1 - Math.min(1, Math.max(0, (hi - PB_FLOOR_H) / span));
    ao[i] = Math.min(1, Math.max(0, 1 - local - CAVITY_DEPTH_WEIGHT * depth));
  }
  return ao;
}

/**
 * Cavidad (0 a 1; 1 = sin oclusión) derivada del mismo campo: lo que queda más bajo que su entorno (promedio en un radio
 * de `CAVITY_RADIUS` anchos de punto) y lo que está cerca del fondo E0 recibe menos luz indirecta. Pura.
 */
export function stitchCavity(h: Float32Array, size: number): Float32Array {
  const n = Math.max(1, Math.floor(size));
  return cavityRect(h, n, n, n);
}

/**
 * Normales en espacio tangente (RGBA8; x a lo ancho, y hacia arriba) a partir de las alturas, con borde que se repite.
 * La pendiente es la real (profundidad H × d, con d = `PB_YARN_TO_STITCH_RATIO` anchos de punto, y v escalada por h/w)
 * por `slope` (por omisión `PB_NORMAL_SLOPE`). `rows` y `rowsPerWidth` sirven para un campo que no es cuadrado (el del
 * borde, R4); por omisión, el del punto (`size` filas, `size / (h/w)` filas por ancho). `frame` (R4) multiplica la
 * componente y y la z antes de normalizar: compensa el marco tangente de `three` con el atlas (`atlasNormalFrames`).
 */
export function normalsFromHeights(
  h: Float32Array,
  size: number,
  slope: number = PB_NORMAL_SLOPE,
  rows: number = size,
  rowsPerWidth: number = size / A,
  frame: { y: number; z: number } = { y: 1, z: 1 },
): Uint8Array {
  const n = Math.max(1, Math.floor(size));
  const r = Math.max(1, Math.floor(rows));
  const data = new Uint8Array(n * r * 4);
  const at = (x: number, y: number): number => h[((y + r) % r) * n + ((x + n) % n)]!;
  // dz/dx = ΔH × d / (2 / n) en anchos de punto; en y la distancia física es 2 / rowsPerWidth.
  const kx = (PB_YARN_TO_STITCH_RATIO * slope * n) / 2;
  const ky = (PB_YARN_TO_STITCH_RATIO * slope * rowsPerWidth) / 2;
  for (let y = 0; y < r; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * kx;
      const dy = (at(x, y + 1) - at(x, y - 1)) * ky * frame.y;
      const dz = frame.z;
      const len = Math.hypot(dx, dy, dz);
      const k = (y * n + x) * 4;
      data[k] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      data[k + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      data[k + 2] = Math.round(((dz / len) * 0.5 + 0.5) * 255);
      data[k + 3] = 255;
    }
  }
  return data;
}

const byte = (x: number): number => Math.round(Math.min(1, Math.max(0, x)) * 255);

/**
 * Textura del campo: R = cavidad (la lee `aoMap` de `three`, canal rojo), G = altura normalizada de fondo (0) a cresta
 * más alta (1), para el parallax. Sin `strands`, RG8 (`size × rows × 2`). Con `strands` (R4), RGBA8: B y A son la
 * dirección de la hebra en ángulo doble con su peso (`stitchStrandField`), llevada de [−1, 1] a [0, 255].
 */
export function fieldBytes(h: Float32Array, ao: Float32Array, size: number, strands?: Float32Array, rows: number = size): Uint8Array {
  const count = Math.max(1, Math.floor(size)) * Math.max(1, Math.floor(rows));
  const ch = strands ? 4 : 2;
  const out = new Uint8Array(count * ch);
  const span = STITCH_FIELD_MAX_H - PB_FLOOR_H;
  for (let i = 0; i < count; i++) {
    out[i * ch] = byte(ao[i]!);
    out[i * ch + 1] = byte((h[i]! - PB_FLOOR_H) / span);
    if (strands) {
      out[i * ch + 2] = byte(strands[i * 2]! * 0.5 + 0.5);
      out[i * ch + 3] = byte(strands[i * 2 + 1]! * 0.5 + 0.5);
    }
  }
  return out;
}

// ---------------------------------------------------------------- Atlas: punto, guardas y borde (R4)

/**
 * Disposición de las filas del atlas de una textura de `size` texeles de ancho (R4). La textura lleva el punto y el
 * borde en un solo mapa, para que el material base y el extendido la lean igual ("neutro = base" sin redefinir):
 *
 * - filas `[0, size)`: el punto (v de 0 a 1);
 * - `guard` filas: guarda de arriba, copia del punto de v = 0 en adelante (lo que lee el parallax cuando se pasa del
 *   tope del punto, como la repetición que daba `RepeatWrapping`);
 * - `rim` filas: el borde (s de 0 a 1 alrededor del tubo; la última fila repite la primera: s = 0 y s = 1 son el mismo
 *   lugar);
 * - `guard` filas: guarda de abajo, copia del punto que termina en v = 1 (lo que lee el parallax por debajo de v = 0 y lo
 *   que mezcla el filtro en la fila 0, como antes).
 *
 * La malla pone v del punto en [0, 1] y v del borde en `1 + RIM_UV_GUARD + RIM_UV_SPAN × (…)` (`rim.ts`), y la textura
 * se repite con `repeat.y = size / rows`: v de la malla × size = fila.
 */
export interface StitchAtlasLayout {
  size: number;
  guard: number;
  rim: number;
  rows: number;
}

export function stitchAtlasLayout(size: number = STITCH_NORMAL_MAP_SIZE): StitchAtlasLayout {
  const n = Math.max(1, Math.floor(size));
  const guard = Math.max(1, Math.round(n * RIM_UV_GUARD));
  const rim = Math.max(2, Math.round(n * RIM_UV_SPAN));
  return { size: n, guard, rim, rows: n + 2 * guard + rim };
}

export interface StitchAtlas {
  layout: StitchAtlasLayout;
  /** RGBA8 `size × rows`: normal en espacio tangente. */
  normals: Uint8Array;
  /** RGBA8 `size × rows`: cavidad, altura y dirección de la hebra (ángulo doble). */
  field: Uint8Array;
}

/**
 * Compensación del marco tangente (R4). `three` arma el marco con las derivadas de las uv (`getTangentFrame`): T ∝ ∇u y
 * B ∝ ∇t, divididos por el mayor de los dos. Con el atlas, t = v × k (k = `size / rows`), así que B cambia de largo
 * respecto de R3 y la pendiente vertical del relieve se achicaría (en el punto, a ≈ 0,7; en el borde, cuya v recorre todo
 * el perímetro en `RIM_UV_SPAN`, a ≈ 0,1: el tubo se veía liso). Se hornea la normal con su y dividida por la razón
 * |B| / |T| que va a aplicar `three` y su z por el cambio de escala del marco, para el punto nominal (h/w =
 * `PB_ASPECT_H_OVER_W`):
 *
 * - punto: el mismo sombreado que en R3 (|∇v| / |∇u| = w/h = r): y / k, z × max(1, r) / max(1, k r);
 * - borde: la pendiente física alrededor del tubo: |∇v| / |∇u| = (alto del tramo en v) / perímetro, así que y / (k ×
 *   esa razón) y z sin cambio (ahí T manda).
 *
 * Con la proporción real de la malla (la muestra) distinta de la nominal, el sombreado se corre un poco, como antes.
 */
export function atlasNormalFrames(L: StitchAtlasLayout): { stitch: { y: number; z: number }; rim: { y: number; z: number } } {
  const k = L.size / L.rows;
  const r = 1 / A;
  const rimRatio = (RIM_UV_SPAN * (1 - 2 * RIM_UV_EDGE)) / P;
  return { stitch: { y: 1 / k, z: Math.max(1, r) / Math.max(1, k * r) }, rim: { y: 1 / (k * rimRatio), z: 1 / Math.max(1, k * rimRatio) } };
}

/** Copia las filas `[from, from + count)` de `src` (de `ch` canales y `n` de ancho) a partir de la fila `to` de `dst`. */
function copyRows(dst: Uint8Array, src: Uint8Array, n: number, ch: number, from: number, count: number, to: number): void {
  dst.set(src.subarray(from * n * ch, (from + count) * n * ch), to * n * ch);
}

/** Atlas completo sin caché (las pruebas lo comparan con lo que guarda `stitchFieldData`). Puro. */
export function buildStitchAtlas(size: number = STITCH_NORMAL_MAP_SIZE, opts: StitchFieldOptions = {}): StitchAtlas {
  const L = stitchAtlasLayout(size);
  const { size: n, guard: g, rim, rows } = L;
  const frames = atlasNormalFrames(L);
  // Punto: alturas y dirección de la hebra en una sola pasada (lo mismo que `stitchHeightField` y `stitchStrandField`).
  const h = new Float32Array(n * n);
  const sd = new Float32Array(n * n * 2);
  for (let y = 0; y < n; y++) {
    const v = (y + 0.5) / n;
    for (let x = 0; x < n; x++) {
      const q = stitchSampleAt((x + 0.5) / n, v, opts);
      const i = y * n + x;
      h[i] = q.h;
      sd[i * 2] = (q.dx * q.dx - q.dy * q.dy) * q.w;
      sd[i * 2 + 1] = 2 * q.dx * q.dy * q.w;
    }
  }
  const sn = normalsFromHeights(h, n, PB_NORMAL_SLOPE, n, n / A, frames.stitch);
  const sf = fieldBytes(h, stitchCavity(h, n), n, sd);
  // Borde: `rim − 1` filas distintas (periódico en s) y la última repite la primera.
  const ru = rim - 1;
  const rh = new Float32Array(n * ru);
  const rd = new Float32Array(n * ru * 2);
  for (let y = 0; y < ru; y++) {
    const s = y / ru;
    for (let x = 0; x < n; x++) {
      const q = rimSampleAt((x + 0.5) / n, s, opts.plies === undefined ? {} : { plies: opts.plies });
      const i = y * n + x;
      rh[i] = q.h;
      rd[i * 2] = (q.dx * q.dx - q.dy * q.dy) * q.w;
      rd[i * 2 + 1] = 2 * q.dx * q.dy * q.w;
    }
  }
  const rowsPerWidth = ru / P;
  const rn = normalsFromHeights(rh, n, PB_NORMAL_SLOPE, ru, rowsPerWidth, frames.rim);
  const rf = fieldBytes(rh, cavityRect(rh, n, ru, rowsPerWidth), n, rd, ru);
  const normals = new Uint8Array(n * rows * 4);
  const field = new Uint8Array(n * rows * 4);
  for (const [dst, st, rm] of [
    [normals, sn, rn],
    [field, sf, rf],
  ] as const) {
    copyRows(dst, st, n, 4, 0, n, 0);
    copyRows(dst, st, n, 4, 0, g, n);
    copyRows(dst, rm, n, 4, 0, ru, n + g);
    copyRows(dst, rm, n, 4, 0, 1, n + g + ru);
    copyRows(dst, st, n, 4, n - g, g, n + g + rim);
  }
  return { layout: L, normals, field };
}
