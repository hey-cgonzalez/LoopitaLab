/**
 * Escena de un patrón escrito (ADR 0010, sección 4; ADR 0011, sección 2): una malla por parte,
 * compartida entre sus copias, y una matriz por copia resuelta desde `layout`.
 *
 * - **Caché**: una parte se reconstruye solo si cambió su referencia y su `shapeSignature`
 *   (las operaciones de `pattern-core` son inmutables). Si solo cambiaron las lanas, se
 *   recolorea en el lugar. Si cambió la muestra, se reconstruye. Al reconstruir, se reutiliza
 *   el prefijo de vueltas que no cambió (`reuse`).
 * - **Posiciones**: `FreeAt` en el mundo; `SurfaceAt` con `surfaceFrame` del anfitrión; las
 *   copias sin posición, en fila sobre +x, separadas, en el orden de `parts`.
 */
import { LIMITS, exceedsExpansionLimits, partExpansionWork, partProfile, type Part, type PartProfile, type Placement, type ShapeMetrics, type SurfaceAt } from "@loopitalab/pattern-core";
import { surfaceFrame } from "./frame.ts";
import { basis, eulerXYZ, finiteOr, identity, multiply, rotationX, rotationY, rotationZ, transformPoint, translation, type Mat4 } from "./mat4.ts";
import { buildPartMesh, colorizePartMesh, reusedRoundsOf, shapeSignature } from "./mesh.ts";
import type { StuffingEligibility, StuffingState } from "./stuffing.ts";
import type { PartMesh, SceneCache, SceneInput, SceneInstance, SceneNote, SceneResult, SceneUpdate } from "./types.ts";

/** Separación entre piezas ubicadas de forma automática, en cm. */
export const AUTO_PLACEMENT_GAP_CM = 2;

interface Entry {
  part: Part;
  metricsKey: string;
  yarnKey: string;
  signature: string | null;
  profile: PartProfile;
  mesh: PartMesh;
  /** true si la parte pasa los topes de expansión y se armó vacía (T20-A1). */
  tooLarge: boolean;
  /** Regla del relleno (R5) de esta forma: depende solo de la forma y de la construcción, no de las lanas. */
  eligibility: StuffingEligibility;
  /** Relleno efectivo con que se armó la malla: `"auto"` solo si se pidió y la parte es elegible (clave de la caché). */
  stuffing: "auto" | "off";
}

/** Firma de una parte armada vacía: nunca coincide con la de una parte real, así que no se recolorea. */
const TOO_LARGE_SIGNATURE = "\u0000too-large";

const STATE = new WeakMap<SceneCache, Map<string, Entry>>();

const metricsKey = (m: ShapeMetrics): string => `${m?.stitchWidthCm}|${m?.roundHeightCm}`;

/** `copies` como lo entiende el modelo (omitido o inválido = 1), con el tope duro del núcleo. */
const copiesOf = (part: Part): number =>
  typeof part.copies === "number" && Number.isInteger(part.copies) && part.copies >= 1 ? Math.min(part.copies, LIMITS.maxCopies) : 1;

interface Slot {
  part: Part;
  entry: Entry;
  copy: number;
  copies: number;
  placement: Placement | undefined;
  matrix: Mat4 | null;
  placed: boolean;
}

const refKey = (part: string, copy: number): string => `${part}\u0000${copy}`;

const label = (s: Slot): string => (s.copies > 1 ? `${s.part.name} (${s.copy + 1} de ${s.copies})` : s.part.name);

export function buildScene(input: SceneInput): SceneResult {
  const pattern = input.pattern;
  const previous = input.previous ? STATE.get(input.previous) : undefined;
  const parts: Part[] = Array.isArray(pattern?.parts) ? pattern.parts : [];
  const yarnIds = (Array.isArray(pattern?.yarns) ? pattern.yarns : []).map((y) => y.id);
  const yarnKey = yarnIds.join("\u0000");
  const next = new Map<string, Entry>();
  const updates: SceneUpdate[] = [];
  const notes: SceneNote[] = [];
  const assumed: string[] = [];
  // R5: preferencia de vista del relleno. Omitida = "off" (la API pura no infla salvo que se pida).
  const stuffMode = input.stuffing?.mode === "auto" ? "auto" : "off";
  const offParts = new Set(Array.isArray(input.stuffing?.offParts) ? input.stuffing.offParts : []);
  const requested = (id: string): "auto" | "off" => (stuffMode === "auto" && !offParts.has(id) ? "auto" : "off");
  /** Clave efectiva: cambiar la preferencia rearma solo las partes cuyo estado cambia. */
  const effective = (id: string, e: StuffingEligibility): "auto" | "off" => (e === "eligible" ? requested(id) : "off");

  // 1. Una malla por parte (con caché).
  // Defensa ante la bomba de expansión (T20-A1): una parte que pasa los topes del validador
  // (trabajo de una vuelta sobre `maxRoundStitches`, o el del documento sobre
  // `maxExpansionWork`) se arma vacía y con un aviso. Un documento `savable` nunca llega aquí;
  // un documento dañado, hostil o sin validar no cuelga la vista. Cuesta lo que el texto.
  let budget: number = LIMITS.maxExpansionWork;
  const entries: Entry[] = parts.map((part) => {
    const metrics = input.metrics(part);
    if (metrics?.assumed) assumed.push(part.id);
    const mKey = metricsKey(metrics);
    const duplicate = next.has(part.id);
    const old = duplicate ? undefined : previous?.get(part.id);
    const work = partExpansionWork(part);
    const tooLarge = exceedsExpansionLimits(part) || !(work <= budget);
    if (!tooLarge) budget -= work;
    let entry: Entry;
    if (tooLarge) {
      const empty: Part = { ...part, rounds: [] };
      const profile = partProfile(empty, metrics);
      entry = { part, metricsKey: mKey, yarnKey, signature: TOO_LARGE_SIGNATURE, profile, mesh: buildPartMesh(empty, yarnIds, profile), tooLarge, eligibility: "open-start", stuffing: "off" };
      updates.push({ partId: part.id, kind: "built", reusedRounds: 0 });
      notes.push({
        code: "PART_TOO_LARGE",
        message: `${part.name}: sus repeticiones se despliegan en más pasos de los que el motor acepta, así que el 3D no la dibuja. La revisión del patrón indica qué vuelta cambiar.`,
        partId: part.id,
        data: { work, max: LIMITS.maxExpansionWork },
      });
    } else if (old && !old.tooLarge && old.part === part && old.metricsKey === mKey && old.yarnKey === yarnKey && old.stuffing === effective(part.id, old.eligibility)) {
      entry = old;
      updates.push({ partId: part.id, kind: "kept" });
    } else {
      const signature = shapeSignature(part);
      // Misma forma y misma muestra: misma regla del relleno (no depende de las lanas).
      if (old && !old.tooLarge && old.metricsKey === mKey && (old.signature ?? shapeSignature(old.part)) === signature && old.stuffing === effective(part.id, old.eligibility)) {
        const range = colorizePartMesh(old.mesh, part, yarnIds);
        entry = { part, metricsKey: mKey, yarnKey, signature, profile: old.profile, mesh: old.mesh, tooLarge: false, eligibility: old.eligibility, stuffing: old.stuffing };
        updates.push({ partId: part.id, kind: "recolored", from: range.from, to: range.to });
      } else {
        const profile = partProfile(part, metrics);
        // Se pide lo que dice la preferencia; la malla aplica la regla (sin volver a pedir las vueltas al motor) y la
        // devuelve en `shape.stuffing`. `reuse` se ignora si la malla vieja o la nueva está inflada (G12, ADR 0015, sección 4).
        const reuse = old && old.metricsKey === mKey ? { reuse: { mesh: old.mesh, fromRound: Number.MAX_SAFE_INTEGER } } : {};
        const mesh = buildPartMesh(part, yarnIds, profile, { ...reuse, ...(requested(part.id) === "auto" ? { stuffing: "auto" as const } : {}) });
        const eligibility = eligibilityFromState(mesh.shape?.stuffing ?? "panel");
        entry = { part, metricsKey: mKey, yarnKey, signature, profile, mesh, tooLarge: false, eligibility, stuffing: effective(part.id, eligibility) };
        updates.push({ partId: part.id, kind: "built", reusedRounds: reusedRoundsOf(mesh) });
      }
    }
    if (!duplicate) next.set(part.id, entry);
    if (entry.profile.kind === "revolution") strainNotes(part, entry.profile, notes);
    return entry;
  });
  if (assumed.length > 0) {
    notes.unshift({ code: "GAUGE_ASSUMED", message: "Las medidas y la forma usan una muestra supuesta. Teje una muestra con tu lana y tu ganchillo para comprobarlas.", data: { partIds: assumed } });
  }

  // 2. Una ranura por copia, con su posición del documento si la tiene.
  const slots: Slot[] = [];
  const byRef = new Map<string, Slot>();
  parts.forEach((part, i) => {
    const copies = copiesOf(part);
    for (let copy = 0; copy < copies; copy++) {
      const slot: Slot = { part, entry: entries[i]!, copy, copies, placement: undefined, matrix: null, placed: false };
      slots.push(slot);
      const key = refKey(part.id, copy);
      if (!byRef.has(key)) byRef.set(key, slot);
    }
  });
  const placements = Array.isArray(pattern?.layout?.placements) ? pattern.layout.placements : [];
  for (const pl of placements) {
    const slot = byRef.get(refKey(pl?.target?.part, pl?.target?.copy));
    if (slot && !slot.placement && (pl.at?.type === "free" || pl.at?.type === "surface")) slot.placement = pl;
  }

  // 3. Posiciones libres.
  let rowX = 0;
  let anyFree = false;
  for (const s of slots) {
    if (s.placement?.at.type !== "free") continue;
    const at = s.placement.at;
    const p = at.positionCm ?? [0, 0, 0];
    const r = at.rotationDeg ?? [0, 0, 0];
    s.matrix = multiply(translation(finiteOr(p[0]), finiteOr(p[1]), finiteOr(p[2])), eulerXYZ(finiteOr(r[0]), finiteOr(r[1]), finiteOr(r[2])));
    s.placed = true;
    const maxX = worldMaxX(s.matrix, s.entry.mesh);
    rowX = anyFree ? Math.max(rowX, maxX) : maxX;
    anyFree = true;
  }
  let cursor = anyFree ? rowX + AUTO_PLACEMENT_GAP_CM : 0;
  const autoPlace = (s: Slot): Mat4 => {
    const b = s.entry.mesh.bounds;
    s.matrix = translation(cursor - b.min[0], 0, 0);
    s.placed = false;
    cursor += b.max[0] - b.min[0] + AUTO_PLACEMENT_GAP_CM;
    return s.matrix;
  };

  // 4. Ubicación automática de las copias sin posición.
  for (const s of slots) if (!s.placement) autoPlace(s);

  // 5. Anclas, en orden de dependencia, sin recursión sin tope (ciclo o cadena larga → automática).
  const visiting = new Set<Slot>();
  const resolve = (s: Slot, depth: number): Mat4 => {
    if (s.matrix) return s.matrix;
    const at = s.placement!.at as SurfaceAt;
    const host = byRef.get(refKey(at.host?.part, at.host?.copy));
    const fail = (reason: string): Mat4 => {
      notes.push({ code: "ANCHOR_UNRESOLVED", message: `${label(s)}: no se pudo ubicar donde se cose; el 3D la muestra aparte, a la derecha de las demás piezas.`, partId: s.part.id, copy: s.copy, data: { reason } });
      return autoPlace(s);
    };
    if (!host || host === s) return fail("host");
    if (visiting.has(host)) return fail("cycle");
    if (depth >= LIMITS.maxLayoutDepth) return fail("depth");
    visiting.add(s);
    const hostMatrix = resolve(host, depth + 1);
    visiting.delete(s);
    const frame = surfaceFrame(host.entry.profile, finiteOr(at.round), finiteOr(at.stitch), { mesh: host.entry.mesh });
    if (frame.clamped) {
      notes.push({
        code: "ANCHOR_CLAMPED",
        message: `${label(s)}: la vuelta o el punto donde se cose ya no existe en la pieza «${label(host)}»; el 3D la pone en la vuelta ${frame.round} (la más cercana). Revisa dónde va.`,
        partId: s.part.id,
        copy: s.copy,
        data: { host: { part: host.part.id, copy: host.copy }, round: at.round, stitch: at.stitch, usedRound: frame.round, usedStitch: frame.stitch },
      });
    }
    const offset = finiteOr(at.offsetCm);
    const o = frame.position.map((x, k) => x + frame.normal[k]! * offset);
    const rot = at.rotationDeg ?? [0, 0, 0];
    // Giro en el marco del ancla: [0] sobre la normal, [1] sobre la tangente, [2] sobre el meridiano.
    const local = multiply(multiply(rotationZ(finiteOr(rot[0])), rotationX(finiteOr(rot[1]))), rotationY(finiteOr(rot[2])));
    const attach = at.attach === "start" ? identity() : multiply(rotationX(180), endTranslation(s.entry));
    const m = multiply(multiply(multiply(hostMatrix, translation(o[0]!, o[1]!, o[2]!)), multiply(basis(frame.tangent, frame.meridian, frame.normal), local)), attach);
    s.matrix = m;
    s.placed = true;
    return m;
  };
  for (const s of slots) if (!s.matrix) resolve(s, 0);

  // 6. Instancias.
  let stitchCount = 0;
  const instances: SceneInstance[] = slots.map((s) => {
    stitchCount += s.entry.mesh.roundStart[s.entry.mesh.roundStart.length - 1] ?? 0;
    return { partId: s.part.id, copy: s.copy, mesh: s.entry.mesh, matrix: Float32Array.from(s.matrix!), placed: s.placed };
  });

  const cache = Object.freeze({ __sceneCache: true as const });
  STATE.set(cache, next);
  const stuffing: Array<{ partId: string; state: StuffingState }> = [];
  for (const [partId, e] of next) stuffing.push({ partId, state: e.mesh.shape?.stuffing ?? (e.profile.kind === "panel" ? "panel" : e.eligibility === "eligible" ? "off" : e.eligibility) });
  return { instances, cache, notes, stitchCount, updates, stuffing };
}

/**
 * `attach: "end"` (R5, ADR 0015, sección 4): lleva el **centro del último anillo dibujado** (`mesh.shape`: con el relleno
 * y el centro corrido) al origen, para que quede en el ancla. Sin forma (hileras), el alto del perfil, como antes. Sin
 * relleno ni asimetría, `z` del último anillo es `profile.heightCm` (el mismo valor).
 */
/** La regla, leída del estado que devolvió la malla: `off`, `inflated` y `unstable` son de una pieza elegible. */
const eligibilityFromState = (s: StuffingState): StuffingEligibility => (s === "off" || s === "inflated" || s === "unstable" ? "eligible" : s);

function endTranslation(e: Entry): Mat4 {
  const shape = e.mesh.shape;
  const J = shape ? shape.z.length - 1 : -1;
  if (!shape || J < 0) return translation(0, 0, -e.profile.heightCm);
  const cx = shape.cx[J]!;
  const cy = shape.cy[J]!;
  return translation(cx !== 0 ? -cx : 0, cy !== 0 ? -cy : 0, -shape.z[J]!);
}

function worldMaxX(m: Mat4, mesh: PartMesh): number {
  const { min, max } = mesh.bounds;
  let best = -Infinity;
  for (let i = 0; i < 8; i++) {
    const p = transformPoint(m, [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]]);
    if (p[0] > best) best = p[0];
  }
  return best;
}

const STRAIN_EPS = 1e-9;

/** Cierre de `SHAPE_RUFFLES` y `SHAPE_GATHERS` (F4-77, F4-78; T21, C4): un cierre habitual (`dism x9` sobre 18) no es un error. */
export const SHAPE_INTENDED = "Si es lo que buscas (volante, pétalo, remate), ignora este aviso.";

/** Cuántos tramos se nombran como máximo; el resto se resume ("y 3 tramos más"). */
const MAX_ZONE_RUNS = 4;

/**
 * Zona de un aviso de forma, a partir de las vueltas con aviso (T21, C4). Agrupa en tramos
 * contiguos para no incluir vueltas sin aviso:
 * - [4] → "en la vuelta 4";
 * - [3, 4, 5] → "entre la vuelta 3 y la 5";
 * - [3, 5] → "en las vueltas 3 y 5";
 * - [2, 3, 4, 7, 9, 10] → "en las vueltas 2 a 4, 7 y 9 a 10".
 * Vueltas repetidas o desordenadas (un rango escrito dos veces) se ordenan y se cuentan una vez.
 */
export function roundsZone(rounds: readonly number[]): string {
  const sorted = [...new Set(rounds)].sort((a, b) => a - b);
  if (sorted.length === 0) return "";
  const runs: Array<[number, number]> = [];
  for (const r of sorted) {
    const last = runs[runs.length - 1];
    if (last && r === last[1] + 1) last[1] = r;
    else runs.push([r, r]);
  }
  if (runs.length === 1) {
    const [a, b] = runs[0]!;
    return a === b ? `en la vuelta ${a}` : `entre la vuelta ${a} y la ${b}`;
  }
  const shown = runs.slice(0, MAX_ZONE_RUNS).map(([a, b]) => (a === b ? `${a}` : `${a} a ${b}`));
  const rest = runs.length - shown.length;
  if (rest > 0) return `en las vueltas ${shown.join(", ")} y ${rest === 1 ? "1 tramo más" : `${rest} tramos más`}`;
  return `en las vueltas ${shown.slice(0, -1).join(", ")} y ${shown[shown.length - 1]}`;
}

function strainNotes(part: Part, profile: Extract<PartProfile, { kind: "revolution" }>, notes: SceneNote[]): void {
  const ruffled: number[] = [];
  const gathered: number[] = [];
  for (const ring of profile.rings) {
    if (ring.strain > 1 + STRAIN_EPS) ruffled.push(ring.round);
    else if (ring.strain < 1 - STRAIN_EPS) gathered.push(ring.round);
  }
  // Una sola frase por aviso (T18): el detalle vuelta por vuelta lo da el validador del patrón, y esta nota no lo repite.
  // Las vueltas se agrupan en tramos contiguos (T21, C4). Textos de las notas del 3D: validar con tejedora (T1b, sección "Textos de T18").
  if (ruffled.length > 0) {
    notes.push({ code: "SHAPE_RUFFLES", message: `${part.name}, ${roundsZone(ruffled)}: la pieza aumenta más de lo que la tela puede abrir en plano. El 3D la dibuja lisa; tejida, puede ondularse. Las vueltas con aviso están en la revisión del patrón. ${SHAPE_INTENDED}`, partId: part.id, data: { rounds: ruffled } });
  }
  if (gathered.length > 0) {
    notes.push({ code: "SHAPE_GATHERS", message: `${part.name}, ${roundsZone(gathered)}: la pieza disminuye más de lo que puede cerrarse en curva. El 3D la dibuja lisa; tejida, puede fruncirse. Las vueltas con aviso están en la revisión del patrón. ${SHAPE_INTENDED}`, partId: part.id, data: { rounds: gathered } });
  }
}
