/**
 * Comprobaciones del borde con volumen (R2-2, deuda R2-D1 y R2-D2) compartidas por las pruebas y por el
 * barrido de semillas de QA. Leen los búferes de `PartMesh` con la estructura de `meshLayoutOf`.
 */
import { RIM_CAP_VERTICES, RIM_PIECE_VERTICES, RIM_SAMPLES_PER_STITCH, RIM_SECTION_SEGMENTS } from "../../src/rim.ts";
import { meshLayoutOf } from "../../src/mesh.ts";
import type { PartMesh } from "../../src/index.ts";

type V3 = [number, number, number];
const RING = RIM_SECTION_SEGMENTS + 1;

const at = (m: PartMesh, v: number): V3 => [m.positions[v * 3]!, m.positions[v * 3 + 1]!, m.positions[v * 3 + 2]!];

/**
 * El peor coseno medio entre la normal de cada triángulo del borde y las normales de sus tres vértices (≤ 0: el
 * triángulo mira hacia adentro), y cuántos triángulos quedan así. `Infinity` si no hay borde.
 */
export function rimWorstCos(m: PartMesh): { worst: number; bad: number } {
  const L = meshLayoutOf(m);
  let worst = Infinity;
  let bad = 0;
  for (let t = L.stitchIndexCount / 3; t < m.indexCount / 3; t++) {
    const ids = [0, 1, 2].map((k) => m.indices[t * 3 + k]!);
    const [A, B, C] = ids.map((v) => at(m, v)) as [V3, V3, V3];
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
    const l = Math.hypot(n[0]!, n[1]!, n[2]!);
    let d = 0;
    for (const v of ids) d += (n[0]! * m.normals[v * 3]! + n[1]! * m.normals[v * 3 + 1]! + n[2]! * m.normals[v * 3 + 2]!) / l / 3;
    if (!(d > 0)) bad++;
    worst = Math.min(worst, d);
  }
  return { worst, bad };
}

/**
 * "Ninguna sección cruza a la siguiente" (R2-D2): en cada trozo del borde, las secciones quedan ordenadas a lo largo
 * del trozo. El eje del trozo va del centro de su primera sección al de la última (el centro es el promedio de los
 * lados: la sección es simétrica respecto de él, también con el inglete); todo vértice de la sección k + 1 queda más
 * adelante que todo vértice de la sección k. Devuelve los trozos que no cumplen, con cuánto se pasan (cm).
 */
export function rimSectionCrossings(m: PartMesh): { piece: number; stitch: number; overlap: number }[] {
  const L = meshLayoutOf(m);
  const out: { piece: number; stitch: number; overlap: number }[] = [];
  let v = L.stitchVertexCount;
  let ix = L.stitchIndexCount;
  let piece = 0;
  const S = RIM_SAMPLES_PER_STITCH;
  const SEG = RIM_SECTION_SEGMENTS;
  for (const path of L.rimPaths) {
    for (let i = 0; i < path.pieces; i++, piece++) {
      const centers: V3[] = [];
      for (let k = 0; k < S; k++) {
        const c: V3 = [0, 0, 0];
        for (let q = 0; q < SEG; q++) {
          const p = at(m, v + k * RING + q);
          c[0] += p[0] / SEG;
          c[1] += p[1] / SEG;
          c[2] += p[2] / SEG;
        }
        centers.push(c);
      }
      const a = centers[0]!;
      const e = centers[S - 1]!;
      const len = Math.hypot(e[0] - a[0], e[1] - a[1], e[2] - a[2]);
      if (len > 1e-9) {
        const t: V3 = [(e[0] - a[0]) / len, (e[1] - a[1]) / len, (e[2] - a[2]) / len];
        const proj = (p: V3) => (p[0] - a[0]) * t[0] + (p[1] - a[1]) * t[1] + (p[2] - a[2]) * t[2];
        for (let k = 0; k + 1 < S; k++) {
          let hi = -Infinity;
          let lo = Infinity;
          for (let q = 0; q < SEG; q++) {
            hi = Math.max(hi, proj(at(m, v + k * RING + q)));
            lo = Math.min(lo, proj(at(m, v + (k + 1) * RING + q)));
          }
          if (hi > lo + 1e-7 * Math.max(1, len)) out.push({ piece, stitch: m.faceStitch[ix / 3]!, overlap: hi - lo });
        }
      }
      v += RIM_PIECE_VERTICES;
      ix += (S - 1) * SEG * 6;
    }
    if (!path.closed) {
      v += 2 * RIM_CAP_VERTICES;
      ix += 2 * SEG * 3;
    }
  }
  return out;
}

/**
 * Empalme de los tramos cerrados (QA de R2-12): el marco continuo no acumula media vuelta a lo largo de un anillo, así
 * que la primera sección del primer trozo y la última del último tienen los mismos vértices en el mismo orden (misma
 * posición y misma v de la uv: sin costura en el relieve). Devuelve el mayor desvío por tramo cerrado que no empalma.
 */
export function rimClosedSeamGaps(m: PartMesh, tol = 1e-5): { path: number; gap: number; uvGap: number }[] {
  const L = meshLayoutOf(m);
  const out: { path: number; gap: number; uvGap: number }[] = [];
  let v = L.stitchVertexCount;
  L.rimPaths.forEach((path, p) => {
    if (path.closed && path.pieces > 0) {
      const first = v;
      const last = v + path.pieces * RIM_PIECE_VERTICES - RING;
      let gap = 0;
      let uvGap = 0;
      for (let q = 0; q < RING; q++) {
        for (let k = 0; k < 3; k++) gap = Math.max(gap, Math.abs(m.positions[(first + q) * 3 + k]! - m.positions[(last + q) * 3 + k]!));
        uvGap = Math.max(uvGap, Math.abs(m.uvs[(first + q) * 2 + 1]! - m.uvs[(last + q) * 2 + 1]!));
      }
      if (gap > tol || uvGap > tol) out.push({ path: p, gap, uvGap });
    }
    v += path.pieces * RIM_PIECE_VERTICES + (path.closed ? 0 : 2 * RIM_CAP_VERTICES);
  });
  return out;
}
