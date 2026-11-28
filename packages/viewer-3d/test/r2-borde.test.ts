/**
 * R2 (`docs/plan-realismo-3d.md` §5; `docs/referencia-pb-3d.md` §3 y §4): borde con volumen de la
 * vuelta abierta y remate invisible. Propiedades con semilla (ADR 0002):
 *
 * - el borde existe solo donde hay vuelta abierta (la última incluida y, con `limit` a media
 *   vuelta, lo que sigue abierto de la anterior), y cubre cada punto de esa vuelta;
 * - sin triángulos degenerados, sin área invertida y sin NaN, en el borde y en el remate;
 * - sin salto en el remate típico (pieza en espiral completa) y con escalón con `limit`;
 * - color y `faceStitch` del borde (el de su punto), `colorizePartMesh` lo recolorea;
 * - `reuse` no arrastra el borde ni el remate viejos; `surfaceFrame` cae sobre la malla rematada;
 * - el resaltado de una vuelta (`vertexRangeOfStitches`) sigue sin tocar otras vueltas.
 *
 *   SEED=7 node --test test/r2-borde.test.ts
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { concreteRounds, type Part, type ShapeMetrics } from "@loopitalab/pattern-core";
import {
  INVISIBLE_FINISH_SEAM_RATIO,
  INVISIBLE_FINISH_STITCHES,
  RIM_MIN_APOTHEM_RATIO,
  RIM_MIN_CHORD_RATIO,
  RIM_SAMPLES_PER_STITCH,
  RIM_SECTION_SEGMENTS,
  RIM_YARN_TO_STITCH_RATIO,
  buildPartMesh,
  colorizePartMesh,
  surfaceFrame,
  type PartMesh,
} from "../src/index.ts";
import { meshLayoutOf, reusedRoundsOf } from "../src/mesh.ts";
import { vertexRangeOfStitches } from "../src/three/policy.ts";
import { METRICS, allFinite, assertMeshEqual, fixtureAPart, fixtureBPart, forAll, genMetrics, genSavable, profileOf, readPart, roundPieceText, type Rng } from "./support/fixtures.ts";

const YARNS = ["A", "B", "C"];
type V3 = [number, number, number];

const pos = (m: PartMesh, v: number): V3 => [m.positions[v * 3]!, m.positions[v * 3 + 1]!, m.positions[v * 3 + 2]!];
const dist = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

function faceNormal(m: PartMesh, t: number): V3 {
  const [a, b, c] = [0, 1, 2].map((k) => pos(m, m.indices[t * 3 + k]!)) as [V3, V3, V3];
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
}

/** Triángulos del borde: `[desde, hasta)`. */
const rimTriangles = (m: PartMesh): [number, number] => [meshLayoutOf(m).stitchIndexCount / 3, m.indexCount / 3];

/** Vértices de tope (izquierda y derecha) de cada punto, solo en la geometría de los puntos. */
function topsOf(m: PartMesh): { left: Int32Array; right: Int32Array } {
  const total = m.roundStart[m.roundStart.length - 1]!;
  const left = new Int32Array(total).fill(-1);
  const right = new Int32Array(total).fill(-1);
  const [end] = rimTriangles(m);
  for (let t = 0; t < end; t++) {
    const s = m.faceStitch[t]!;
    for (let k = 0; k < 3; k++) {
      const v = m.indices[t * 3 + k]!;
      if (m.uvs[v * 2 + 1] !== 1) continue;
      if (m.uvs[v * 2] === 0) left[s] = v;
      else if (m.uvs[v * 2] === 1) right[s] = v;
    }
  }
  return { left, right };
}

/** Largo del lado derecho del punto `s` (de la base al tope): el remate lo acorta. */
function rightEdge(m: PartMesh, s: number): number {
  const [end] = rimTriangles(m);
  let top = -1;
  let bottom = -1;
  let bestU = -1;
  for (let t = 0; t < end; t++) {
    if (m.faceStitch[t] !== s) continue;
    for (let k = 0; k < 3; k++) {
      const v = m.indices[t * 3 + k]!;
      const u = m.uvs[v * 2]!;
      if (m.uvs[v * 2 + 1] === 1 && u === 1) top = v;
      if (m.uvs[v * 2 + 1] === 0 && u >= bestU) {
        bestU = u;
        bottom = v;
      }
    }
  }
  return dist(pos(m, top), pos(m, bottom));
}

/**
 * Sin NaN; en el borde, ningún triángulo degenerado (área > 1e-6 w²) ni con el área invertida (el triángulo mira
 * hacia el mismo lado que la normal analítica del tubo, el promedio de las de sus tres vértices: con una sección de 6
 * lados, la normal de un vértice solo puede quedar casi perpendicular a una de sus caras).
 */
function assertRimClean(m: PartMesh, w: number, label: string): void {
  assert.ok(allFinite(m.positions) && allFinite(m.normals) && allFinite(m.uvs), `${label}: NaN o infinitos`);
  const [a, b] = rimTriangles(m);
  for (let t = a; t < b; t++) {
    const n = faceNormal(m, t);
    const area = Math.hypot(...n) / 2;
    assert.ok(area > 1e-6 * w * w, `${label}: triángulo ${t} del borde degenerado (área ${area})`);
    let d = 0;
    for (let k = 0; k < 3; k++) {
      const v = m.indices[t * 3 + k]!;
      d += n[0] * m.normals[v * 3]! + n[1] * m.normals[v * 3 + 1]! + n[2] * m.normals[v * 3 + 2]!;
    }
    assert.ok(d > 0, `${label}: el triángulo ${t} del borde mira hacia adentro`);
  }
}

/** Pieza redonda al azar que cuadra (espiral, unida o con cadeneta), un tubo abierto o un panel. */
function genPiece(r: Rng): { part: Part; metrics: ShapeMetrics } {
  const metrics = genMetrics(r);
  const roll = r.int(0, 3);
  if (roll === 0) return { part: readPart(`Parte: P\nInicio: cad ${r.int(3, 30) + 1}\nConstrucción: hileras\nLana: A\nH1-${r.int(1, 12)}: ${r.int(3, 30)} pb`), metrics };
  const b = r.int(3, 9);
  const m = r.int(1, 6);
  const text = roundPieceText("R", b, m, r.int(0, 8), { joined: r.bool(0.3), chain: r.bool(0.25) });
  // La mitad de las veces, un tubo abierto (sin las disminuciones del cierre), como una oreja o una pierna.
  const open = r.bool(0.5) ? text.split("\n").filter((l) => !l.includes("dism")).join("\n") : text;
  return { part: readPart(open), metrics };
}

describe("R2: el borde existe solo donde hay vuelta abierta", () => {
  it("documentos al azar con y sin limit: los triángulos del borde son de la última vuelta incluida (y, a media vuelta, de la anterior)", () => {
    forAll(
      "R2-borde-donde",
      (r) => ({ doc: genSavable(r), metrics: genMetrics(r), a: r.int(0, 40), b: r.int(0, 60), useLimit: r.bool(0.6) }),
      ({ doc, metrics, a, b, useLimit }) => {
        for (const part of doc.parts) {
          const profile = profileOf(part, metrics);
          const m = buildPartMesh(part, YARNS, profile, useLimit ? { limit: { roundsDone: a, stitchesDone: b } } : {});
          const rs = m.roundStart;
          const included = rs.length - 1;
          const [from, to] = rimTriangles(m);
          if (included === 0) {
            assert.equal(to - from, 0, "sin puntos, sin borde");
            continue;
          }
          const last = included - 1;
          const concrete = concreteRounds(part);
          const partial = rs[included]! - rs[last]! < (concrete[last]?.count.produced ?? 0);
          const lo = partial && last >= 1 ? rs[last - 1]! : rs[last]!;
          for (let t = from; t < to; t++) {
            const s = m.faceStitch[t]!;
            assert.ok(s >= lo && s < rs[included]!, `borde sobre el punto ${s}, fuera de la vuelta abierta [${lo}, ${rs[included]})`);
          }
          assertRimClean(m, metrics.stitchWidthCm, "aleatorio");
        }
      },
      150,
    );
  });

  it("piezas redondas, tubos abiertos y paneles al azar: cada punto de la última vuelta tiene su tramo de borde; sin degenerados ni área invertida", () => {
    forAll(
      "R2-borde-cubre",
      genPiece,
      ({ part, metrics }) => {
        const profile = profileOf(part, metrics);
        const m = buildPartMesh(part, YARNS, profile);
        const rs = m.roundStart;
        const R = rs.length - 1;
        const [from, to] = rimTriangles(m);
        const seen = new Set<number>();
        for (let t = from; t < to; t++) seen.add(m.faceStitch[t]!);
        // Sin borde solo en anillos muy chicos: la cara de adentro del tubo se daría vuelta (RIM_MIN_APOTHEM_RATIO).
        if (profile.kind === "revolution") {
          const n = rs[R]! - rs[R - 1]!;
          const r = profile.spiral && R >= 2 ? Math.min(profile.rings[R]!.radiusCm, profile.rings[R - 1]!.radiusCm) : profile.rings[R]!.radiusCm;
          const half = RIM_YARN_TO_STITCH_RATIO * metrics.stitchWidthCm;
          const small = n < 3 || r * Math.cos(Math.PI / n) < RIM_MIN_APOTHEM_RATIO * half || 2 * r * Math.sin(Math.PI / n) < RIM_MIN_CHORD_RATIO * half;
          if (small) {
            assert.equal(to - from, 0, "un anillo muy chico no lleva borde");
            return;
          }
        }
        for (let s = rs[R - 1]!; s < rs[R]!; s++) assert.ok(seen.has(s), `el punto ${s - rs[R - 1]! + 1} de la última vuelta no tiene borde`);
        assert.equal(seen.size, rs[R]! - rs[R - 1]!, "el borde no cubre otras vueltas");
        assertRimClean(m, metrics.stitchWidthCm, part.construction);
      },
      200,
    );
  });

  it("aumento de vértices medido: fixture A y B (cierre de 6 puntos) y un tubo abierto de 18", () => {
    const sizes = (part: Part) => {
      const m = buildPartMesh(part, YARNS, profileOf(part));
      const l = meshLayoutOf(m);
      return { stitches: l.stitchVertexCount, total: m.vertexCount, rim: m.vertexCount - l.stitchVertexCount };
    };
    const perStitch = RIM_SAMPLES_PER_STITCH * (RIM_SECTION_SEGMENTS + 1);
    const caps = 2 * (RIM_SECTION_SEGMENTS + 1);
    const a = sizes(fixtureAPart());
    const b = sizes(fixtureBPart());
    const tube = sizes(readPart(roundPieceText("T", 6, 3, 10).split("\n").filter((l) => !l.includes("dism")).join("\n")));
    assert.equal(a.rim, 6 * perStitch + caps);
    assert.equal(b.rim, 6 * perStitch + caps);
    assert.equal(tube.rim, 18 * perStitch + caps);
    assert.ok(a.rim / a.stitches < 0.03, `fixture A: +${((100 * a.rim) / a.stitches).toFixed(2)} %`);
  });

  it("vueltas unidas completas: el borde es un tubo cerrado (sin tapas); en espiral, con tapas", () => {
    const perStitch = RIM_SAMPLES_PER_STITCH * (RIM_SECTION_SEGMENTS + 1);
    const text = roundPieceText("U", 6, 4, 3).split("\n").filter((l) => !l.includes("dism")).join("\n");
    const joined = readPart(text.replace("Construcción: espiral", "Construcción: cerrada"));
    const spiral = readPart(text);
    const mj = buildPartMesh(joined, YARNS, profileOf(joined));
    const ms = buildPartMesh(spiral, YARNS, profileOf(spiral));
    assert.equal(mj.vertexCount - meshLayoutOf(mj).stitchVertexCount, 24 * perStitch);
    assert.equal(ms.vertexCount - meshLayoutOf(ms).stitchVertexCount, 24 * perStitch + 2 * (RIM_SECTION_SEGMENTS + 1));
    // El tubo cerrado no tiene grieta: la sección del final del último punto coincide con la del inicio del primero.
    const [from] = rimTriangles(mj);
    const firstRim = Math.min(...[...mj.indices.subarray(from * 3)]);
    const lastSection = mj.vertexCount - (RIM_SECTION_SEGMENTS + 1);
    for (let k = 0; k <= RIM_SECTION_SEGMENTS; k++) assert.ok(dist(pos(mj, firstRim + k), pos(mj, lastSection + k)) < 1e-5, "el tubo cierra sin grieta");
  });

  it("panel: borde en la fila de arriba, sin borde en los costados ni en la base", () => {
    const part = readPart("Parte: P\nInicio: cad 11\nConstrucción: hileras\nLana: A\nH1-6: 10 pb (10)");
    const p = profileOf(part);
    assert.ok(p.kind === "panel");
    const m = buildPartMesh(part, YARNS, p);
    const [from, to] = rimTriangles(m);
    assert.ok(to > from);
    const d = RIM_YARN_TO_STITCH_RATIO * METRICS.stitchWidthCm;
    const top = p.rows.at(-1)!.yCm;
    for (let t = from; t < to; t++) {
      for (let k = 0; k < 3; k++) {
        const q = pos(m, m.indices[t * 3 + k]!);
        assert.ok(Math.abs(q[2] - top) <= d / 2 + 1e-6, "el borde está en la fila de arriba");
        assert.ok(Math.abs(q[0]) <= p.maxWidthCm / 2 + 1e-6, "no sale por los costados");
        assert.ok(Math.abs(q[1]) <= d + 1e-6, "grosor 2d centrado en la tela");
      }
    }
  });

  it("partes vacías o sin vueltas: sin borde", () => {
    const empty: Part = { id: "v", name: "Vacía", construction: "spiral", start: { type: "magic_ring" }, startYarn: "A", rounds: [] };
    const m = buildPartMesh(empty, YARNS, profileOf(empty));
    assert.equal(m.vertexCount, 0);
    assert.equal(m.indexCount, 0);
    const none = buildPartMesh(fixtureAPart(), YARNS, profileOf(fixtureAPart()), { limit: { roundsDone: 0, stitchesDone: 0 } });
    assert.equal(none.vertexCount, 0);
  });
});

describe("R2: remate", () => {
  /** Separación en la costura de la última vuelta: tope derecho del último punto frente al tope izquierdo del primero. */
  function seam(m: PartMesh, c: number): number {
    const { left, right } = topsOf(m);
    return dist(pos(m, right[m.roundStart[c + 1]! - 1]!), pos(m, left[m.roundStart[c]!]!));
  }

  it("pieza en espiral completa: remate invisible, sin escalón (≤ la costura del supuesto); con limit, escalón del alto de la vuelta", () => {
    forAll(
      "R2-remate",
      (r) => {
        const b = r.int(4, 9);
        const text = roundPieceText("R", b, r.int(2, 6), r.int(0, 6), { chain: r.bool(0.25) });
        return { part: readPart(r.bool(0.5) ? text.split("\n").filter((l) => !l.includes("dism")).join("\n") : text), metrics: genMetrics(r) };
      },
      ({ part, metrics }) => {
        const profile = profileOf(part, metrics);
        assert.ok(profile.kind === "revolution" && profile.spiral);
        const full = buildPartMesh(part, YARNS, profile);
        const R = full.roundStart.length - 1;
        const h = profile.rings[R]!.heightCm;
        const n = profile.rings[R]!.stitches;
        const step = Math.hypot(h, profile.rings[R]!.radiusCm - profile.rings[R - 1]!.radiusCm);
        // Sin escalón: la costura queda en la parte del supuesto (más el error de Float32).
        assert.ok(seam(full, R - 1) <= INVISIBLE_FINISH_SEAM_RATIO * step + 1e-5, `costura ${seam(full, R - 1)} frente a ${step}`);
        // Solo bajan los últimos puntos.
        const k = Math.min(INVISIBLE_FINISH_STITCHES, Math.floor(n / 3));
        assert.equal(meshLayoutOf(full).finishFrom, full.roundStart[R - 1]! + n - k);
        // Ningún triángulo degenerado en los puntos rematados, tampoco en el último, que casi se aplasta. (En el resto de
        // la vuelta, un perfil plano que crece y decrece de golpe ya podía plegar la hélice antes de R2: limitación conocida.)
        const w = metrics.stitchWidthCm;
        for (let t = 0; t < meshLayoutOf(full).stitchIndexCount / 3; t++) {
          if (full.faceStitch[t]! < meshLayoutOf(full).finishFrom) continue;
          const area = Math.hypot(...faceNormal(full, t)) / 2;
          assert.ok(area > 1e-6 * w * w, `triángulo degenerado en la última vuelta (área ${area})`);
        }
        assertRimClean(full, w, "rematada");
        // Con limit en la penúltima vuelta: se conserva el escalón del alto de la vuelta.
        const prev = buildPartMesh(part, YARNS, profile, { limit: { roundsDone: R - 1, stitchesDone: 0 } });
        const hp = profile.rings[R - 1]!.heightCm;
        if (R - 1 >= 2) assert.ok(seam(prev, R - 2) >= 0.9 * hp, `escalón ${seam(prev, R - 2)} frente a ${hp}`);
        // Con limit a un punto del final: sin remate (el último tope incluido sigue la hélice, más alto que en la completa).
        const cut = buildPartMesh(part, YARNS, profile, { limit: { roundsDone: R - 1, stitchesDone: n - 1 } });
        assert.equal(meshLayoutOf(cut).finishFrom, cut.roundStart.at(-1));
        const s = full.roundStart[R - 1]! + n - 2;
        if (k >= 2) assert.ok(rightEdge(cut, s) > rightEdge(full, s) + 1e-6, "con limit no se baja el borde");
        assertRimClean(cut, w, "con limit");
      },
      200,
    );
  });

  it("vueltas unidas y paneles: sin remate (no hay escalón)", () => {
    const joined = readPart(roundPieceText("U", 6, 4, 3, { joined: true }));
    assert.equal(meshLayoutOf(buildPartMesh(joined, YARNS, profileOf(joined))).finishFrom, buildPartMesh(joined, YARNS, profileOf(joined)).roundStart.at(-1));
    const panel = readPart("Parte: P\nInicio: cad 11\nConstrucción: hileras\nLana: A\nH1-6: 10 pb (10)");
    const mp = buildPartMesh(panel, YARNS, profileOf(panel));
    assert.equal(meshLayoutOf(mp).finishFrom, mp.roundStart.at(-1));
  });

  it("el remate no cambia conteos ni el perfil: mismos puntos, mismos triángulos, solo bajan los topes de los últimos puntos", () => {
    const part = fixtureAPart();
    const profile = profileOf(part);
    const full = buildPartMesh(part, YARNS, profile);
    const cut = buildPartMesh(part, YARNS, profile, { limit: { roundsDone: 38, stitchesDone: 5 } });
    assert.equal(full.roundStart.at(-1), 1800);
    assert.equal(meshLayoutOf(full).finishFrom, 1798, "los 2 últimos puntos del cierre de 6");
    assert.ok(rightEdge(full, 1798) < rightEdge(cut, 1798), "el punto 5 de la V39 se acorta con el remate");
    assert.ok(Math.abs(rightEdge(full, 1797) - rightEdge(cut, 1797)) < 1e-6, "el punto 4 no cambia");
    assert.ok(rightEdge(full, 1799) > 0, "el último punto no se aplasta del todo");
  });

  it("surfaceFrame con { mesh } cae sobre el borde superior de un punto rematado", () => {
    for (const part of [fixtureAPart(), fixtureBPart()]) {
      const profile = profileOf(part);
      assert.ok(profile.kind === "revolution");
      const mesh = buildPartMesh(part, YARNS, profile);
      const R = profile.rings.length - 1;
      const n = profile.rings[R]!.stitches;
      const { left, right } = topsOf(mesh);
      for (const k of [n - 1, n - 2]) {
        const f = surfaceFrame(profile, profile.rings[R]!.round, k, { mesh });
        const s = mesh.roundStart[R - 1]! + k;
        const a = pos(mesh, left[s]!);
        const b = pos(mesh, right[s]!);
        const mid: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
        let d = Math.abs(Math.atan2(mid[1], mid[0]) - Math.atan2(f.position[1], f.position[0]));
        if (d > Math.PI) d = 2 * Math.PI - d;
        assert.ok(d < 1e-4, `ángulo del ancla en el punto rematado ${k + 1}`);
        assert.ok(Math.abs(f.position[2] - mid[2]) < 0.5 * profile.rings[R]!.heightCm, "a la altura del tope rematado");
      }
    }
  });
});

describe("R2: color, faceStitch, reuse y resaltado", () => {
  it("el borde lleva la lana y la hebra de su punto, y colorizePartMesh lo recolorea (rango que incluye el borde)", () => {
    const part = readPart(roundPieceText("P", 6, 3, 3).split("\n").filter((l) => !l.includes("dism")).join("\n"));
    const profile = profileOf(part);
    const m = buildPartMesh(part, YARNS, profile);
    const [from, to] = rimTriangles(m);
    for (let t = from; t < to; t++) for (let k = 0; k < 3; k++) assert.equal(m.yarn[m.indices[t * 3 + k]!], 0);
    const recolored: Part = structuredClone(part);
    const last = recolored.rounds.at(-1)!;
    last.items = [{ type: "color", yarn: "C" }, ...last.items];
    const range = colorizePartMesh(m, recolored, YARNS);
    assert.equal(range.to, m.vertexCount, "el rango llega al final del borde");
    for (let t = from; t < to; t++) for (let k = 0; k < 3; k++) assert.equal(m.yarn[m.indices[t * 3 + k]!], 2);
    assertMeshEqual(m, buildPartMesh(recolored, YARNS, profile));
    // Cambiar solo una vuelta del medio no toca el borde: el rango termina antes.
    const m2 = buildPartMesh(part, YARNS, profile);
    const mid: Part = structuredClone(part);
    mid.rounds[1]!.items = [{ type: "color", yarn: "B" }, ...mid.rounds[1]!.items, { type: "color", yarn: "A" }];
    const r2 = colorizePartMesh(m2, mid, YARNS);
    assert.ok(r2.to <= meshLayoutOf(m2).stitchVertexCount, "el rango no incluye el borde si su lana no cambia");
  });

  it("reuse no arrastra el borde ni el remate viejos: agregar una vuelta a una pieza rematada", () => {
    const part = readPart(roundPieceText("P", 6, 3, 3).split("\n").filter((l) => !l.includes("dism")).join("\n"));
    const old = buildPartMesh(part, YARNS, profileOf(part));
    const grown: Part = structuredClone(part);
    const lastRound = grown.rounds.at(-1)!;
    const n = (lastRound.through ?? lastRound.number) + 1;
    grown.rounds.push({ number: n, items: [{ type: "stitch", stitch: "sc", count: 18 }], expected: 18 });
    const p = profileOf(grown);
    const scratch = buildPartMesh(grown, YARNS, p);
    const reused = buildPartMesh(grown, YARNS, p, { reuse: { mesh: old, fromRound: 1e9 } });
    assertMeshEqual(reused, scratch);
    const R = old.roundStart.length - 1;
    assert.ok(reusedRoundsOf(reused) > 0 && reusedRoundsOf(reused) < R, `copia ${reusedRoundsOf(reused)} vueltas, sin la rematada (${R})`);
    // Y al revés: quitar la vuelta agregada vuelve a rematar la anterior.
    const back = buildPartMesh(part, YARNS, profileOf(part), { reuse: { mesh: scratch, fromRound: 1e9 } });
    assertMeshEqual(back, old);
  });

  it("con limit a media vuelta, el resaltado de cada vuelta cubre sus puntos y su borde, y nunca toca otra vuelta", () => {
    forAll(
      "R2-resaltado",
      (r) => ({ ...genPiece(r), cut: r.next() }),
      ({ part, metrics, cut }) => {
        const profile = profileOf(part, metrics);
        const full = buildPartMesh(part, YARNS, profile);
        const R = full.roundStart.length - 1;
        const n = full.roundStart[R]! - full.roundStart[R - 1]!;
        const m = buildPartMesh(part, YARNS, profile, { limit: { roundsDone: R - 1, stitchesDone: Math.max(1, Math.floor(cut * n)) } });
        const rs = m.roundStart;
        const inc = rs.length - 1;
        for (let c = Math.max(0, inc - 2); c < inc; c++) {
          const { from, to } = vertexRangeOfStitches(m, rs[c]!, rs[c + 1]!);
          for (let t = 0; t < m.indexCount / 3; t++) {
            const inside = [0, 1, 2].every((k) => m.indices[t * 3 + k]! >= from && m.indices[t * 3 + k]! < to);
            const own = m.faceStitch[t]! >= rs[c]! && m.faceStitch[t]! < rs[c + 1]!;
            if (inside) assert.ok(own, `el resaltado de la vuelta ${c} toca el triángulo ${t} de otra vuelta`);
            if (own && t < meshLayoutOf(m).stitchIndexCount / 3) assert.ok(inside, `el resaltado de la vuelta ${c} no cubre su triángulo ${t}`);
            if (own && c === inc - 1) assert.ok(inside, "la vuelta a medias se resalta con su borde");
          }
        }
      },
      120,
    );
  });
});

/*
 * QA de R2 (revisión dirigida): `limit` a media vuelta conserva el escalón en todos los puntos vivos y el borde
 * sigue la hélice hasta el último; `reuse` desde una malla armada con `limit` (el modo tejiendo avanza punto a punto)
 * no arrastra el borde ni el tramo abierto de la vuelta anterior.
 */
describe("QA R2: escalón con limit a media vuelta y reuse desde mallas con limit", () => {
  it("tubo en espiral con limit a media vuelta: sin remate, escalón ≈ alto de la vuelta en cada punto vivo y borde hasta el último", () => {
    forAll(
      "QA-R2-escalon",
      (r) => ({ b: r.int(5, 9), m: r.int(2, 5), plateau: r.int(2, 6), cut: r.next(), metrics: r.bool(0.5) ? METRICS : genMetrics(r) }),
      ({ b, m, plateau, cut, metrics }) => {
        const part = readPart(roundPieceText("T", b, m, plateau).split("\n").filter((l) => !l.includes("dism")).join("\n"));
        const profile = profileOf(part, metrics);
        assert.ok(profile.kind === "revolution" && profile.spiral);
        const full = buildPartMesh(part, YARNS, profile);
        const R = full.roundStart.length - 1;
        const n = full.roundStart[R]! - full.roundStart[R - 1]!;
        assert.equal(n, full.roundStart[R - 1]! - full.roundStart[R - 2]!, "las dos últimas vueltas son de la meseta");
        const live = 1 + Math.floor(cut * (n - 1)); // 1 a n − 1 puntos de la última vuelta
        const lim = buildPartMesh(part, YARNS, profile, { limit: { roundsDone: R - 1, stitchesDone: live } });
        const L = meshLayoutOf(lim);
        const end = lim.roundStart.at(-1)!;
        assert.equal(end, full.roundStart[R - 1]! + live);
        assert.equal(L.finishFrom, end, "con limit a media vuelta no hay remate");
        assertRimClean(lim, metrics.stitchWidthCm, "limit a media vuelta");
        const { right } = topsOf(lim);
        // Escalón: el tope de cada punto vivo queda a una vuelta del tope del punto de abajo (misma posición en la vuelta
        // anterior). La vuelta avanza por el meridiano del perfil: hacia arriba en un tubo, hacia afuera en un disco plano.
        const rings = profile.rings;
        const ringStep = (j: number) => Math.hypot(rings[j]!.radiusCm - rings[j - 1]!.radiusCm, rings[j]!.zCm - rings[j - 1]!.zCm);
        const step = Math.min(ringStep(R), ringStep(R - 1));
        for (let s = full.roundStart[R - 1]!; s < end; s++) {
          const gap = dist(pos(lim, right[s]!), pos(lim, right[s - n]!));
          assert.ok(gap >= 0.5 * step, `punto ${s}: escalón ${gap} frente a una vuelta (${step})`);
        }
        // Regla de `buildPartMesh` (R2-3): un anillo demasiado chico o una vuelta muy fruncida (cuerda de un punto menor
        // que el semigrosor del tubo) no lleva borde. Vale para la última vuelta igual que para la anterior: con
        // SEED=100047 (meseta de 45 puntos de 0,83 cm en un anillo de unos 2 cm, `strain` ≈ 3) la cuerda es 0,28 y el
        // semigrosor 0,29, y la propiedad exigía borde igual (error de la prueba, no de la malla).
        const half = RIM_YARN_TO_STITCH_RATIO * metrics.stitchWidthCm;
        const tooSmall = (r: number) => r * Math.cos(Math.PI / n) < RIM_MIN_APOTHEM_RATIO * half || 2 * r * Math.sin(Math.PI / n) < RIM_MIN_CHORD_RATIO * half;
        const [from, to] = rimTriangles(lim);
        if (tooSmall(Math.min(rings[R]!.radiusCm, rings[R - 1]!.radiusCm))) {
          assert.equal(to, from, "una vuelta muy fruncida o un anillo muy chico no lleva borde");
          assert.equal(meshLayoutOf(full).stitchVertexCount, full.vertexCount, "tampoco en la pieza completa");
          return;
        }
        // El borde cubre cada punto vivo y, de la vuelta anterior, lo que sigue abierto; y sube hasta el tope del último.
        assert.ok(to > from, "hay borde");
        const seen = new Set<number>();
        let nearLast = Infinity;
        const lastTop = pos(lim, right[end - 1]!);
        for (let t = from; t < to; t++) {
          const s = lim.faceStitch[t]!;
          seen.add(s);
          if (s === end - 1) for (let k = 0; k < 3; k++) nearLast = Math.min(nearLast, dist(pos(lim, lim.indices[t * 3 + k]!), lastTop));
        }
        for (let s = full.roundStart[R - 1]!; s < end; s++) assert.ok(seen.has(s), `el punto vivo ${s} no tiene borde`);
        const open = [...seen].filter((s) => s < full.roundStart[R - 1]!);
        assert.ok(open.every((s) => s >= full.roundStart[R - 2]! + live - 1), "el tramo abierto es el de la vuelta anterior, después del punto vivo");
        // La vuelta anterior lleva su tramo abierto salvo que su anillo sea demasiado chico o fruncido para el tubo
        // (la misma regla que "cada punto de la última vuelta tiene su tramo de borde").
        if (!tooSmall(Math.min(rings[R - 1]!.radiusCm, rings[R - 2]!.radiusCm))) {
          assert.ok(open.length > 0, "la vuelta anterior lleva su tramo abierto");
          assert.ok(open.includes(full.roundStart[R - 1]! - 1), "el tramo abierto llega al final de la vuelta anterior");
        }
        // El tubo (grosor 2d, alto d) envuelve el tope del último punto vivo: sigue la hélice hasta ahí.
        const d = RIM_YARN_TO_STITCH_RATIO * metrics.stitchWidthCm;
        assert.ok(nearLast <= 1.5 * d, `el borde del último punto vivo queda a ${nearLast} de su tope (d = ${d})`);
      },
      150,
    );
  });

  it("reuse desde una malla con limit (a media vuelta) es igual a armar desde cero, con otro limit o completa", () => {
    forAll(
      "QA-R2-reuse-limit",
      (r) => ({ doc: genSavable(r), metrics: genMetrics(r), l1: { roundsDone: r.int(0, 30), stitchesDone: r.int(0, 40) }, l2: r.bool(0.3) ? null : { roundsDone: r.int(0, 30), stitchesDone: r.int(0, 40) } }),
      ({ doc, metrics, l1, l2 }) => {
        for (const part of doc.parts) {
          const profile = profileOf(part, metrics);
          const old = buildPartMesh(part, YARNS, profile, { limit: l1 });
          const opts = l2 ? { limit: l2 } : {};
          const scratch = buildPartMesh(part, YARNS, profile, opts);
          assertMeshEqual(buildPartMesh(part, YARNS, profile, { ...opts, reuse: { mesh: old, fromRound: 1e9 } }), scratch, "reuse desde limit");
          // Y al revés: desde la completa (rematada) hacia la que tiene limit.
          assertMeshEqual(buildPartMesh(part, YARNS, profile, { limit: l1, reuse: { mesh: scratch, fromRound: 1e9 } }), buildPartMesh(part, YARNS, profile, { limit: l1 }), "reuse hacia limit");
        }
      },
      120,
    );
  });

  it("modo tejiendo: avanzar punto a punto con reuse por la última vuelta del fixture B da la misma malla que desde cero", () => {
    const part = fixtureBPart();
    const profile = profileOf(part);
    const full = buildPartMesh(part, YARNS, profile);
    const R = full.roundStart.length - 1;
    const n = full.roundStart[R]! - full.roundStart[R - 1]!;
    let prev = buildPartMesh(part, YARNS, profile, { limit: { roundsDone: R - 1, stitchesDone: 0 } });
    for (let k = 1; k <= n; k++) {
      const limit = { roundsDone: R - 1, stitchesDone: k };
      const next = buildPartMesh(part, YARNS, profile, { limit, reuse: { mesh: prev, fromRound: 1e9 } });
      assertMeshEqual(next, buildPartMesh(part, YARNS, profile, { limit }), `punto ${k} de ${n}`);
      prev = next;
    }
    // El último paso es la pieza completa, con el remate.
    assertMeshEqual(prev, full, "al terminar, la malla es la completa");
  });
});
