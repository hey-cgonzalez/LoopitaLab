/**
 * Asimetría por aumentos de un lado (ADR 0015, sección 3, opción S-a, con la revisión de `experto-tejido` de R5).
 *
 * **Solo se aplica a una pieza inflada** (`shape.stuffing === "inflated"`): es el relleno el que empuja la tela hacia el
 * lado con más puntos. Sin relleno (y en la API pura por omisión) la forma es la de revolución de siempre, con los mismos
 * bits que antes de R5 para todo patrón.
 *
 * Regla (todo **supuesto, validar con fotos (referencia-pb-3d §5, pregunta 13)**):
 *
 * 1. Para cada vuelta concreta desde la V2, los **cambios** son los puntos con `produces − consumes ≠ 0` (aumentos y
 *    disminuciones; también `ch` y `sk` dentro de la vuelta). Su ángulo es el del centro del tope del punto tal como lo
 *    dibuja la malla (`ringTurn` con `ringPhase`).
 * 2. **Todos juntos al inicio**: si los `k` cambios son los `k` primeros puntos escritos de la vuelta y
 *    `k ≥ ASYM_GROUPED_START_FRACTION × N` (N = puntos escritos de la vuelta: "aum x6, 12 pb" son 18), la vuelta se
 *    trata como repartida: es la forma abreviada de escribir una vuelta pareja.
 * 3. **Concentrada**: los cambios caben en un arco de `ASYM_MAX_ARC_FRACTION` del perímetro o menos (medido por arco
 *    entre los centros de sus topes, no por cantidad de puntos).
 * 4. **Sostenida**: el corrimiento se acumula solo desde la vuelta `ASYM_MIN_STREAK` de una racha de vueltas
 *    concentradas seguidas; una vuelta sin cambios, repartida o "todos juntos al inicio" corta la racha.
 * 5. **Magnitud**: con `A = Σ (produces − consumes) · e^{iθ}` de la vuelta y el umbral suave
 *    `A' = A × max(0, |A| − ASYM_MIN_EXCESS) / |A|`, el centro del anillo de arriba se corre
 *    `ASYM_GAIN × w × A' / 2π`, con un tope de `ASYM_MAX_STEP_RATIO` altos de vuelta por vuelta.
 *
 * Causal: el centro del anillo `j` depende solo de las vueltas anteriores a `j`. Desde la primera vuelta con desajuste de
 * consumo el centro se congela (no vuelve al eje); en la práctica una pieza con desajuste no es elegible y no se infla.
 * Lee los puntos de `STITCHES` (la tabla del motor): no cuenta nada propio.
 */
import { STITCHES, type ExpandedStitch } from "@loopitalab/pattern-core";
import { TWO_PI, ringTurn } from "./geometry.ts";

/**
 * Ganancia del corrimiento: con 1 (el valor geométrico) todo el crecimiento de radio de la vuelta quedaría del lado de
 * los cambios; 0,5 deja la mitad. 0 apaga la asimetría. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 13).
 */
export const ASYM_GAIN = 0.5;
/**
 * Umbral suave, en puntos de exceso neto: `|A|` cuenta **aumentos y disminuciones** (cada punto suma su
 * `produces − consumes`: un `aum` +1, un `inc3` +2, una `dism` −1, en su ángulo). Quita el ruido de redondeo (con los
 * cambios repartidos `|A|` queda en 0,09 o menos) y un cambio suelto (`|A| = 1`) sin saltos al cruzarlo. Supuesto,
 * validar con fotos (referencia-pb-3d §5, pregunta 13).
 */
export const ASYM_MIN_EXCESS = 1;
/** Tope del corrimiento por vuelta, en altos de la vuelta. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 13). */
export const ASYM_MAX_STEP_RATIO = 0.2;
/** Una vuelta es concentrada si sus cambios caben en esta fracción del perímetro (por arco). Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 13). */
export const ASYM_MAX_ARC_FRACTION = 0.5;
/** Vueltas concentradas seguidas para empezar a correr el centro (se corre desde esta). Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 13). */
export const ASYM_MIN_STREAK = 3;
/** "Todos juntos al inicio" con al menos esta fracción de los puntos escritos de la vuelta cuenta como repartido. Supuesto, validar con fotos (referencia-pb-3d §5, pregunta 13). */
export const ASYM_GROUPED_START_FRACTION = 1 / 3;

export interface AsymmetryRound {
  stitches: readonly ExpandedStitch[];
  consumed: number;
  produced: number;
}

export interface RingCenters {
  /** Centro de cada anillo (largo = vueltas + 1), en cm. El anillo 0 y el de la V1 quedan en el eje. */
  cx: Float64Array;
  cy: Float64Array;
  /** `A'_c` de cada vuelta que corrió el centro, en puntos (0 en las demás). Para pruebas y diagnóstico. */
  ax: Float64Array;
  ay: Float64Array;
}

const hasStitch = (code: string): boolean => Object.hasOwn(STITCHES, code);

/** Arco mínimo (fracción del perímetro, 0 a 1) que contiene todos los giros dados (en vueltas, 0 a 1). Los ordena. */
function arcFraction(turns: number[]): number {
  if (turns.length < 2) return 0;
  turns.sort((a, b) => a - b);
  let gap = 1 - turns[turns.length - 1]! + turns[0]!;
  for (let i = 1; i < turns.length; i++) gap = Math.max(gap, turns[i]! - turns[i - 1]!);
  return 1 - gap;
}

/**
 * Centros de los anillos de una pieza que se infla. `phase` es `PartMesh.ringPhase` (largo = vueltas + 1), `heights` el
 * alto de cada anillo del perfil (`rings[j].heightCm`) y `stitchWidthCm` el ancho del punto de la muestra. Devuelve
 * `null` si ningún anillo se corre. Nunca lanza.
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
  let streak = 0;
  const turns: number[] = [];
  for (let c = 0; c < R; c++) {
    const { stitches, consumed, produced: N } = rounds[c]!;
    cx[c + 1] = cx[c]!;
    cy[c + 1] = cy[c]!;
    if (c === 0) continue; // la V1 sobre el anillo mágico o la cadeneta admite cualquier distribución
    if (frozen || consumed !== rounds[c - 1]!.produced) {
      frozen = true;
      continue;
    }
    if (!(N > 0)) {
      streak = 0;
      continue;
    }
    let sx = 0;
    let sy = 0;
    let T = 0;
    let units = 0;
    let k = 0;
    let leading = 0;
    let inLead = true;
    turns.length = 0;
    for (const s of stitches) {
      if (!hasStitch(s.stitch)) continue;
      const { consumes: a, produces: b } = STITCHES[s.stitch];
      units++;
      const ex = b - a;
      if (ex !== 0) {
        k++;
        if (inLead) leading++;
        const turn = ringTurn(g, phase, c + 1, (T + b / 2) / N);
        const theta = TWO_PI * turn;
        sx += ex * Math.cos(theta);
        sy += ex * Math.sin(theta);
        turns.push(turn - Math.floor(turn));
      } else inLead = false;
      T += b;
    }
    // Sin cambios, "todos juntos al inicio" (abreviatura de una vuelta pareja) o repartidos: la racha se corta.
    if (k === 0 || (leading === k && k >= ASYM_GROUPED_START_FRACTION * units) || arcFraction(turns) > ASYM_MAX_ARC_FRACTION) {
      streak = 0;
      continue;
    }
    streak++;
    if (streak < ASYM_MIN_STREAK) continue;
    const m = Math.sqrt(sx * sx + sy * sy);
    if (!(m > ASYM_MIN_EXCESS) || !Number.isFinite(m)) continue;
    const q = (m - ASYM_MIN_EXCESS) / m;
    ax[c] = sx * q;
    ay[c] = sy * q;
    let dx = (gain * w * ax[c]!) / TWO_PI;
    let dy = (gain * w * ay[c]!) / TWO_PI;
    const h = heights[c + 1];
    const cap = ASYM_MAX_STEP_RATIO * (typeof h === "number" && h > 0 && h < Infinity ? h : 0);
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > cap) {
      const f = len > 0 ? cap / len : 0;
      dx *= f;
      dy *= f;
    }
    if (dx === 0 && dy === 0) continue;
    cx[c + 1] = cx[c]! + dx;
    cy[c + 1] = cy[c]! + dy;
    any = true;
  }
  return any ? { cx, cy, ax, ay } : null;
}
