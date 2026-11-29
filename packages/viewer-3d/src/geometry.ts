/**
 * Geometría compartida por la malla (`mesh.ts`) y el marco de superficie (`frame.ts`), para
 * que un ancla caiga exactamente sobre la malla del anfitrión. Todo sale del perfil de
 * `pattern-core` (`partProfile`): aquí no se cuenta nada (regla de oro 2).
 */
import type { PanelProfile, PartProfile, RevolutionProfile } from "@loopitalab/pattern-core";

export const TWO_PI = Math.PI * 2;

/** Anillos de una superficie de revolución con la normal del meridiano ya calculada. */
export interface RingGeometry {
  count: number;
  r: Float64Array;
  z: Float64Array;
  /** Subida de cada anillo respecto del anterior (0 en el anillo 0). En espiral, la hélice. */
  dz: Float64Array;
  /** Normal del meridiano: componente radial y vertical (unitaria). */
  nr: Float64Array;
  nz: Float64Array;
  spiral: boolean;
  /**
   * Centro de cada anillo (R5, asimetría por aumentos de un lado; ADR 0015, sección 3), o `null` si todos están en el
   * eje: entonces la malla usa exactamente el camino de revolución de antes (R5-S2, los mismos bits).
   */
  cx: Float64Array | null;
  cy: Float64Array | null;
  /**
   * Inclinación de la normal por el corrimiento del centro: `Δcx / L` y `Δcy / L`, con `L` el largo de la diferencia
   * del meridiano que da `nr` y `nz`. La normal en el ángulo θ es `(nr cos θ, nr sen θ, nz − kx cos θ − ky sen θ)`,
   * normalizada (ver `ringNormal`). `null` junto con `cx`.
   */
  kx: Float64Array | null;
  ky: Float64Array | null;
}

const finite = (x: number): number => (Number.isFinite(x) ? x : 0);

/**
 * Normal analítica por anillo: perpendicular a la tangente del meridiano (diferencia central
 * entre los anillos vecinos; en los extremos, hacia un lado). Con `tangent × meridian` hacia
 * afuera: un cilindro mira en sentido radial, el disco del inicio hacia −z y el cierre hacia +z.
 */
export function revolutionGeometry(profile: RevolutionProfile): RingGeometry {
  const rings = Array.isArray(profile.rings) ? profile.rings : [];
  const n = rings.length;
  const r = new Float64Array(n);
  const z = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    const ring = rings[j];
    r[j] = Math.max(0, finite(ring?.radiusCm ?? 0));
    z[j] = finite(ring?.zCm ?? 0);
  }
  return ringsGeometry(r, z, profile.spiral === true, null, null);
}

/**
 * Geometría de anillos con radios, alturas y (opcional) centros dados: la subida, la normal del meridiano y, con
 * centros, su inclinación, con la regla de `revolutionGeometry` (la usan también el relleno y la asimetría de R5, así la
 * malla, el remate y las anclas leen la misma superficie). Con `cx` y `cy` en `null`, o todos en cero, sin centros.
 */
export function ringsGeometry(r: Float64Array, z: Float64Array, spiral: boolean, cx: Float64Array | null, cy: Float64Array | null): RingGeometry {
  const n = Math.min(r.length, z.length);
  const dz = new Float64Array(n);
  const nr = new Float64Array(n);
  const nz = new Float64Array(n);
  let shifted = false;
  if (cx && cy && cx.length >= n && cy.length >= n) for (let j = 0; j < n && !shifted; j++) shifted = cx[j] !== 0 || cy[j] !== 0;
  const kx = shifted ? new Float64Array(n) : null;
  const ky = shifted ? new Float64Array(n) : null;
  for (let j = 0; j < n; j++) dz[j] = j === 0 ? 0 : z[j]! - z[j - 1]!;
  for (let j = 0; j < n; j++) {
    let a = Math.max(0, j - 1);
    let b = Math.min(n - 1, j + 1);
    let [tr, tz, len] = tangentBetween(r, z, a, b);
    if (len === 0) [tr, tz, len] = tangentBetween(r, z, (a = j), (b = Math.min(n - 1, j + 1)));
    if (len === 0) [tr, tz, len] = tangentBetween(r, z, (a = Math.max(0, j - 1)), (b = j));
    if (len === 0) {
      // Anillos coincidentes (vueltas vacías): normal radial, sin NaN.
      nr[j] = 1;
      nz[j] = 0;
    } else {
      nr[j] = tz;
      nz[j] = -tr;
      if (kx && ky) {
        kx[j] = (cx![b]! - cx![a]!) / len;
        ky[j] = (cy![b]! - cy![a]!) / len;
      }
    }
  }
  return { count: n, r, z, dz, nr, nz, spiral, cx: shifted ? cx!.subarray(0, n) : null, cy: shifted ? cy!.subarray(0, n) : null, kx, ky };
}

/** Tangente unitaria del meridiano entre los anillos `a` y `b`, con su largo (0 si coinciden). */
function tangentBetween(r: Float64Array, z: Float64Array, a: number, b: number): [number, number, number] {
  const tr = r[b]! - r[a]!;
  const tz = z[b]! - z[a]!;
  const len = Math.hypot(tr, tz);
  return len > 1e-12 ? [tr / len, tz / len, len] : [0, 0, 0];
}

/**
 * Altura de un punto del anillo `j` en la fracción `f` (0 a 1) de la vuelta. En espiral el
 * anillo es una hélice que sube desde el anillo anterior (`f = 0`) hasta el suyo (`f = 1`):
 * el punto `k` sube `Δz × k / n` (sección 3) y la hélice es continua de una vuelta a la
 * siguiente (con el radio y el giro de `ringPoint`); el único escalón es el final de la última
 * vuelta, que queda abierta. En vueltas unidas, plano.
 */
export function ringZ(g: RingGeometry, j: number, f: number): number {
  return g.spiral ? g.z[j]! - g.dz[j]! * (1 - f) : g.z[j]!;
}

/** Punto del anillo `j` en la fracción `f`: radio, ángulo (rad), altura y normal del meridiano (unitaria). */
export interface RingPoint {
  r: number;
  angle: number;
  z: number;
  nr: number;
  nz: number;
  /** Centro del anillo en ese punto (0 sin asimetría) e inclinación de la normal (ver `RingGeometry.kx`). */
  cx: number;
  cy: number;
  kx: number;
  ky: number;
}

/** Un `RingPoint` vacío (para reutilizar). */
export const ringPointScratch = (): RingPoint => ({ r: 0, angle: 0, z: 0, nr: 0, nz: 0, cx: 0, cy: 0, kx: 0, ky: 0 });

/**
 * Normal unitaria del punto `p` en su ángulo, con la inclinación por el corrimiento del centro: el producto de la
 * tangente de la vuelta `(−sen θ, cos θ, 0)` por la dirección del meridiano `(Δr cos θ + Δcx, Δr sen θ + Δcy, Δz)`.
 * Sin corrimiento es `(nr cos θ, nr sen θ, nz)`. Escribe en `out[o..o+2]`.
 */
export function ringNormal(p: RingPoint, cs: number, sn: number, out: { [i: number]: number }, o: number): void {
  const nz = p.nz - cs * p.kx - sn * p.ky;
  const len = Math.sqrt(p.nr * p.nr + nz * nz);
  const inv = len > 1e-12 ? 1 / len : 0;
  if (inv === 0) {
    out[o] = cs;
    out[o + 1] = sn;
    out[o + 2] = 0;
    return;
  }
  out[o] = p.nr * cs * inv;
  out[o + 1] = p.nr * sn * inv;
  out[o + 2] = nz * inv;
}

/** Diferencia de giro entre dos anillos, en vueltas, llevada a [−0,5; 0,5) (el giro se guarda módulo 1). */
const phaseStep = (a: number, b: number): number => {
  const d = b - a;
  return d - Math.round(d);
};

/**
 * Punto del anillo `j` en la fracción `f` (0 a 1) de la vuelta, con el giro por anillo `phase`
 * (`ringPhase` de la malla; sin él, 0). Lo usan la malla y el marco de las anclas, así un ancla
 * cae sobre la malla.
 *
 * En espiral el anillo es una **hélice continua** (corrección T21, la "lengüeta" de la esfera):
 * desde el anillo 2, el radio, la altura, el giro y la normal van del anillo anterior (`f = 0`)
 * al suyo (`f = 1`), así que el final de cada vuelta coincide con el inicio de la siguiente. Antes
 * solo subía la altura y el radio quedaba fijo: en la línea de inicio de vuelta quedaba una
 * ranura de ancho |Δr| por vuelta, que en los cierres (Δr cercano al alto de la vuelta) se veía
 * como una tira plana. El anillo 1 (la V1, sobre el anillo mágico o la cadeneta) no interpola el
 * radio: sus puntos están todos en el inicio. En vueltas unidas, anillos planos. `out` se
 * reutiliza si se pasa (la malla no crea un objeto por vértice).
 */
export function ringPoint(g: RingGeometry, phase: ArrayLike<number> | undefined, j: number, f: number, out?: RingPoint): RingPoint {
  const p = out ?? ringPointScratch();
  p.angle = TWO_PI * ringTurn(g, phase, j, f);
  p.z = ringZ(g, j, f);
  const cx = g.cx;
  if (!g.spiral || j < 2) {
    p.r = g.r[j]!;
    p.nr = g.nr[j]!;
    p.nz = g.nz[j]!;
    if (cx) {
      p.cx = cx[j]!;
      p.cy = g.cy![j]!;
      p.kx = g.kx![j]!;
      p.ky = g.ky![j]!;
    } else p.cx = p.cy = p.kx = p.ky = 0;
    return p;
  }
  const t = 1 - f;
  if (cx) {
    const cy = g.cy!;
    const kx = g.kx!;
    const ky = g.ky!;
    p.cx = cx[j]! - (cx[j]! - cx[j - 1]!) * t;
    p.cy = cy[j]! - (cy[j]! - cy[j - 1]!) * t;
    p.kx = kx[j]! - (kx[j]! - kx[j - 1]!) * t;
    p.ky = ky[j]! - (ky[j]! - ky[j - 1]!) * t;
  } else p.cx = p.cy = p.kx = p.ky = 0;
  p.r = g.r[j]! - (g.r[j]! - g.r[j - 1]!) * t;
  const nr = g.nr[j]! - (g.nr[j]! - g.nr[j - 1]!) * t;
  const nz = g.nz[j]! - (g.nz[j]! - g.nz[j - 1]!) * t;
  const len = Math.sqrt(nr * nr + nz * nz);
  if (len > 1e-12) {
    p.nr = nr / len;
    p.nz = nz / len;
  } else {
    p.nr = g.nr[j]!;
    p.nz = g.nz[j]!;
  }
  return p;
}

/** Ángulo del punto del anillo `j` en la fracción `f`, en vueltas (sin reducir módulo 1). Ver `ringPoint`. */
export function ringTurn(g: Pick<RingGeometry, "spiral">, phase: ArrayLike<number> | undefined, j: number, f: number): number {
  const pj = finite(phase?.[j] ?? 0);
  if (!g.spiral || j < 2) return f + pj;
  return f + pj - phaseStep(finite(phase?.[j - 1] ?? 0), pj) * (1 - f);
}

// ------------------------------------------------------------------ remate (R2, referencia-pb-3d §3)

/**
 * Puntos del final de la última vuelta que bajan en el remate invisible (supuesto, validar con
 * fotos: `referencia-pb-3d.md` §3 da "2 a 3", la técnica de alturas decrecientes "2 a 4"). Se
 * acota a un tercio de la vuelta, para que en un cierre de 6 puntos no baje media vuelta.
 */
export const INVISIBLE_FINISH_STITCHES = 3;

/**
 * Parte del alto de la vuelta que queda en la costura después del remate invisible (supuesto).
 * No es 0 para que el último punto no se vuelva un triángulo degenerado; el borde con volumen
 * (alto ≈ d) lo tapa, así que no se ve como escalón.
 */
export const INVISIBLE_FINISH_SEAM_RATIO = 0.1;

/**
 * Pendiente máxima del remate: el tramo que baja (arco de los últimos puntos) tiene que medir por lo menos
 * esto por lo que baja. Con 0,25, a lo más unos 76°: alcanza para puntos altos (un pa baja ≈ 3 anchos de punto
 * en 1 a 3 puntos). En una vuelta muy fruncida (cientos de puntos en un anillo chico, un borrador) los últimos
 * puntos son tan angostos que el borde bajaría casi en vertical y el tubo del borde se doblaría: ahí no hay
 * remate (el escalón de una vuelta así ya es mínimo frente a la pieza).
 */
export const INVISIBLE_FINISH_MIN_RUN = 0.25;

/** Remate invisible de la última vuelta en espiral: anillo de arriba y fracción de la vuelta desde la que baja. */
export interface FinishSpec {
  /** Anillo de arriba de la última vuelta (`count − 1`). */
  ring: number;
  /** Fracción de la vuelta (0 a 1) desde la que los topes bajan. */
  from: number;
  /** Parte del alto de la vuelta que queda en la costura (f = 1). */
  residual: number;
  /**
   * Si el giro también baja hacia el anillo de abajo. Solo cuando el giro entre anillos es chico frente al tramo
   * que baja: con un giro grande (borradores muy sesgados) el borde retrocedería; entonces bajan solo el radio,
   * la altura y la normal.
   */
  angle: boolean;
}

/**
 * Remate invisible de una pieza en espiral **completa** cuya última vuelta produce `n` puntos, o
 * `null` si no aplica (vueltas unidas, sin una vuelta anterior real, menos de 3 puntos, o una vuelta tan
 * fruncida que el remate bajaría con más pendiente que `INVISIBLE_FINISH_MIN_RUN`). Los
 * últimos `min(INVISIBLE_FINISH_STITCHES, ⌊n/3⌋)` puntos bajan de forma continua hasta dejar el
 * borde casi a la altura del inicio de la vuelta: sin escalón. No cambia conteos ni el perfil.
 */
export function invisibleFinish(g: RingGeometry, phase: ArrayLike<number> | undefined, n: number): FinishSpec | null {
  const j = g.count - 1;
  if (!g.spiral || j < 2 || !(n >= 3)) return null;
  const k = Math.min(INVISIBLE_FINISH_STITCHES, Math.floor(n / 3));
  if (k < 1) return null;
  const run = ((TWO_PI * k) / n) * Math.min(g.r[j]!, g.r[j - 1]!);
  const drop = Math.hypot(g.r[j]! - g.r[j - 1]!, g.z[j]! - g.z[j - 1]!);
  if (run < INVISIBLE_FINISH_MIN_RUN * drop) return null;
  const at = (i: number) => finite(phase?.[i] ?? 0);
  const skew = Math.max(Math.abs(phaseStep(at(j - 1), at(j))), Math.abs(phaseStep(at(j - 2), at(j - 1))));
  return { ring: j, from: (n - k) / n, residual: INVISIBLE_FINISH_SEAM_RATIO, angle: skew <= (0.5 * k) / n };
}

const finishScratch: RingPoint = ringPointScratch();

/**
 * `ringPoint` con el remate invisible: en el anillo `finish.ring`, desde `finish.from`, el punto
 * baja hacia el anillo de abajo en la misma fracción (radio, altura, giro y normal), dejando la
 * parte `k` del alto del punto, con `k` de 1 (en `from`) a `residual` (en f = 1). En f = 1 el
 * anillo de abajo es justo el inicio del borde de la última vuelta, así que el borde se cierra
 * sin escalón. Lo usan la malla y `surfaceFrame`, así un ancla cae sobre la malla rematada.
 */
export function finishedRingPoint(g: RingGeometry, phase: ArrayLike<number> | undefined, finish: FinishSpec | null, j: number, f: number, out?: RingPoint): RingPoint {
  const p = ringPoint(g, phase, j, f, out);
  if (!finish || j !== finish.ring || !(f > finish.from)) return p;
  // Suave en los dos extremos (smoothstep): el quiebre del borde se reparte entre los puntos que bajan.
  const x = Math.min(1, (f - finish.from) / (1 - finish.from));
  const lambda = x * x * (3 - 2 * x);
  const k = 1 - lambda * (1 - finish.residual);
  const q = ringPoint(g, phase, j - 1, f, finishScratch);
  if (finish.angle) {
    const ta = ringTurn(g, phase, j, f);
    const tb = ringTurn(g, phase, j - 1, f);
    p.angle = TWO_PI * (tb + phaseStep(tb, ta) * k);
  }
  p.r = q.r + (p.r - q.r) * k;
  p.z = q.z + (p.z - q.z) * k;
  if (g.cx) {
    // El centro (y la inclinación de la normal) también baja hacia el anillo de abajo, como el radio (R5).
    p.cx = q.cx + (p.cx - q.cx) * k;
    p.cy = q.cy + (p.cy - q.cy) * k;
    p.kx = q.kx + (p.kx - q.kx) * k;
    p.ky = q.ky + (p.ky - q.ky) * k;
  }
  const nr = q.nr + (p.nr - q.nr) * k;
  const nz = q.nz + (p.nz - q.nz) * k;
  const len = Math.sqrt(nr * nr + nz * nz);
  if (len > 1e-12) {
    p.nr = nr / len;
    p.nz = nz / len;
  }
  return p;
}

/**
 * Ancho del punto de la muestra, en cm, deducido del perfil (el perfil no lo guarda): en
 * revolución, `strain × 2π × radio / puntos` de cualquier anillo con radio (es `stitchWidthCm`,
 * por cómo `partProfile` calcula `strain`); en hileras, `ancho / puntos`. 0 si no se puede.
 */
export function stitchWidthOf(profile: PartProfile): number {
  if (profile?.kind === "panel") {
    for (const row of Array.isArray(profile.rows) ? profile.rows : []) {
      const w = row?.stitches > 0 ? row.widthCm / row.stitches : 0;
      if (Number.isFinite(w) && w > 0) return w;
    }
    return 0;
  }
  for (const ring of Array.isArray(profile?.rings) ? profile.rings : []) {
    if (!(ring?.radiusCm > 0) || !(ring.stitches > 0)) continue;
    const w = (ring.strain * TWO_PI * ring.radiusCm) / ring.stitches;
    if (Number.isFinite(w) && w > 0) return w;
  }
  return 0;
}

/** Filas de un panel (`construction: "flat"`). */
export interface PanelGeometry {
  count: number;
  /** Ancho de cada fila y del borde inferior de la fila 0 (la base es la propia fila 0). */
  width: Float64Array;
  top: Float64Array;
  bottom: Float64Array;
}

export function panelGeometry(profile: PanelProfile): PanelGeometry {
  const rows = Array.isArray(profile.rows) ? profile.rows : [];
  const n = rows.length;
  const width = new Float64Array(n);
  const top = new Float64Array(n);
  const bottom = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const row = rows[i];
    width[i] = Math.max(0, finite(row?.widthCm ?? 0));
    top[i] = finite(row?.yCm ?? 0);
    bottom[i] = top[i]! - Math.max(0, finite(row?.heightCm ?? 0));
  }
  return { count: n, width, top, bottom };
}

/**
 * x de la fracción `f` de un borde de ancho `w`, centrado. Las filas impares (índice 0-based)
 * se tejen de derecha a izquierda (sección 2, hileras): así el color queda donde se tejió.
 */
export function panelX(w: number, f: number, reversed: boolean): number {
  return reversed ? w / 2 - f * w : -w / 2 + f * w;
}
