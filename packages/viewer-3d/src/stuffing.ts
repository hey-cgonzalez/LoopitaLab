/**
 * Elegibilidad del relleno estimado (ADR 0015, sección 1). Regla estructural y conservadora: solo lee los conteos del
 * motor (`concreteRounds`, `count.produced` y `count.consumed`) y no cuenta nada (regla de oro 2). **No mira** `finish`,
 * `note`, el nombre de la parte, `assembly` ni `layout`: son texto libre (experto-tejido lo prohíbe).
 */
import { concreteRounds, exceedsExpansionLimits, type Part, type PartProfile } from "@loopitalab/pattern-core";
import type { PartMeshOptions } from "./types.ts";

/**
 * Estado del relleno de una parte:
 * - `inflated`: se infló;
 * - `off`: sería elegible, pero la preferencia de vista está en "apagado" (global o de la parte, en la sesión). Así la
 *   interfaz sabe a qué piezas ofrecerles "Ver con relleno" de vuelta;
 * - `panel`: hileras, nunca;
 * - `chain-start`: inicio en cadeneta (aro), no se puede leer como cerrada;
 * - `open-start`: anillo mágico con la V1 de más de `STUFFING_CLOSED_MAX_STITCHES` (o sin vueltas);
 * - `open-end`: la última vuelta no disminuye o deja más de `STUFFING_CLOSED_MAX_STITCHES`;
 * - `incomplete`: `limit` antes del último punto (modo tejiendo);
 * - `mismatch`: alguna vuelta no consume lo que dejó la anterior (borrador);
 * - `unstable`: la relajación no pasó sus comprobaciones y se dibuja la forma de revolución (ADR 0015, sección 2).
 */
export type StuffingState = "inflated" | "off" | "panel" | "chain-start" | "open-start" | "open-end" | "incomplete" | "mismatch" | "unstable";

/** Lo que devuelve la regla: un motivo para no inflar, o `"eligible"`. */
export type StuffingEligibility = Exclude<StuffingState, "off" | "inflated" | "unstable"> | "eligible";

/**
 * Puntos máximos de la V1 y de la última vuelta para leer la pieza como cerrada: 6, según experto-tejido.
 * Supuesto, validar con fotos (referencia-pb-3d §5, preguntas 14 y 15).
 */
export const STUFFING_CLOSED_MAX_STITCHES = 6;

const clampInt = (x: unknown, lo: number, hi: number): number => {
  const n = typeof x === "number" && Number.isFinite(x) ? Math.floor(x) : lo;
  return n < lo ? lo : n > hi ? hi : n;
};

/**
 * `"eligible"` si y solo si se cumplen todas: perfil de revolución; inicio en anillo mágico con la V1 de 6 puntos o
 * menos; la última vuelta disminuye (`produced < consumed`) y deja 6 o menos; ninguna vuelta con desajuste de consumo; y
 * la malla incluye todos los puntos (sin `limit`, o con uno que llega al último, con el mismo corte que `buildPartMesh`).
 * Si no, el primer motivo en este orden: `panel`, `chain-start`, `open-start`, `mismatch`, `open-end`, `incomplete`.
 * Nunca lanza.
 */
export function stuffingEligibility(part: Part, profile: PartProfile, opts: { limit?: PartMeshOptions["limit"] } = {}): StuffingEligibility {
  if (profile?.kind !== "revolution" || part?.construction === "flat") return "panel";
  if (part?.start?.type !== "magic_ring") return "chain-start";
  // Una parte que pasa los topes de expansión se arma vacía (T20-A1): no hay nada que inflar.
  return eligibilityOfRounds(exceedsExpansionLimits(part) ? [] : concreteRounds(part), opts?.limit);
}

/**
 * La misma regla para quien ya tiene las vueltas concretas (`buildPartMesh`), sin volver a pedirlas al motor. Supone
 * perfil de revolución e inicio en anillo mágico (lo comprueba quien llama). Uso interno.
 */
export function stuffingEligibilityOf(part: Part, profile: PartProfile, concrete: readonly { count: { consumed: number; produced: number } }[], limit?: PartMeshOptions["limit"]): StuffingEligibility {
  if (profile?.kind !== "revolution" || part?.construction === "flat") return "panel";
  if (part?.start?.type !== "magic_ring") return "chain-start";
  return eligibilityOfRounds(concrete, limit);
}

function eligibilityOfRounds(concrete: readonly { count: { consumed: number; produced: number } }[], limit: PartMeshOptions["limit"] | undefined): StuffingEligibility {
  const R = concrete.length;
  if (R === 0 || !(concrete[0]!.count.produced <= STUFFING_CLOSED_MAX_STITCHES)) return "open-start";
  for (let c = 1; c < R; c++) if (concrete[c]!.count.consumed !== concrete[c - 1]!.count.produced) return "mismatch";
  const last = concrete[R - 1]!.count;
  if (R < 2 || !(last.produced < last.consumed) || !(last.produced <= STUFFING_CLOSED_MAX_STITCHES)) return "open-end";
  if (limit) {
    // El mismo corte que `buildPartMesh` (`roundStart[roundsDone] + stitchesDone`): completa si llega al último punto.
    const roundsDone = clampInt(limit.roundsDone, 0, R);
    const stitchesDone = roundsDone < R ? clampInt(limit.stitchesDone, 0, concrete[roundsDone]!.count.produced) : 0;
    let cut = stitchesDone;
    let total = 0;
    for (let c = 0; c < R; c++) {
      const n = concrete[c]!.count.produced;
      total += n;
      if (c < roundsDone) cut += n;
    }
    if (cut < total) return "incomplete";
  }
  return "eligible";
}
