/**
 * Asimetría por aumentos de un lado (ADR 0015, sección 3, opción S-a). Es parte de la **forma base**, no del relleno:
 * un hocico abierto con los aumentos de un lado también se tuerce, y "ver sin relleno" no la quita.
 *
 * Para cada vuelta concreta `c` desde la V2, el primer armónico del exceso de puntos,
 * `A_c = Σ (produces − consumes) · e^{iθ}`, con θ el ángulo del centro del tope del punto **tal como lo dibuja la
 * malla** (`ringTurn` con `ringPhase`), corre el centro del anillo de arriba hacia el lado con más puntos. Causal: el
 * centro del anillo `j` depende solo de las vueltas anteriores a `j` (como `ringPhase`), así que G7 (`limit`) y G12
 * (`reuse`) se conservan sin redefinirlos. Lee los puntos de `STITCHES` (la tabla del motor): no cuenta nada propio.
 *
 * Todas las cifras son **supuestos** (referencia-pb-3d §5, pregunta 13).
 */
import { STITCHES, type ExpandedStitch } from "@loopitalab/pattern-core";
import { TWO_PI, ringTurn } from "./geometry.ts";

/**
 * Ganancia del corrimiento. Con 1 (el valor geométrico) todo el crecimiento de radio de la vuelta queda del lado de los
 * aumentos y el lado opuesto no crece. 0 apaga la asimetría (interruptor de compilación si las fotos la desmienten).
 * Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 13).
 */
export const ASYM_GAIN = 1;
/**
 * Umbral suave, en puntos: `A' = A × max(0, |A| − ASYM_MIN_EXCESS) / |A|`. Quita el ruido de redondeo y los aumentos
 * sueltos sin saltos al cruzarlo. **1 y no el 2 del ADR** (medido en R5): con aumentos repartidos de forma pareja el
 * exceso queda en 0,09 puntos o menos (fixture A, escenario de referencia: la hélice tuerce un poco los ángulos), un
 * aumento suelto da 1, y un hocico con 3 aumentos en media vuelta da de 1,0 a 1,7: con 2 no se torcía nunca. Supuesto,
 * validar con fotos (referencia-pb-3d §5, pregunta 13).
 */
export const ASYM_MIN_EXCESS = 1;
/** Tope del corrimiento por vuelta, en altos de la vuelta. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 13). */
export const ASYM_MAX_STEP_RATIO = 0.5;

export interface AsymmetryRound {
  stitches: readonly ExpandedStitch[];
  consumed: number;
  produced: number;
}

export interface RingCenters {
  /** Centro de cada anillo (largo = vueltas + 1), en cm. El anillo 0 y el de la V1 quedan en el eje. */
  cx: Float64Array;
  cy: Float64Array;
  /** `A'_c` de cada vuelta, en puntos (después del umbral; 0 en la V1 y desde un desajuste). Para pruebas y diagnóstico. */
  ax: Float64Array;
  ay: Float64Array;
}

const hasStitch = (code: string): boolean => Object.hasOwn(STITCHES, code);

/**
 * Centros de los anillos. `phase` es `PartMesh.ringPhase` (largo = vueltas + 1), `heights` el alto de cada anillo del
 * perfil (`rings[j].heightCm`) y `stitchWidthCm` el ancho del punto de la muestra. Devuelve `null` si ningún anillo se
 * corre (el caso de los aumentos repartidos de forma pareja): así la geometría queda exactamente la de revolución.
 *
 * Se apaga desde la primera vuelta con desajuste de consumo (la posición de los aumentos no es fiable): el centro se
 * congela, no vuelve al eje. Nunca lanza.
 */
export function ringCenters(rounds: readonly AsymmetryRound[], phase: ArrayLike<number>, spiral: boolean, heights: ArrayLike<number>, stitchWidthCm: number, gain = ASYM_GAIN): RingCenters | null {
  const R = rounds.length;
  const cx = new Float64Array(R + 1);
  const cy = new Float64Array(R + 1);
  const ax = new Float64Array(R);
  const ay = new Float64Array(R);
  const w = stitchWidthCm;
  if (!(gain !== 0) || !(w > 0) || !(w < Infinity)) return null;
  const g = { spiral };
  let any = false;
  let frozen = false;
  for (let c = 0; c < R; c++) {
    const { stitches, consumed, produced: N } = rounds[c]!;
    cx[c + 1] = cx[c]!;
    cy[c + 1] = cy[c]!;
    if (c === 0) continue; // la V1 sobre el anillo mágico o la cadeneta admite cualquier distribución
    if (frozen || consumed !== rounds[c - 1]!.produced) {
      frozen = true;
      continue;
    }
    if (!(N > 0)) continue;
    let sx = 0;
    let sy = 0;
    let T = 0;
    for (const s of stitches) {
      if (!hasStitch(s.stitch)) continue;
      const { consumes: a, produces: b } = STITCHES[s.stitch];
      const ex = b - a;
      if (ex !== 0) {
        const f = (T + b / 2) / N;
        const theta = TWO_PI * ringTurn(g, phase, c + 1, f);
        sx += ex * Math.cos(theta);
        sy += ex * Math.sin(theta);
      }
      T += b;
    }
    const m = Math.sqrt(sx * sx + sy * sy);
    if (!(m > ASYM_MIN_EXCESS) || !Number.isFinite(m)) continue;
    const k = (m - ASYM_MIN_EXCESS) / m;
    ax[c] = sx * k;
    ay[c] = sy * k;
    let dx = (gain * w * ax[c]!) / TWO_PI;
    let dy = (gain * w * ay[c]!) / TWO_PI;
    const h = heights[c + 1];
    const cap = ASYM_MAX_STEP_RATIO * (typeof h === "number" && h > 0 && h < Infinity ? h : 0);
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > cap) {
      const q = len > 0 ? cap / len : 0;
      dx *= q;
      dy *= q;
    }
    if (dx === 0 && dy === 0) continue;
    cx[c + 1] = cx[c]! + dx;
    cy[c + 1] = cy[c]! + dy;
    any = true;
  }
  return any ? { cx, cy, ax, ay } : null;
}
