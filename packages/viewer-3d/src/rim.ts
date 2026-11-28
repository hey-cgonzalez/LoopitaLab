/**
 * Borde con volumen de la vuelta abierta (R2; `docs/referencia-pb-3d.md` §4). Es la fila de
 * "V acostadas" del borde: un tubo de sección elíptica, alto ≈ d y grosor radial ≈ 2d (las dos
 * hebras de cada punto, una detrás de la otra), con una pinza en cada límite de punto. Todas las
 * cifras son **supuestos, validar con fotos** (§5, preguntas 4 y 5).
 *
 * El tubo sigue el borde de arriba de los puntos **tal como quedó en la malla** (lee los dos
 * vértices de tope de cada punto de los búferes ya llenos o copiados): así sigue la hélice, el
 * remate invisible y las hileras sin repetir la geometría. Cada punto tiene sus propios vértices
 * del tubo (color nítido por punto), con `faceStitch`, `yarn` y `loop` de su punto.
 *
 * Funciones puras sobre arreglos reservados por `buildPartMesh`; no cuentan puntos (regla de oro 2).
 */

/** d / ancho del punto (supuesto, validar con fotos; `referencia-pb-3d.md` §4 da 0,3 a 0,5). */
export const RIM_YARN_TO_STITCH_RATIO = 0.35;
/** Alto del borde, en diámetros de hebra (supuesto: ≈ d). */
export const RIM_HEIGHT_YARNS = 1;
/** Grosor radial del borde, en diámetros de hebra (supuesto: ≈ 2d, hebra delantera y trasera). */
export const RIM_DEPTH_YARNS = 2;
/** Profundidad de la pinza en cada límite de punto, en diámetros de hebra (supuesto: ≈ 0,2 d). */
export const RIM_PINCH_YARNS = 0.2;
/** Lados de la sección del tubo. */
export const RIM_SECTION_SEGMENTS = 6;
/** Secciones por punto a lo largo del tubo (extremos con pinza y centro sin pinza). */
export const RIM_SAMPLES_PER_STITCH = 3;
/**
 * Apotema mínima del anillo del borde (r × cos(π / n)), en semigrosores del tubo: por debajo, la cara de
 * adentro del tubo se daría vuelta y no se dibuja borde (anillos de 3 o 4 puntos, cierres casi en punta).
 */
export const RIM_MIN_APOTHEM_RATIO = 1.5;
/**
 * Cuerda mínima de cada punto del anillo, en semigrosores del tubo: por debajo (vueltas muy fruncidas de un
 * borrador, `strain` cerca de 3 o más en punto bajo) el tubo es más ancho que el punto y no se dibuja borde.
 */
export const RIM_MIN_CHORD_RATIO = 1;
/** Trozo mínimo de un punto (fracción de su ancho) que lleva borde; uno más chico no se dibuja. */
export const RIM_MIN_PIECE_SPAN = 0.05;

const SEG = RIM_SECTION_SEGMENTS;
const S = RIM_SAMPLES_PER_STITCH;
const RING = SEG + 1;
/** Coseno y seno de los ángulos de la sección (desde abajo, −π/2, en pasos de 2π / SEG), calculados una vez. */
const COS = new Float64Array(RING);
const SIN = new Float64Array(RING);
for (let k = 0; k < RING; k++) {
  const th = -Math.PI / 2 + (2 * Math.PI * k) / SEG;
  COS[k] = Math.cos(th);
  SIN[k] = Math.sin(th);
}

/** Vértices e índices del tubo de un punto y de una tapa. */
export const RIM_PIECE_VERTICES = S * RING;
export const RIM_PIECE_INDICES = (S - 1) * SEG * 6;
export const RIM_CAP_VERTICES = SEG + 1;
export const RIM_CAP_INDICES = SEG * 3;

/** Trozo del borde sobre el tope del punto `stitch` (global), de `u0` a `u1` (0 a 1 dentro del punto). */
export interface RimPiece {
  stitch: number;
  /** Primer vértice del punto en la malla y vértices de su base (el tope son `base + bp` y `base + bp + 1`). */
  base: number;
  bp: number;
  u0: number;
  u1: number;
}

/**
 * Tramo continuo del borde, en el sentido en que se tejió. `closed`: el final se toca con el inicio (sin
 * tapas). `up`: sentido fijo de "arriba" (hileras: +z, porque las filas impares se tejen hacia −x); sin él,
 * el meridiano es `normal × tangente`, como en `surfaceFrame` (`tangent × meridian = normal`).
 */
export interface RimPath {
  pieces: RimPiece[];
  closed: boolean;
  up?: [number, number, number];
}

export function rimSize(paths: readonly RimPath[]): { vertices: number; indices: number } {
  let vertices = 0;
  let indices = 0;
  for (const p of paths) {
    if (p.pieces.length === 0) continue;
    vertices += p.pieces.length * RIM_PIECE_VERTICES;
    indices += p.pieces.length * RIM_PIECE_INDICES;
    if (!p.closed) {
      vertices += 2 * RIM_CAP_VERTICES;
      indices += 2 * RIM_CAP_INDICES;
    }
  }
  return { vertices, indices };
}

export interface RimBuffers {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  yarn: Uint8Array;
  loop: Uint8Array;
  /** Semilla por vértice (R3): el borde lleva la de su punto. */
  seed: Uint8Array;
  indices: Uint32Array;
  faceStitch: Uint32Array;
}

/** Medidas del borde: `d` (diámetro de la hebra), `w` (ancho del punto) y `h` (alto de la vuelta), en cm. */
export interface RimMetrics {
  d: number;
  w: number;
  h: number;
}

type V3 = [number, number, number];

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function unit(a: V3, fallback: V3): V3 {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > 1e-12 ? [a[0] / l, a[1] / l, a[2] / l] : fallback;
}

/** Marco de una sección: centro, tangente (sentido del tramo), normal hacia afuera y "arriba" (hacia la vuelta siguiente). */
interface Section {
  c: V3;
  t: V3;
  n: V3;
  m: V3;
  /** Fracción del punto (para la pinza y la uv). */
  u: number;
  /** Inglete en un límite entre dos puntos: la sección se estira `k` veces más a lo largo de la dirección del quiebre `b`. */
  b?: V3;
  k?: number;
}


/** Datos de un punto leídos de los búferes. */
interface PieceGeom {
  p0: V3;
  p1: V3;
  n0: V3;
  n1: V3;
  t: V3;
}

function readPiece(b: RimBuffers, piece: RimPiece): PieceGeom {
  const at = (arr: Float32Array, v: number): V3 => [arr[v * 3]!, arr[v * 3 + 1]!, arr[v * 3 + 2]!];
  const t0 = piece.base + piece.bp;
  const t1 = t0 + 1;
  const p0 = at(b.positions, t0);
  const p1 = at(b.positions, t1);
  const n0 = at(b.normals, t0);
  const n1 = at(b.normals, t1);
  const nAvg = unit(lerp(n0, n1, 0.5), [0, 0, 1]);
  // Sin largo (no debería pasar: `buildPartMesh` no arma borde sobre anillos de menos de 3 puntos), una tangente estable.
  const t = unit(sub(p1, p0), unit(cross(nAvg, [0, 0, 1]), [1, 0, 0]));
  return { p0, p1, n0, n1, t };
}

/**
 * Marco ortonormal con la normal `n` (aprox.) y la tangente `t`: m = n × t (el meridiano, hacia la vuelta
 * siguiente), o −m si hay un "arriba" fijo y m lo contradice. Sin "arriba" fijo no se elige el signo por
 * la forma del punto: con un perfil que sube y baja de radio sin altura, ese signo cambiaría a mitad de punto.
 */
function frame(c: V3, t: V3, nApprox: V3, up: V3 | undefined, u: number): Section {
  let n = sub(nApprox, scale(t, dot(nApprox, t)));
  n = unit(n, unit(cross(t, [0, 0, 1]), [0, -1, 0]));
  let m = cross(n, t);
  if (up && dot(m, up) < 0) m = [-m[0], -m[1], -m[2]];
  return { c, t, n, m, u };
}

const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];

/**
 * Escribe el borde de los tramos `paths` desde el vértice `v` y el índice `ix`. Devuelve los
 * nuevos `{ v, ix }`, que coinciden con `rimSize`. Los vértices de tope de cada trozo ya tienen que
 * estar en los búferes (llenos o copiados de `reuse`).
 */
export function writeRim(b: RimBuffers, start: { v: number; ix: number }, paths: readonly RimPath[], metrics: RimMetrics): { v: number; ix: number } {
  let v = start.v;
  let ix = start.ix;
  const { d } = metrics;
  const w = metrics.w > 0 ? metrics.w : d;
  const h = metrics.h > 0 ? metrics.h : w;
  const an = (RIM_DEPTH_YARNS * d) / 2;
  const am = (RIM_HEIGHT_YARNS * d) / 2;
  const pinch = RIM_PINCH_YARNS * d;

  /** Semiejes en la fracción `u` del punto (pinza en los límites de punto). */
  const axes = (u: number): [number, number] => {
    const p = pinch * (1 - Math.sin(Math.PI * Math.min(1, Math.max(0, u))));
    return [Math.max(an - p, an * 0.25), Math.max(am - p, am * 0.25)];
  };

  const P = b.positions;
  const Nm = b.normals;
  const UV = b.uvs;
  /** Semilla del punto cuyo tubo se escribe (R3): la del vértice de tope del punto. */
  let sd = 0;
  const putVertex = (px: number, py: number, pz: number, nx: number, ny: number, nz: number, uu: number, vv: number, y: number, lp: number): number => {
    const k3 = v * 3;
    P[k3] = px;
    P[k3 + 1] = py;
    P[k3 + 2] = pz;
    Nm[k3] = nx;
    Nm[k3 + 1] = ny;
    Nm[k3 + 2] = nz;
    UV[v * 2] = uu;
    UV[v * 2 + 1] = vv;
    b.yarn[v] = y;
    b.loop[v] = lp;
    b.seed[v] = sd;
    return v++;
  };
  const tri = (a: number, c: number, e: number, stitch: number) => {
    b.indices[ix] = a;
    b.indices[ix + 1] = c;
    b.indices[ix + 2] = e;
    b.faceStitch[ix / 3] = stitch;
    ix += 3;
  };

  // Largo de arco acumulado y coeficientes de la normal de la sección para los últimos semiejes (casi todas las
  // secciones repiten u = 0, ½ o 1). Como n y m son ortonormales, la normal (cos/a · n + sin/c · m) normalizada es
  // α · n + β · m, con α y β que dependen solo de los semiejes.
  const arcs = new Float64Array(RING);
  const alpha = new Float64Array(RING);
  const beta = new Float64Array(RING);
  let arcA = NaN;
  let arcC = NaN;
  const arcsFor = (a: number, c: number): Float64Array => {
    if (a === arcA && c === arcC) return arcs;
    let arc = 0;
    let px = 0;
    let pz = 0;
    for (let k = 0; k < RING; k++) {
      const x = a * COS[k]!;
      const z = c * SIN[k]!;
      if (k > 0) arc += Math.hypot(x - px, z - pz);
      px = x;
      pz = z;
      arcs[k] = arc;
      const nx = COS[k]! / a;
      const nz = SIN[k]! / c;
      const l = Math.sqrt(nx * nx + nz * nz);
      alpha[k] = l > 1e-12 ? nx / l : 1;
      beta[k] = l > 1e-12 ? nz / l : 0;
    }
    arcA = a;
    arcC = c;
    return arcs;
  };

  /** Escribe el punto (x, z) de la sección `s` (con el inglete si lo hay) en `tmp`. */
  const tmp = new Float64Array(3);
  const place = (s: Section, x: number, z: number): void => {
    let ox = s.n[0] * x + s.m[0] * z;
    let oy = s.n[1] * x + s.m[1] * z;
    let oz = s.n[2] * x + s.m[2] * z;
    if (s.b && s.k) {
      const e = (ox * s.b[0] + oy * s.b[1] + oz * s.b[2]) * s.k;
      ox = ox + s.b[0] * e;
      oy = oy + s.b[1] * e;
      oz = oz + s.b[2] * e;
    }
    tmp[0] = s.c[0] + ox;
    tmp[1] = s.c[1] + oy;
    tmp[2] = s.c[2] + oz;
  };

  /** Sección: SEG + 1 vértices (el último repite el primero, con otra v, por la costura de la uv). */
  const putSection = (s: Section, u: number, y: number, lp: number): number => {
    const first = v;
    const [a, c] = axes(u);
    // v crece con el largo de arco desde abajo (donde el tubo entra en la tela), por afuera y hacia arriba,
    // en la misma escala que el punto (1 = alto de la vuelta): el relieve no se estira sobre el tubo.
    const arc = arcsFor(a, c);
    for (let k = 0; k < RING; k++) {
      place(s, a * COS[k]!, c * SIN[k]!);
      const al = alpha[k]!;
      const be = beta[k]!;
      putVertex(tmp[0]!, tmp[1]!, tmp[2]!, s.n[0] * al + s.m[0] * be, s.n[1] * al + s.m[1] * be, s.n[2] * al + s.m[2] * be, u, 1 - c / h + arc[k]! / h, y, lp);
    }
    return first;
  };

  /** Tapa plana en un extremo abierto; `outward` = +1 en el final del tramo, −1 en el inicio. */
  const putCap = (s: Section, outward: 1 | -1, y: number, lp: number, stitch: number) => {
    const [a, c] = axes(s.u);
    const nx = s.t[0] * outward;
    const ny = s.t[1] * outward;
    const nz = s.t[2] * outward;
    const center = putVertex(s.c[0], s.c[1], s.c[2], nx, ny, nz, s.u, 1, y, lp);
    for (let k = 0; k < SEG; k++) {
      const x = a * COS[k]!;
      const z = c * SIN[k]!;
      place(s, x, z);
      putVertex(tmp[0]!, tmp[1]!, tmp[2]!, nx, ny, nz, s.u + x / w, 1 + z / h, y, lp);
    }
    // (C, Rk, Rk+1) mira hacia −t con este marco (n × m = −t): sirve para el inicio; el final va al revés.
    for (let k = 0; k < SEG; k++) {
      const r0 = center + 1 + k;
      const r1 = center + 1 + ((k + 1) % SEG);
      if (outward < 0) tri(center, r0, r1, stitch);
      else tri(center, r1, r0, stitch);
    }
  };

  const rows = new Int32Array(S);
  for (const path of paths) {
    const pieces = path.pieces;
    const n = pieces.length;
    if (n === 0) continue;
    const geo = pieces.map((p) => readPiece(b, p));
    // Marcos de los límites entre trozos, calculados una vez: los dos trozos vecinos comparten la sección (sin grietas).
    const joint = (i: number): Section => {
      // Límite entre el trozo i − 1 y el i (en un tramo cerrado, i = 0 es el límite entre el último y el primero).
      const a = geo[(i - 1 + n) % n]!;
      const c = geo[i % n]!;
      const piece = pieces[i % n]!;
      const center = lerp(c.p0, c.p1, piece.u0);
      const t = unit([a.t[0] + c.t[0], a.t[1] + c.t[1], a.t[2] + c.t[2]], c.t);
      const f = frame(center, t, c.n0, path.up, piece.u0);
      // Inglete: en el plano bisector, la sección de un tubo recto mide 1 / cos(α/2) a lo largo del quiebre. Sin
      // eso, en anillos de pocos puntos (α grande) la cara de adentro se inclina hacia atrás y se da vuelta.
      const cosHalf = Math.min(1, Math.hypot(a.t[0] + c.t[0], a.t[1] + c.t[1], a.t[2] + c.t[2]) / 2);
      const bend = sub(c.t, a.t);
      const bb = sub(bend, scale(t, dot(bend, t)));
      const bl = Math.hypot(bb[0], bb[1], bb[2]);
      if (bl > 1e-9 && cosHalf < 1 - 1e-9) {
        f.b = [bb[0] / bl, bb[1] / bl, bb[2] / bl];
        f.k = 1 / Math.max(0.5, cosHalf) - 1;
      }
      return f;
    };
    const bounds: Section[] = [];
    for (let i = 0; i <= n; i++) {
      if (i === 0 || i === n) {
        if (path.closed) bounds.push(joint(0));
        else {
          const g = geo[i === 0 ? 0 : n - 1]!;
          const piece = pieces[i === 0 ? 0 : n - 1]!;
          const u = i === 0 ? piece.u0 : piece.u1;
          bounds.push(frame(lerp(g.p0, g.p1, u), g.t, unit(lerp(g.n0, g.n1, u), g.n0), path.up, u));
        }
      } else bounds.push(joint(i));
    }

    for (let i = 0; i < n; i++) {
      const piece = pieces[i]!;
      const g = geo[i]!;
      const y = b.yarn[piece.base + piece.bp]!;
      const lp = b.loop[piece.base + piece.bp]!;
      sd = b.seed[piece.base + piece.bp]!;
      for (let k = 0; k < S; k++) {
        // Los extremos usan el marco compartido del límite (con la u de este punto); los del medio, uno propio.
        if (k === 0) rows[k] = putSection(bounds[i]!, piece.u0, y, lp);
        else if (k === S - 1) rows[k] = putSection(bounds[i + 1]!, piece.u1, y, lp);
        else {
          const u = piece.u0 + ((piece.u1 - piece.u0) * k) / (S - 1);
          rows[k] = putSection(frame(lerp(g.p0, g.p1, u), g.t, unit(lerp(g.n0, g.n1, u), g.n0), path.up, u), u, y, lp);
        }
      }
      // Con m = ±(n × t): m × n = ±t. Con +, (A, B, A+1) mira hacia afuera.
      const out = dot(cross(bounds[i]!.m, bounds[i]!.n), g.t) >= 0;
      for (let k = 0; k + 1 < S; k++) {
        const A = rows[k]!;
        const B = rows[k + 1]!;
        for (let q = 0; q < SEG; q++) {
          if (out) {
            tri(A + q, B + q, A + q + 1, piece.stitch);
            tri(A + q + 1, B + q, B + q + 1, piece.stitch);
          } else {
            tri(A + q, A + q + 1, B + q, piece.stitch);
            tri(A + q + 1, B + q + 1, B + q, piece.stitch);
          }
        }
      }
    }

    if (!path.closed) {
      const firstPiece = pieces[0]!;
      const lastPiece = pieces[n - 1]!;
      const flip = (s: Section): Section => (dot(cross(s.m, s.n), s.t) >= 0 ? s : { ...s, m: scale(s.m, -1) });
      // Las tapas usan el mismo marco que la sección del extremo; si el marco quedó con m = −(n × t), se invierte
      // el sentido para que la tapa mire hacia afuera (el orden de los triángulos supone m × n = t).
      const startS = flip(bounds[0]!);
      const endS = flip(bounds[n]!);
      sd = b.seed[firstPiece.base + firstPiece.bp]!;
      putCap(startS, -1, b.yarn[firstPiece.base + firstPiece.bp]!, b.loop[firstPiece.base + firstPiece.bp]!, firstPiece.stitch);
      sd = b.seed[lastPiece.base + lastPiece.bp]!;
      putCap(endS, 1, b.yarn[lastPiece.base + lastPiece.bp]!, b.loop[lastPiece.base + lastPiece.bp]!, lastPiece.stitch);
    }
  }
  return { v, ix };
}
