/**
 * Decisiones puras del backend `three` (sin GPU ni `three`): nivel de detalle y modo según los puntos de la
 * escena (ADR 0010, secciones 6 y 6c), capacidad reservada de los atributos (sección 5) y búsquedas sobre la
 * malla para la selección y el resaltado. Se prueban con `node:test` sin WebGL.
 */
import type { Lod, PartMesh } from "../types.ts";
import {
  CONTACT_SHADOW_FLOOR_OFFSET,
  CONTACT_SHADOW_REACH,
  CONTACT_SHADOW_SPREAD,
  DEGRADED_PIXEL_RATIO,
  FUR_MIN_HALO,
  FUR_SHELLS_MAX,
  FUR_SHELLS_MIN,
  LOD_STITCH_BUDGET,
  RECOMMENDED_SCENE_STITCHES,
  RESERVE_GROWTH,
  SCENE_HARD_STITCH_CAP,
} from "./constants.ts";

/**
 * - `full`: dentro del límite recomendado; meta completa (p95 < 100 ms).
 * - `degraded`: sobre el límite recomendado: `"smooth"` forzado, razón de píxeles 1, "Actualizando 3D…".
 * - `silhouettes`: sobre `SCENE_HARD_STITCH_CAP`: no se arma la malla.
 */
export type ViewerMode = "full" | "degraded" | "silhouettes";

export interface ViewerPolicy {
  mode: ViewerMode;
  /** Nivel de detalle que se dibuja. */
  lod: Lod;
  /** true si el nivel de detalle no es el pedido (por puntos, por el modo o por un contexto limitado). */
  lodForced: boolean;
  /** Razón de píxeles máxima (`null` = la del dispositivo, como pida el lienzo). */
  maxPixelRatio: number | null;
}

/** Modo del visor para una escena de `stitches` puntos (sección 6c). Valores no finitos cuentan como 0. */
export function viewerMode(stitches: number): ViewerMode {
  const n = Number.isFinite(stitches) ? stitches : 0;
  if (n > SCENE_HARD_STITCH_CAP) return "silhouettes";
  if (n > RECOMMENDED_SCENE_STITCHES) return "degraded";
  return "full";
}

/**
 * Política completa: `"relief"` solo si la usuaria lo pide, la escena tiene a lo más `LOD_STITCH_BUDGET`
 * puntos visibles, está dentro del límite recomendado y el contexto no es limitado.
 */
export function viewerPolicy(stitches: number, requested: Lod, opts: { limitedContext?: boolean } = {}): ViewerPolicy {
  const mode = viewerMode(stitches);
  const n = Number.isFinite(stitches) ? stitches : 0;
  const mustSmooth = mode !== "full" || n > LOD_STITCH_BUDGET || opts.limitedContext === true;
  const lod: Lod = requested === "relief" && !mustSmooth ? "relief" : "smooth";
  return { mode, lod, lodForced: lod !== requested, maxPixelRatio: mode === "full" ? null : DEGRADED_PIXEL_RATIO };
}

/** Capacidad para `needed` elementos: la actual si alcanza; si no, `needed × RESERVE_GROWTH` (redondeado hacia arriba). */
export function grownCapacity(current: number, needed: number): number {
  if (needed <= current) return current;
  return Math.max(1, Math.ceil(needed * RESERVE_GROWTH));
}

/** Puntos de una malla (`roundStart.at(-1)`). */
export const meshStitches = (mesh: PartMesh): number => mesh.roundStart[mesh.roundStart.length - 1] ?? 0;

/** Vuelta concreta (0-based) y punto dentro de ella de un punto global de la malla; `null` fuera de rango. */
export function stitchLocation(mesh: PartMesh, stitch: number): { roundIndex: number; stitchInRound: number } | null {
  const rs = mesh.roundStart;
  const total = meshStitches(mesh);
  if (!Number.isInteger(stitch) || stitch < 0 || stitch >= total || rs.length < 2) return null;
  let lo = 0;
  let hi = rs.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (rs[mid]! <= stitch) lo = mid;
    else hi = mid - 1;
  }
  return { roundIndex: lo, stitchInRound: stitch - rs[lo]! };
}

/**
 * Rango de vértices `[from, to)` de los puntos `[stitchFrom, stitchTo)` de la malla (para el resaltado por
 * `gl_VertexID`). Como cada punto tiene vértices propios y la malla los emite en orden, los vértices de esos
 * puntos son contiguos; el borde con volumen (R2) de la última vuelta va justo después, así que se suma. Si
 * hay vértices de esos puntos que no son contiguos con el primer tramo (el borde de la vuelta anterior que
 * sigue abierto en una malla con `limit`, que va al final), quedan fuera: el rango nunca toca puntos de otras
 * vueltas. Vacío (`from === to`) si no hay triángulos.
 */
export function vertexRangeOfStitches(mesh: PartMesh, stitchFrom: number, stitchTo: number): { from: number; to: number } {
  const tris = Math.floor(mesh.indexCount / 3);
  // Tramos [a, b) de vértices de los triángulos de esos puntos, en el orden de la malla (los de un punto son contiguos).
  const spans: number[] = [];
  for (let t = 0; t < tris; t++) {
    const s = mesh.faceStitch[t]!;
    if (s < stitchFrom || s >= stitchTo) continue;
    let a = Infinity;
    let b = -Infinity;
    for (let k = 0; k < 3; k++) {
      const v = mesh.indices[t * 3 + k]!;
      if (v < a) a = v;
      if (v + 1 > b) b = v + 1;
    }
    const n = spans.length;
    if (n > 0 && a <= spans[n - 1]! && b >= spans[n - 2]!) {
      spans[n - 2] = Math.min(spans[n - 2]!, a);
      spans[n - 1] = Math.max(spans[n - 1]!, b);
    } else spans.push(a, b);
  }
  if (spans.length === 0) return { from: 0, to: 0 };
  // Unir los tramos que se tocan o se cruzan, partiendo del primero (el de vértices más bajos).
  const order: Array<[number, number]> = [];
  for (let i = 0; i < spans.length; i += 2) order.push([spans[i]!, spans[i + 1]!]);
  order.sort((x, y) => x[0] - y[0]);
  let [from, to] = order[0]!;
  for (let i = 1; i < order.length; i++) {
    const [a, b] = order[i]!;
    if (a > to) break;
    if (b > to) to = b;
  }
  return { from, to };
}

/**
 * Dónde va la sombra de contacto (R1) para una caja de la escena en coordenadas del mundo (+y arriba): un plano
 * cuadrado y horizontal, centrado bajo la huella de la pieza, un poco por debajo de su punto más bajo. `size` es el
 * lado del plano (y del encuadre ortográfico de la cámara que mira hacia arriba); `reach`, hasta qué altura sobre el
 * plano la pieza oscurece. `null` si la caja está vacía, no es finita o no tiene tamaño.
 */
export interface ContactShadowLayout {
  center: [number, number, number];
  size: number;
  reach: number;
}

export function contactShadowLayout(min: readonly number[], max: readonly number[]): ContactShadowLayout | null {
  const v = [...min.slice(0, 3), ...max.slice(0, 3)];
  if (v.length !== 6 || !v.every(Number.isFinite)) return null;
  const [x0, y0, z0, x1, y1, z1] = v as [number, number, number, number, number, number];
  if (x1 < x0 || y1 < y0 || z1 < z0) return null;
  const radius = 0.5 * Math.hypot(x1 - x0, y1 - y0, z1 - z0);
  if (!(radius > 0)) return null;
  // Cuadrado: los texeles quedan iguales en x y z. Nunca menor que el radio de la escena (una pieza alta y angosta deja lugar al desenfoque).
  const footprint = Math.max(x1 - x0, z1 - z0, radius);
  return {
    center: [(x0 + x1) / 2, y0 - CONTACT_SHADOW_FLOOR_OFFSET * radius, (z0 + z1) / 2],
    size: footprint * CONTACT_SHADOW_SPREAD,
    reach: CONTACT_SHADOW_REACH * radius,
  };
}

/** Calidad de render (R4): `"high"` agrega el pelaje por capas. El selector de la aplicación llega en R7. */
export type RenderQuality = "standard" | "high";

/**
 * Capas de pelaje (R4) de una lana de halo `halo` (0 a 1) con la calidad `quality`: 0 en `"standard"` o con halo menor
 * que `FUR_MIN_HALO`; si no, de `FUR_SHELLS_MIN` (halo = `FUR_MIN_HALO`) a `FUR_SHELLS_MAX` (halo 1), lineal y
 * redondeado. El sombreador del pelaje usa la misma regla por vértice (`floor(x + 0,5)`). Valores no finitos cuentan
 * como 0.
 */
export function furShellCount(halo: number, quality: RenderQuality): number {
  if (quality !== "high" || !Number.isFinite(halo)) return 0;
  const h = Math.min(1, halo);
  if (h < FUR_MIN_HALO) return 0;
  const t = FUR_MIN_HALO < 1 ? (h - FUR_MIN_HALO) / (1 - FUR_MIN_HALO) : 1;
  return Math.floor(FUR_SHELLS_MIN + (FUR_SHELLS_MAX - FUR_SHELLS_MIN) * t + 0.5);
}

/**
 * Ancho típico de un punto de la malla, en cm (R4: largo del pelo). Mediana de |∂posición/∂u| sobre hasta `samples`
 * triángulos de los puntos repartidos en toda la malla (el borde, si lo hay, va al final y queda fuera porque se
 * muestrean solo los triángulos de puntos con uv en [0, 1]). 0 si no hay triángulos medibles. Puro y O(`samples`).
 */
export function meshStitchWidthCm(mesh: PartMesh, samples = 64): number {
  const tris = Math.floor(mesh.indexCount / 3);
  if (tris === 0) return 0;
  const P = mesh.positions;
  const U = mesh.uvs;
  const out: number[] = [];
  const step = Math.max(1, Math.floor(tris / Math.max(1, samples)));
  for (let t = 0; t < tris && out.length < samples; t += step) {
    const a = mesh.indices[t * 3]!;
    const b = mesh.indices[t * 3 + 1]!;
    const c = mesh.indices[t * 3 + 2]!;
    if (U[a * 2 + 1]! > 1 || U[b * 2 + 1]! > 1 || U[c * 2 + 1]! > 1) continue; // borde (R4: v > 1)
    const du1 = U[b * 2]! - U[a * 2]!;
    const dv1 = U[b * 2 + 1]! - U[a * 2 + 1]!;
    const du2 = U[c * 2]! - U[a * 2]!;
    const dv2 = U[c * 2 + 1]! - U[a * 2 + 1]!;
    const det = du1 * dv2 - du2 * dv1;
    if (!(Math.abs(det) > 1e-9)) continue;
    let len2 = 0;
    for (let k = 0; k < 3; k++) {
      const e1 = P[b * 3 + k]! - P[a * 3 + k]!;
      const e2 = P[c * 3 + k]! - P[a * 3 + k]!;
      const d = (e1 * dv2 - e2 * dv1) / det;
      len2 += d * d;
    }
    const len = Math.sqrt(len2);
    if (Number.isFinite(len) && len > 0) out.push(len);
  }
  if (out.length === 0) return 0;
  out.sort((x, y) => x - y);
  return out[Math.floor(out.length / 2)]!;
}
