/**
 * Soporte de pruebas de `viewer-3d`. Reutiliza los fixtures A y B, el generador de documentos v2
 * y las propiedades con semilla de `pattern-core` (como `pattern-render`), para que las dos
 * suites prueben sobre los mismos documentos.
 *
 * Semilla: `SEED=7 node --test "test/**\/*.test.ts"` (por omisión, 20261103).
 */
import assert from "node:assert/strict";
import { parsePart, partProfile, shapeMetrics, validatePattern, type Part, type PartProfile, type ShapeMetrics, type WrittenPattern } from "@loopitalab/pattern-core";
import { FIXTURE_B_COUNTS, FIXTURE_GAUGE, fixtureAPart, fixtureBPart as fixtureBGroupedPart, writtenOf } from "../../../pattern-core/test/support/amigurumi.ts";
import { yarnA, yarnB, yarnC } from "../../../pattern-core/test/support/fixtures.ts";
import { forAll, rng, type Rng } from "../../../pattern-core/test/support/property.ts";
import { genWrittenV2 } from "../../../pattern-core/test/support/written-gen.ts";
import type { PartMesh } from "../../src/index.ts";
import { meshLayoutOf } from "../../src/mesh.ts";
import { finishedRingPoint, invisibleFinish, ringsGeometry } from "../../src/geometry.ts";

export { FIXTURE_B_COUNTS, FIXTURE_GAUGE, fixtureAPart, fixtureBGroupedPart, forAll, genWrittenV2, rng, writtenOf, yarnA, yarnB, yarnC, type Rng };

/** Muestra de los fixtures (20 puntos y 24 vueltas en 10 cm), en punto bajo. */
export const METRICS: ShapeMetrics = shapeMetrics(FIXTURE_GAUGE, { assumed: false, gaugeStitch: "sc" });

export const profileOf = (part: Part, m: ShapeMetrics = METRICS): PartProfile => partProfile(part, m);

export function readPart(text: string, id = "p"): Part {
  const r = parsePart(text, { id });
  if (!r.ok) throw new Error(`No se lee: ${JSON.stringify(r.issues)}`);
  return r.value;
}

/** Documento v2 `savable` al azar (los que no lo son se descartan y se vuelve a generar). */
export function genSavable(r: Rng): WrittenPattern {
  for (let i = 0; i < 50; i++) {
    const d = genWrittenV2(r);
    if (validatePattern(d).savable) return d;
  }
  throw new Error("El generador no dio un documento savable en 50 intentos.");
}

/** Muestra al azar razonable (puntos 8 a 30 y vueltas 8 a 36 en 10 cm). */
export function genMetrics(r: Rng): ShapeMetrics {
  return shapeMetrics({ stitchesPer10cm: r.int(8, 30), rowsPer10cm: r.int(8, 36) }, { assumed: r.bool(0.3), gaugeStitch: r.pick(["sc", "sc", "hdc", "dc", "tr"] as const) });
}

const ARRAYS = ["positions", "normals", "uvs", "yarn", "loop", "seed", "indices", "faceStitch", "roundStart"] as const;

/** Igualdad exacta de dos mallas (los mismos bytes). */
export function assertMeshEqual(a: PartMesh, b: PartMesh, msg = ""): void {
  assert.equal(a.vertexCount, b.vertexCount, `${msg} vertexCount`);
  assert.equal(a.indexCount, b.indexCount, `${msg} indexCount`);
  for (const k of ARRAYS) assert.deepEqual(a[k], b[k], `${msg} ${k}`);
  assert.deepEqual(a.bounds, b.bounds, `${msg} bounds`);
  // R5 (ADR 0015, sección 4): `assertMeshEqual` compara también la forma de los anillos (radios, alturas, centros,
  // estiramiento y estado del relleno), que leen `surfaceFrame` y `attach: "end"`.
  assert.deepEqual(a.ringPhase, b.ringPhase, `${msg} ringPhase`);
  assert.equal(a.shape === null, b.shape === null, `${msg} shape (null)`);
  if (a.shape && b.shape) {
    for (const k of ["r", "z", "cx", "cy", "stretch"] as const) assert.deepEqual(a.shape[k], b.shape[k], `${msg} shape.${k}`);
    assert.equal(a.shape.stuffing, b.shape.stuffing, `${msg} shape.stuffing`);
  }
}

/** Triángulos de los puntos (el borde con volumen va después, R2). */
export const stitchTriangles = (m: PartMesh): number => meshLayoutOf(m).stitchIndexCount / 3;

/**
 * G7 (enmienda R2): la geometría de los **puntos** de la malla parcial `a` es un prefijo exacto de la
 * de la completa `b` (mismos vértices, en el mismo orden, mismos triángulos). Dos excepciones, por
 * diseño: el borde con volumen va después de los puntos y depende de dónde quedó abierta la pieza
 * (no es parte del prefijo), y en la vuelta del remate invisible de `b` los vértices de **tope** de
 * los puntos que bajan (desde `finishFrom`) pueden tener otra posición y otra normal (en `a` la
 * pieza está a medias y conserva el escalón). uv, lana, hebra, semilla (R3), índices y `faceStitch` coinciden siempre.
 */
export function assertMeshPrefix(a: PartMesh, b: PartMesh, msg = ""): void {
  const la = meshLayoutOf(a);
  const lb = meshLayoutOf(b);
  const v = la.stitchVertexCount;
  const ix = la.stitchIndexCount;
  assert.ok(v <= lb.stitchVertexCount && ix <= lb.stitchIndexCount, `${msg} más grande que la completa`);
  assert.deepEqual(a.uvs.subarray(0, v * 2), b.uvs.subarray(0, v * 2), `${msg} uvs`);
  assert.deepEqual(a.yarn.subarray(0, v), b.yarn.subarray(0, v), `${msg} yarn`);
  assert.deepEqual(a.loop.subarray(0, v), b.loop.subarray(0, v), `${msg} loop`);
  assert.deepEqual(a.seed.subarray(0, v), b.seed.subarray(0, v), `${msg} seed`);
  assert.deepEqual(a.indices.subarray(0, ix), b.indices.subarray(0, ix), `${msg} indices`);
  assert.deepEqual(a.faceStitch.subarray(0, ix / 3), b.faceStitch.subarray(0, ix / 3), `${msg} faceStitch`);
  // Primer vértice de los puntos que el remate de `b` bajó.
  let vf = lb.stitchVertexCount;
  for (let t = 0; t < lb.stitchIndexCount / 3; t++) {
    if (b.faceStitch[t]! < lb.finishFrom) continue;
    for (let k = 0; k < 3; k++) vf = Math.min(vf, b.indices[t * 3 + k]!);
  }
  const head = Math.min(v, vf);
  assert.deepEqual(a.positions.subarray(0, head * 3), b.positions.subarray(0, head * 3), `${msg} positions`);
  assert.deepEqual(a.normals.subarray(0, head * 3), b.normals.subarray(0, head * 3), `${msg} normals`);
  for (let w = head; w < v; w++) {
    if (b.uvs[w * 2 + 1] === 1) continue; // tope de un punto rematado
    for (let k = 0; k < 3; k++) {
      assert.equal(a.positions[w * 3 + k], b.positions[w * 3 + k], `${msg} positions (base de un punto rematado, vértice ${w})`);
      assert.equal(a.normals[w * 3 + k], b.normals[w * 3 + k], `${msg} normals (base de un punto rematado, vértice ${w})`);
    }
  }
}

export const allFinite = (xs: ArrayLike<number>): boolean => {
  for (let i = 0; i < xs.length; i++) if (!Number.isFinite(xs[i]!)) return false;
  return true;
};

/** Pieza redonda que cuadra: base b, aumentos hasta b·m, meseta y cierre. */
export function roundPieceText(name: string, b: number, m: number, plateau: number, opts: { joined?: boolean; chain?: boolean } = {}): string {
  const lines = [`Parte: ${name}`, opts.chain ? `Inicio: cad ${b}` : "Inicio: AM", `Construcción: ${opts.joined ? "cerrada" : "espiral"}`, "Lana: A", `V1: ${b} pb (${b})`];
  let n = 2;
  for (let i = 2; i <= m; i++, n++) lines.push(i === 2 ? `V${n}: aum x${b} (${2 * b})` : `V${n}: [${i - 2} pb, aum] x${b} (${b * i})`);
  if (plateau > 0) {
    lines.push(plateau > 1 ? `V${n}-${n + plateau - 1}: ${b * m} pb (${b * m})` : `V${n}: ${b * m} pb (${b * m})`);
    n += plateau;
  }
  for (let i = m; i >= 2; i--, n++) lines.push(i === 2 ? `V${n}: dism x${b} (${b})` : `V${n}: [${i - 2} pb, dism] x${b} (${b * (i - 1)})`);
  return lines.join("\n");
}

export { writtenOf as patternOf };

/** Patrón con varias lanas, para los cambios de color. */
export function withYarns(parts: Part[], extra: Partial<WrittenPattern> = {}): WrittenPattern {
  return writtenOf(parts, { yarns: [structuredClone(yarnA), structuredClone(yarnB), structuredClone(yarnC)], ...extra });
}

/** Escenario de referencia (ADR 0010, sección 6): cuerpo + 9 partes de 10 a 25 vueltas, 3 lanas, cambios de color en 5 vueltas. */
export function referenceScene(): WrittenPattern {
  const body = fixtureAPart();
  for (const n of [5, 12, 20, 28, 34]) {
    const i = body.rounds.findIndex((r) => r.number <= n && (r.through ?? r.number) >= n);
    body.rounds[i] = { ...body.rounds[i]!, items: [{ type: "color", yarn: n % 2 ? "B" : "C" }, ...body.rounds[i]!.items] };
  }
  const piece = (id: string, b: number, m: number, p: number, copies = 1): Part => ({ ...readPart(roundPieceText(id, b, m, p), id), ...(copies > 1 ? { copies } : {}) });
  return withYarns([
    body,
    piece("cabeza", 6, 8, 9),
    piece("hocico", 6, 3, 4),
    piece("oreja", 6, 3, 5, 2),
    piece("brazo", 5, 2, 14, 2),
    piece("pierna", 6, 2, 12, 2),
    piece("cola", 4, 2, 8),
    piece("ojo", 6, 2, 0, 2),
    piece("nariz", 5, 2, 1),
    piece("panza", 6, 4, 4),
  ]);
}

/**
 * Centro del anillo `j` en la fracción `f` de la vuelta tal como lo dibuja la malla (R5: con la asimetría, el centro del
 * anillo no está en el eje; con la pieza completa en espiral, también baja con el remate invisible). Para medir ángulos
 * "vistos desde el centro del anillo" en las pruebas. [0, 0] sin `mesh.shape`.
 */
export function drawnCenter(mesh: PartMesh, profile: PartProfile, j: number, f: number): [number, number] {
  const shape = mesh.shape;
  if (!shape || profile.kind !== "revolution") return [0, 0];
  const g = ringsGeometry(shape.r, shape.z, profile.spiral, shape.cx, shape.cy);
  const rs = mesh.roundStart;
  const R = profile.rings.length - 1;
  const complete = rs.length === profile.rings.length && R >= 1 && rs[R]! - rs[R - 1]! === profile.rings[R]!.stitches;
  const finish = complete ? invisibleFinish(g, mesh.ringPhase, profile.rings[R]!.stitches) : null;
  const p = finishedRingPoint(g, mesh.ringPhase, finish, j, f);
  return [p.cx, p.cy];
}

/**
 * Una vuelta de `prev` a `n` puntos con los `|n − prev|` aumentos o disminuciones **repartidos** a lo largo de la vuelta
 * (Bresenham sobre los puntos escritos), como se teje en la práctica: "pb 2, aum, pb 3, aum, …".
 */
export function spreadRound(prev: number, n: number): string {
  const d = Math.abs(n - prev);
  if (d === 0) return `${n} pb`;
  const kind = n > prev ? "aum" : "dism";
  const units = n > prev ? prev : prev - d;
  const out: string[] = [];
  let run = 0;
  for (let i = 0; i < units; i++) {
    if (Math.floor(((i + 1) * d) / units) > Math.floor((i * d) / units)) {
      if (run > 0) out.push(run === 1 ? "pb" : `pb ${run}`);
      run = 0;
      out.push(kind);
    } else run++;
  }
  if (run > 0) out.push(run === 1 ? "pb" : `pb ${run}`);
  return out.join(", ");
}

/**
 * Fixture B del 3D (esfera de perfil, 36 vueltas, los conteos de F4-49) con los aumentos y las disminuciones
 * **repartidos** (R5, revisión de `experto-tejido`): con los cambios agrupados al inicio de cada vuelta, como los escriben
 * los casos de dominio (`fixtureBGroupedPart`, el de `pattern-core`), la regla de asimetría de una pieza inflada la
 * ladeaba. Los mismos conteos y el mismo perfil.
 */
export function fixtureBText(): string {
  const lines = ["Parte: Esfera", "Inicio: AM", "Construcción: espiral", "Lana: A", "V1: 6 pb en AM (6)"];
  for (let i = 1; i < FIXTURE_B_COUNTS.length; i++) lines.push(`V${i + 1}: ${spreadRound(FIXTURE_B_COUNTS[i - 1]!, FIXTURE_B_COUNTS[i]!)} (${FIXTURE_B_COUNTS[i]})`);
  return lines.join("\n");
}

export const fixtureBPart = (): Part => readPart(fixtureBText(), "esfera");

/**
 * Hocico cerrado con 3 aumentos juntos en un lado durante 4 vueltas (V3 a V6, sin empezar la vuelta con ellos), meseta y
 * cierre parejo (R5): el caso de "aumentos concentrados y sostenidos" de la asimetría. `mirror` pone los aumentos al
 * otro lado de la vuelta.
 */
export function sideSnoutText(mirror = false): string {
  const L = ["Parte: Hocico", "Inicio: AM", "Construcción: espiral", "Lana: A", "V1: 6 pb en AM (6)", "V2: aum x6 (12)"];
  for (let k = 3; k <= 6; k++) L.push(mirror ? `V${k}: pb ${2 * k}, aum x3, pb ${k} (${3 * k + 6})` : `V${k}: pb ${k}, aum x3, pb ${2 * k} (${3 * k + 6})`);
  L.push("V7-9: 24 pb (24)", "V10: [pb 2, dism] x6 (18)", "V11: [pb, dism] x6 (12)", "V12: dism x6 (6)");
  return L.join("\n");
}
