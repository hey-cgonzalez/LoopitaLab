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
 * Altura H (0 a 1) del pb por el derecho en (u, v), en coordenadas del punto. Periódica en u y en v con `lean = 0`.
 * Pura: se prueba sin GPU.
 */
export function stitchHeightAt(u: number, v: number, opts: StitchFieldOptions = {}): number {
  const lean = Number.isFinite(opts.lean) ? (opts.lean as number) : 0;
  const plies = opts.plies === undefined ? PLY_COUNT : Math.max(0, Math.floor(opts.plies));
  let uu = u + lean * (v - 0.5);
  uu -= Math.floor(uu);
  const vv = v - Math.floor(v);
  const y = vv * A;
  let h = PB_FLOOR_H;
  for (const c of ELEMENTS) {
    // El elemento y sus copias en el punto de al lado y en la vuelta de arriba y de abajo.
    for (let k = -1; k <= 1; k++) {
      for (let m = -1; m <= 1; m++) {
        const e = capsuleHeight(c, uu + k, y + m * A, plies);
        if (e > h) h = e;
      }
    }
  }
  // E4: surco entre las dos hebras (un techo que baja la altura en u = 0,5, solo en su rango de v).
  const [g0, g1] = PB_GROOVE_V;
  const inV = smoothstep(g0 - 0.05, g0 + 0.05, vv) * (1 - smoothstep(g1 - 0.05, g1 + 0.05, vv));
  const ceiling = PB_GROOVE_H + (1 - PB_GROOVE_H) * smoothstep(0, PB_GROOVE_WIDTH / 2, Math.abs(uu - 0.5)) + (1 - inV);
  if (h > ceiling) h = Math.max(PB_FLOOR_H, ceiling);
  return h;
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

/** Promedio de caja separable con borde que se repite (radio en texeles). */
function boxBlur(src: Float32Array, n: number, radius: number): Float32Array {
  const r = Math.max(0, Math.floor(radius));
  if (r === 0) return src.slice();
  const tmp = new Float32Array(n * n);
  const out = new Float32Array(n * n);
  const k = 1 / (2 * r + 1);
  const wrap = (i: number) => ((i % n) + n) % n;
  for (let y = 0; y < n; y++) {
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += src[y * n + wrap(i)]!;
    for (let x = 0; x < n; x++) {
      tmp[y * n + x] = acc * k;
      acc += src[y * n + wrap(x + r + 1)]! - src[y * n + wrap(x - r)]!;
    }
  }
  for (let x = 0; x < n; x++) {
    let acc = 0;
    for (let i = -r; i <= r; i++) acc += tmp[wrap(i) * n + x]!;
    for (let y = 0; y < n; y++) {
      out[y * n + x] = acc * k;
      acc += tmp[wrap(y + r + 1) * n + x]! - tmp[wrap(y - r) * n + x]!;
    }
  }
  return out;
}

/**
 * Cavidad (0 a 1; 1 = sin oclusión) derivada del mismo campo: lo que queda más bajo que su entorno (promedio en un radio
 * de `CAVITY_RADIUS` anchos de punto) y lo que está cerca del fondo E0 recibe menos luz indirecta. Pura.
 */
export function stitchCavity(h: Float32Array, size: number): Float32Array {
  const n = Math.max(1, Math.floor(size));
  const blur = boxBlur(h, n, CAVITY_RADIUS * n);
  const ao = new Float32Array(n * n);
  const span = STITCH_FIELD_MAX_H - PB_FLOOR_H;
  for (let i = 0; i < n * n; i++) {
    const hi = h[i]!;
    const local = Math.max(0, blur[i]! - hi) * CAVITY_GAIN;
    const depth = 1 - Math.min(1, Math.max(0, (hi - PB_FLOOR_H) / span));
    ao[i] = Math.min(1, Math.max(0, 1 - local - CAVITY_DEPTH_WEIGHT * depth));
  }
  return ao;
}

/**
 * Normales en espacio tangente (RGBA8; x a lo ancho, y hacia arriba) a partir de las alturas, con borde que se repite.
 * La pendiente es la real (profundidad H × d, con d = `PB_YARN_TO_STITCH_RATIO` anchos de punto, y v escalada por h/w)
 * por `slope` (por omisión `PB_NORMAL_SLOPE`).
 */
export function normalsFromHeights(h: Float32Array, size: number, slope: number = PB_NORMAL_SLOPE): Uint8Array {
  const n = Math.max(1, Math.floor(size));
  const data = new Uint8Array(n * n * 4);
  const at = (x: number, y: number): number => h[((y + n) % n) * n + ((x + n) % n)]!;
  // dz/dx = ΔH × d / (2 / n) en anchos de punto; en y la distancia física es (2 / n) × h/w.
  const kx = (PB_YARN_TO_STITCH_RATIO * slope * n) / 2;
  const ky = kx / A;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * kx;
      const dy = (at(x, y + 1) - at(x, y - 1)) * ky;
      const len = Math.hypot(dx, dy, 1);
      const k = (y * n + x) * 4;
      data[k] = Math.round(((-dx / len) * 0.5 + 0.5) * 255);
      data[k + 1] = Math.round(((-dy / len) * 0.5 + 0.5) * 255);
      data[k + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      data[k + 3] = 255;
    }
  }
  return data;
}

/**
 * Textura del campo (RG8): R = cavidad (la lee `aoMap` de `three`, canal rojo), G = altura normalizada de fondo (0) a
 * cresta más alta (1), para el parallax.
 */
export function fieldBytes(h: Float32Array, ao: Float32Array, size: number): Uint8Array {
  const n = Math.max(1, Math.floor(size));
  const out = new Uint8Array(n * n * 2);
  const span = STITCH_FIELD_MAX_H - PB_FLOOR_H;
  for (let i = 0; i < n * n; i++) {
    out[i * 2] = Math.round(Math.min(1, Math.max(0, ao[i]!)) * 255);
    out[i * 2 + 1] = Math.round(Math.min(1, Math.max(0, (h[i]! - PB_FLOOR_H) / span)) * 255);
  }
  return out;
}
