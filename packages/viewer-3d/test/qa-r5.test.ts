/**
 * QA de R5 (relleno estimado y asimetría, ADR 0015): casos borde de la elegibilidad, determinismo entre corridas y entre
 * órdenes de partes, G7 y G12 con ediciones de forma sobre piezas asimétricas, barrido de validez de la malla inflada
 * (caras invertidas, NaN, degenerados, borde de R2), anclas sobre piezas al azar, `bounds`, asimetría (repartidos = 0,
 * agrupados, causalidad por truncado) y peores casos de rendimiento.
 *
 *   SEED=42 node --test test/qa-r5.test.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import { concreteRounds, type Item, type Part, type PartProfile, type ShapeMetrics, type StitchCode } from "@loopitalab/pattern-core";
import { ASYM_MAX_STEP_RATIO, buildPartMesh, buildScene, stuffingEligibility, surfaceFrame, type PartMesh } from "../src/index.ts";
import { revolutionGeometry } from "../src/geometry.ts";
import { inflateRings } from "../src/inflate.ts";
import { meshLayoutOf, reusedRoundsOf } from "../src/mesh.ts";
import { rimSectionCrossings, rimWorstCos } from "./support/rim.ts";
import { METRICS, allFinite, assertMeshEqual, assertMeshPrefix, drawnCenter, fixtureAPart, fixtureBPart, forAll, genMetrics, profileOf, readPart, referenceScene, rng, roundPieceText, withYarns, type Rng } from "./support/fixtures.ts";
import { flippedFraction, genPiece, qaFingerprints, sphereText } from "./support/qa-r5.ts";
import { sideSnoutText } from "./support/fixtures.ts";

const YARNS = ["A", "B", "C"];
const meshOf = (part: Part, profile: PartProfile, opts: Parameters<typeof buildPartMesh>[3] = {}): PartMesh => buildPartMesh(part, YARNS, profile, opts);
const text = (lines: string[]) => lines.join("\n");
const head = (b = 6, opts: { joined?: boolean; chain?: boolean } = {}) => ["Parte: P", opts.chain ? `Inicio: cad ${b}` : "Inicio: AM", `Construcción: ${opts.joined ? "cerrada" : "espiral"}`, "Lana: A", `V1: ${b} pb${opts.chain ? "" : " en AM"} (${b})`];

const fingerprint = (m: PartMesh): string => {
  const h = createHash("sha256");
  for (const k of ["positions", "normals", "indices"] as const) h.update(Buffer.from(m[k].buffer, m[k].byteOffset, m[k].byteLength));
  if (m.shape) for (const k of ["r", "z", "cx", "cy"] as const) h.update(Buffer.from(m.shape[k].buffer, m.shape[k].byteOffset, m.shape[k].byteLength));
  return h.digest("hex").slice(0, 16);
};

function degenerateCount(m: PartMesh, eps: number): number {
  let k = 0;
  for (let t = 0; t < m.indexCount / 3; t++) {
    const P = [0, 1, 2].map((q) => m.indices[t * 3 + q]!).map((v) => [m.positions[v * 3]!, m.positions[v * 3 + 1]!, m.positions[v * 3 + 2]!]) as [number[], number[], number[]];
    const u = [P[1][0]! - P[0][0]!, P[1][1]! - P[0][1]!, P[1][2]! - P[0][2]!];
    const w = [P[2][0]! - P[0][0]!, P[2][1]! - P[0][1]!, P[2][2]! - P[0][2]!];
    if (Math.hypot(u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!) / 2 < eps) k++;
  }
  return k;
}

function topsOf(m: PartMesh): { left: Int32Array; right: Int32Array } {
  const total = m.roundStart[m.roundStart.length - 1]!;
  const left = new Int32Array(total).fill(-1);
  const right = new Int32Array(total).fill(-1);
  for (let t = 0; t < meshLayoutOf(m).stitchIndexCount / 3; t++) {
    const s = m.faceStitch[t]!;
    if (s >= total) continue;
    for (let k = 0; k < 3; k++) {
      const v = m.indices[t * 3 + k]!;
      if (m.uvs[v * 2 + 1] !== 1) continue;
      if (m.uvs[v * 2] === 0) left[s] = v;
      else if (m.uvs[v * 2] === 1) right[s] = v;
    }
  }
  return { left, right };
}

const maxOffset = (m: PartMesh): number => {
  const sh = m.shape!;
  let o = 0;
  for (let j = 0; j < sh.cx.length; j++) o = Math.max(o, Math.hypot(sh.cx[j]!, sh.cy[j]!));
  return o;
};

// ------------------------------------------------------------------ determinismo

describe("QA R5: determinismo bit a bit", () => {
  it("entre corridas: un proceso de Node aparte da las mismas huellas (posiciones, normales, índices y forma)", () => {
    const here = qaFingerprints();
    const script = fileURLToPath(new URL("./support/qa-r5.ts", import.meta.url));
    const out = execFileSync(process.execPath, [script], { encoding: "utf8" });
    assert.deepEqual(JSON.parse(out), here);
    assert.ok(Object.keys(here).length >= 12);
  });

  it("entre órdenes de partes y entre caché fría y caliente: cada parte da los mismos bits y el mismo estado", () => {
    const base = referenceScene();
    base.parts.push({ ...fixtureBPart(), id: "esfera" }, { ...readPart(sphereText(true), "agrupada") });
    const ref = buildScene({ pattern: base, metrics: () => METRICS, stuffing: { mode: "auto" } });
    const byId = new Map(ref.instances.map((i) => [`${i.partId}#${i.copy}`, i]));
    const states = new Map(ref.stuffing.map((s) => [s.partId, s.state]));
    const r = rng(Number(process.env.SEED ?? 20261103));
    for (let k = 0; k < 6; k++) {
      const parts = [...base.parts];
      for (let i = parts.length - 1; i > 0; i--) {
        const j = r.int(0, i);
        [parts[i], parts[j]] = [parts[j]!, parts[i]!];
      }
      const shuffled = { ...base, parts };
      // Caché caliente: primero "off", después "auto" con esa caché.
      const warm = buildScene({ pattern: shuffled, metrics: () => METRICS, previous: buildScene({ pattern: shuffled, metrics: () => METRICS }).cache, stuffing: { mode: "auto" } });
      for (const s of [buildScene({ pattern: shuffled, metrics: () => METRICS, stuffing: { mode: "auto" } }), warm]) {
        assert.deepEqual(s.stuffing.map((x) => x.partId), parts.map((p) => p.id), "en el orden de parts");
        for (const x of s.stuffing) assert.equal(x.state, states.get(x.partId), x.partId);
        for (const i of s.instances) assertMeshEqual(i.mesh, byId.get(`${i.partId}#${i.copy}`)!.mesh, i.partId);
      }
    }
  });

  it("inflateRings no depende del contenido previo de la memoria ni del objeto geometría (dos geometrías iguales)", () => {
    for (const part of [fixtureAPart(), fixtureBPart(), readPart(sphereText(true))]) {
      const profile = profileOf(part) as Extract<PartProfile, { kind: "revolution" }>;
      const a = inflateRings(revolutionGeometry(profile), { stitchWidthCm: METRICS.stitchWidthCm, hinge: new Uint8Array(profile.rings.length) })!;
      void inflateRings(revolutionGeometry(profileOf(readPart(roundPieceText("x", 6, 9, 30))) as Extract<PartProfile, { kind: "revolution" }>), { stitchWidthCm: 0.7, hinge: new Uint8Array(60) });
      const b = inflateRings(revolutionGeometry(structuredClone(profile)), { stitchWidthCm: METRICS.stitchWidthCm, hinge: new Uint8Array(profile.rings.length) })!;
      assert.ok(Buffer.from(a.r.buffer).equals(Buffer.from(b.r.buffer)) && Buffer.from(a.z.buffer).equals(Buffer.from(b.z.buffer)) && Buffer.from(a.stretch.buffer).equals(Buffer.from(b.stretch.buffer)));
    }
  });
});

// ------------------------------------------------------------------ elegibilidad

describe("QA R5: elegibilidad, casos borde", () => {
  const of = (part: Part, limit?: { roundsDone: number; stitchesDone: number }) => stuffingEligibility(part, profileOf(part), limit ? { limit } : {});
  const closed = (lines: string[]) => readPart(text([...lines, "V3: [pb, aum] x6 (18)", "V4: 18 pb (18)", "V5: [pb, dism] x6 (12)", "V6: dism x6 (6)"]));

  it("inicio en cadeneta (espiral y unida), V1 de 7, V1 de 6, última vuelta de 7, de 6 y de 3", () => {
    assert.equal(of(readPart(text([...head(6, { chain: true }), "V2: aum x6 (12)", "V3: dism x6 (6)"]))), "chain-start");
    assert.equal(of(readPart(text([...head(6, { chain: true, joined: true }), "V2: aum x6 (12)", "V3: dism x6 (6)"]))), "chain-start");
    assert.equal(of(readPart(text([...head(7), "V2: aum x7 (14)", "V3: dism x7 (7)"]))), "open-start", "V1 de 7");
    assert.equal(of(readPart(text([...head(6), "V2: aum x6 (12)", "V3: dism x6 (6)"]))), "eligible");
    assert.equal(of(readPart(text([...head(6), "V2: aum x6 (12)", "V3: 12 pb (12)", "V4: [pb 2, dism] x3 (9)", "V5: pb 5, dism x2 (7)"]))), "open-end", "termina en 7");
    assert.equal(of(readPart(text([...head(6), "V2: aum x6 (12)", "V3: 12 pb (12)", "V4: dism x6 (6)"]))), "eligible", "termina en 6");
    assert.equal(of(readPart(text([...head(6), "V2: aum x6 (12)", "V3: dism x6 (6)", "V4: dism x3 (3)"]))), "eligible", "termina en 3");
    // La última vuelta tiene que disminuir: 6 → 6 al final no cierra.
    assert.equal(of(readPart(text([...head(6), "V2: aum x6 (12)", "V3: dism x6 (6)", "V4: 6 pb (6)"]))), "open-end");
    // Una sola vuelta.
    assert.equal(of(readPart(text(head(6)))), "open-end");
  });

  it("vueltas unidas y espiral son elegibles por igual, y las dos se inflan", () => {
    for (const joined of [false, true]) {
      const part = closed(head(6, { joined }).concat("V2: aum x6 (12)"));
      assert.equal(of(part), "eligible");
      assert.equal(meshOf(part, profileOf(part), { stuffing: "auto" }).shape!.stuffing, "inflated", joined ? "unida" : "espiral");
    }
  });

  it("hileras (también con anillo mágico declarado), parte vacía y parte sin vueltas concretas", () => {
    assert.equal(of(readPart("Parte: P\nInicio: cad 21\nConstrucción: hileras\nLana: A\nH1-4: 20 pb (20)")), "panel");
    const empty: Part = { ...fixtureAPart(), rounds: [] };
    assert.equal(of(empty), "open-start");
    const m = meshOf(empty, profileOf(empty), { stuffing: "auto" });
    assert.equal(m.shape!.stuffing, "open-start");
    assert.equal(m.vertexCount, 0);
    const s = buildScene({ pattern: withYarns([empty]), metrics: () => METRICS, stuffing: { mode: "auto" } });
    assert.deepEqual(s.stuffing, [{ partId: "cuerpo", state: "open-start" }]);
  });

  it("desajuste en la V2, en el medio y solo en la última vuelta", () => {
    const base = text([...head(6), "V2: aum x6 (12)", "V3: [pb, aum] x6 (18)", "V4: 18 pb (18)", "V5: [pb, dism] x6 (12)", "V6: dism x6 (6)"]);
    for (const k of [1, 3, 5]) {
      const p = readPart(base);
      p.rounds[k] = { ...p.rounds[k]!, items: [{ type: "stitch", stitch: "sc", count: 5 }, ...p.rounds[k]!.items] };
      assert.equal(of(p), "mismatch", `vuelta ${k + 1}`);
      assert.equal(meshOf(p, profileOf(p), { stuffing: "auto" }).shape!.stuffing, "mismatch");
    }
  });

  it("limit en la última vuelta exacta, a medias, más allá del final, negativo, NaN, fraccionario e Infinity: coincide con lo que dibuja la malla", () => {
    const part = closed(head(6).concat("V2: aum x6 (12)"));
    const R = concreteRounds(part).length;
    const last = concreteRounds(part).at(-1)!.count.produced;
    const fullV = meshLayoutOf(meshOf(part, profileOf(part))).stitchVertexCount;
    const cases: Array<[number, number, string]> = [
      [R, 0, "eligible"],
      [R - 1, last, "eligible"],
      [R - 1, last - 1, "incomplete"],
      [R - 1, 0, "incomplete"],
      [R + 10, 999, "eligible"],
      [-3, 0, "incomplete"],
      [NaN, NaN, "incomplete"],
      [R - 1, last - 0.5, "incomplete"],
      [R - 0.5, 0, "incomplete"],
      [Infinity, 0, "incomplete"],
    ];
    for (const [roundsDone, stitchesDone, want] of cases) {
      const limit = { roundsDone, stitchesDone };
      assert.equal(of(part, limit), want, JSON.stringify(limit));
      const m = meshOf(part, profileOf(part), { limit, stuffing: "auto" });
      // Independiente de la regla: la malla con limit tiene todos los vértices de los puntos si y solo si es elegible.
      assert.equal(meshLayoutOf(m).stitchVertexCount === fullV, want === "eligible", `malla ${JSON.stringify(limit)}`);
      assert.equal(m.shape!.stuffing, want === "eligible" ? "inflated" : "incomplete");
    }
  });

  it("parte con copias: todas comparten la malla inflada; offParts las apaga juntas; un id desconocido en offParts no cambia nada", () => {
    const ear: Part = { ...closed(head(6).concat("V2: aum x6 (12)")), id: "oreja", copies: 3 };
    const p = withYarns([fixtureAPart(), ear]);
    const s = buildScene({ pattern: p, metrics: () => METRICS, stuffing: { mode: "auto" } });
    const ears = s.instances.filter((i) => i.partId === "oreja");
    assert.equal(ears.length, 3);
    assert.ok(ears.every((i) => i.mesh === ears[0]!.mesh && i.mesh.shape!.stuffing === "inflated"));
    assert.deepEqual(s.stuffing, [
      { partId: "cuerpo", state: "inflated" },
      { partId: "oreja", state: "inflated" },
    ]);
    const off = buildScene({ pattern: p, metrics: () => METRICS, previous: s.cache, stuffing: { mode: "auto", offParts: ["oreja", "no-existe"] } });
    assert.ok(off.instances.filter((i) => i.partId === "oreja").every((i) => i.mesh.shape!.stuffing === "off"));
    assert.deepEqual(off.updates.map((u) => [u.partId, u.kind]), [["cuerpo", "kept"], ["oreja", "built"]]);
  });

  it("piezas al azar: la regla es la misma en stuffingEligibility, en la malla y en la escena", () => {
    forAll("QA R5 regla", (r) => ({ part: genPiece(r), metrics: genMetrics(r) }), ({ part, metrics }) => {
      const profile = profileOf(part, metrics);
      const e = stuffingEligibility(part, profile);
      const m = meshOf(part, profile, { stuffing: "auto" });
      const s = buildScene({ pattern: withYarns([part]), metrics: () => metrics, stuffing: { mode: "auto" } });
      const st = m.shape!.stuffing;
      assert.equal(e === "eligible", st === "inflated" || st === "unstable", `${e} / ${st}`);
      if (e !== "eligible") assert.equal(st, e);
      assert.equal(s.stuffing[0]!.state, st);
    });
  });
});

// ------------------------------------------------------------------ contratos

describe("QA R5: contratos", () => {
  it("G7 (sin relleno, sin asimetría): el prefijo con limit es exacto; con 'auto' y limit a medias, igual a 'off'", () => {
    forAll("QA R5 G7", (r) => ({ part: genPiece(r), metrics: genMetrics(r), a: r.int(0, 60), b: r.int(0, 100) }), ({ part, metrics, a, b }) => {
      const profile = profileOf(part, metrics);
      const full = meshOf(part, profile);
      const limit = { roundsDone: a, stitchesDone: b };
      const partial = meshOf(part, profile, { limit });
      if (meshLayoutOf(partial).stitchVertexCount === meshLayoutOf(full).stitchVertexCount) return;
      assertMeshPrefix(partial, full, "G7");
      assertMeshEqual(meshOf(part, profile, { limit, stuffing: "auto" }), partial, "limit a medias: auto = off");
      // Sin relleno no hay asimetría: los centros quedan en el eje en las dos.
      assert.deepEqual(partial.shape!.cx, full.shape!.cx);
      assert.deepEqual(partial.shape!.cy, full.shape!.cy);
    });
  });

  it("G12 con ediciones de forma en piezas asimétricas: reuse da lo mismo que armar desde cero (también la forma) y no arrastra la forma inflada ni la asimetría vieja", () => {
    let reusedSome = 0;
    let asymPairs = 0;
    forAll("QA R5 G12", (r) => ({ part: genPiece(r), metrics: genMetrics(r), k: r.int(1, 40), mode: r.pick(["reverse", "spread", "color"] as const), sOld: r.pick(["auto", "off"] as const), sNew: r.pick(["auto", "off"] as const) }), ({ part, metrics, k, mode, sOld, sNew }) => {
      const profile = profileOf(part, metrics);
      const old = meshOf(part, profile, { stuffing: sOld });
      const idx = 1 + (k % Math.max(1, part.rounds.length - 1));
      if (idx >= part.rounds.length) return;
      const rounds = part.rounds.map((x) => structuredClone(x));
      const items = rounds[idx]!.items;
      // Misma cantidad de puntos (sin desajuste): se invierte el orden (los aumentos agrupados pasan al otro lado), se
      // reemplaza por la versión "repartida" si se puede, o solo se agrega un color.
      if (mode === "reverse") rounds[idx] = { ...rounds[idx]!, items: [...items].reverse() };
      else if (mode === "color") rounds[idx] = { ...rounds[idx]!, items: [{ type: "color", yarn: "B" }, ...items] };
      else {
        const c = concreteRounds(part)[idx];
        if (!c) return;
        const d = c.count.produced - c.count.consumed;
        const n = c.count.consumed;
        if (!(d > 0) || n % d !== 0) return;
        const q = n / d - 1;
        const unit: Item[] = q > 0 ? [{ type: "stitch", stitch: "sc", count: q }, { type: "stitch", stitch: "inc", count: 1 }] : [{ type: "stitch", stitch: "inc", count: 1 }];
        rounds[idx] = { ...rounds[idx]!, items: [{ type: "group", items: unit, times: d } as Item] };
      }
      const edited: Part = { ...part, rounds };
      const ep = profileOf(edited, metrics);
      const fromRound = concreteRounds(edited).findIndex((c) => c.sourceIndex >= idx);
      const reused = meshOf(edited, ep, { stuffing: sNew, reuse: { mesh: old, fromRound } });
      const fresh = meshOf(edited, ep, { stuffing: sNew });
      assertMeshEqual(reused, fresh, `G12 ${mode} ${sOld}→${sNew}`);
      if (reusedRoundsOf(reused) > 0) reusedSome++;
      if (maxOffset(old) > 0 || maxOffset(fresh) > 0) asymPairs++;
      if (old.shape!.stuffing === "inflated" || reused.shape!.stuffing === "inflated") assert.equal(reusedRoundsOf(reused), 0);
    });
    assert.ok(reusedSome > 10, `reuse tiene que actuar en algunos casos (${reusedSome})`);
    // Desde la revisión de experto-tejido la asimetría solo existe con relleno, y entonces `reuse` no se aplica: quedan pocos
    // pares asimétricos (todos inflados), pero la propiedad sigue cubriéndolos.
    assert.ok(asymPairs > 0, `con asimetría (${asymPairs})`);
  });

  it("barrido de validez con relleno: sin NaN, normales unitarias, bounds = caja de las posiciones; tasas de caras invertidas, degenerados y borde", (t) => {
    const runs = 600;
    let inflated = 0;
    let unstable = 0;
    let flippedWorse = 0;
    let flippedWorseReal = 0;
    let maxFlipDelta = 0;
    let newDegenerate = 0;
    let rimBadNew = 0;
    let rimCrossNew = 0;
    forAll(
      "QA R5 validez",
      (r) => ({ part: genPiece(r), metrics: genMetrics(r) }),
      ({ part, metrics }) => {
        const profile = profileOf(part, metrics);
        if (stuffingEligibility(part, profile) !== "eligible") return;
        const off = meshOf(part, profile);
        const auto = meshOf(part, profile, { stuffing: "auto" });
        if (auto.shape!.stuffing === "unstable") {
          unstable++;
          return;
        }
        inflated++;
        assert.ok(allFinite(auto.positions.subarray(0, auto.vertexCount * 3)) && allFinite(auto.normals.subarray(0, auto.vertexCount * 3)), "NaN");
        for (let v = 0; v < auto.vertexCount; v++) {
          const l = Math.hypot(auto.normals[v * 3]!, auto.normals[v * 3 + 1]!, auto.normals[v * 3 + 2]!);
          assert.ok(Math.abs(l - 1) < 1e-5, `normal ${v}: ${l}`);
        }
        // bounds = caja de las posiciones (el raycast de `pick` usa la esfera de `bounds`).
        const min = [Infinity, Infinity, Infinity];
        const max = [-Infinity, -Infinity, -Infinity];
        for (let v = 0; v < auto.vertexCount; v++)
          for (let q = 0; q < 3; q++) {
            min[q] = Math.min(min[q]!, auto.positions[v * 3 + q]!);
            max[q] = Math.max(max[q]!, auto.positions[v * 3 + q]!);
          }
        assert.deepEqual([auto.bounds.min, auto.bounds.max], [min, max]);
        const fo = flippedFraction(off);
        const fa = flippedFraction(auto);
        if (fa > fo + 1e-9) {
          flippedWorse++;
          maxFlipDelta = Math.max(maxFlipDelta, fa - fo);
          if (concreteRounds(part)[0]!.count.produced >= 5 && fo < 1e-3) flippedWorseReal++;
        }
        const eps = 1e-9 * metrics.stitchWidthCm * metrics.stitchWidthCm;
        if (degenerateCount(auto, eps) > degenerateCount(off, eps)) newDegenerate++;
        if (rimWorstCos(off).bad === 0 && rimWorstCos(auto).bad > 0) rimBadNew++;
        if (rimSectionCrossings(off).length === 0 && rimSectionCrossings(auto).length > 0) rimCrossNew++;
      },
      runs,
    );
    const pct = (x: number) => `${x} (${((100 * x) / Math.max(1, inflated)).toFixed(1)} %)`;
    t.diagnostic(
      `piezas elegibles: ${inflated + unstable} de ${runs}; infladas ${inflated}, inestables ${unstable} · con más área invertida que sin relleno: ${pct(flippedWorse)} (base ≥ 5 y sin relleno sana: ${flippedWorseReal}), peor +${(100 * maxFlipDelta).toFixed(3)} % del área · triángulos degenerados nuevos: ${pct(newDegenerate)} · borde con caras al revés nuevas: ${pct(rimBadNew)} · borde con secciones cruzadas nuevas: ${pct(rimCrossNew)}`,
    );
    assert.ok(inflated > 100, `elegibles infladas ${inflated}`);
    assert.equal(rimBadNew, 0, "el borde inflado no tiene caras al revés que sin relleno no tenga");
    assert.equal(rimCrossNew, 0, "el borde inflado no tiene secciones cruzadas que sin relleno no tenga");
    // Con INFLATE_MERIDIAN_STRETCH = 1,03 (revisión de experto-tejido) el peor caso medido sube de 1 % a 3,04 % del área
    // (SEED 1, 42 y por omisión), en piezas con disminuciones bruscas (25 → 13) o de base 3 o 4 (límite conocido R5-10).
    assert.ok(maxFlipDelta <= 0.05, `área invertida nueva hasta ${maxFlipDelta}`);
  });

  it("anclas sobre piezas al azar infladas y asimétricas: mismo ángulo visto desde el centro del anillo y a lo más la flecha del tope", () => {
    let checked = 0;
    forAll("QA R5 anclas", (r) => ({ part: genPiece(r), metrics: genMetrics(r), pick: r.next() }), ({ part, metrics, pick }) => {
      const profile = profileOf(part, metrics);
      if (profile.kind !== "revolution") return;
      const mesh = meshOf(part, profile, { stuffing: "auto" });
      const { left, right } = topsOf(mesh);
      const R = profile.rings.length - 1;
      // Sin la última vuelta (el remate invisible baja sus topes: R2-8 lo prueba aparte).
      for (let c = 1; c < R - 1; c++) {
        const ring = profile.rings[c + 1]!;
        const n = ring.stitches;
        if (n < 12) continue;
        const k = Math.floor(pick * n) % n;
        const s = mesh.roundStart[c]! + k;
        if (left[s]! < 0 || right[s]! < 0) continue;
        const f = surfaceFrame(profile, ring.round, k, { mesh });
        const P = (v: number) => [mesh.positions[v * 3]!, mesh.positions[v * 3 + 1]!, mesh.positions[v * 3 + 2]!];
        const mid = [0, 1, 2].map((q) => (P(left[s]!)[q]! + P(right[s]!)[q]!) / 2);
        const [cx, cy] = drawnCenter(mesh, profile, c + 1, (k + 0.5) / n);
        let da = Math.abs(Math.atan2(mid[1]! - cy, mid[0]! - cx) - Math.atan2(f.position[1] - cy, f.position[0] - cx));
        if (da > Math.PI) da = 2 * Math.PI - da;
        assert.ok(da < 1e-4, `ángulo ${da} (V${ring.round} p${k})`);
        const rr = Math.hypot(f.position[0] - cx, f.position[1] - cy);
        const d = Math.hypot(f.position[0] - mid[0]!, f.position[1] - mid[1]!, f.position[2] - mid[2]!);
        assert.ok(d <= 1.25 * rr * (1 - Math.cos(Math.PI / n)) + 1e-4, `${d} cm del tope (V${ring.round} p${k})`);
        checked++;
      }
    });
    assert.ok(checked > 500, `marcos comprobados ${checked}`);
  });

  it("escena: una secuencia al azar de ediciones y cambios de preferencia con la caché da lo mismo que armar desde cero", () => {
    forAll(
      "QA R5 escena",
      (r) => ({ parts: [genPiece(r), genPiece(r), genPiece(r)], steps: Array.from({ length: 6 }, () => ({ mode: r.pick(["auto", "off"] as const), off: r.bool(0.3), edit: r.int(0, 2), k: r.int(0, 30), kind: r.pick(["reverse", "color", "none"] as const) })) }),
      ({ parts, steps }) => {
        let ps = parts.map((p, i) => ({ ...p, id: `p${i}` }));
        let cache: ReturnType<typeof buildScene>["cache"] | undefined;
        for (const st of steps) {
          if (st.kind !== "none") {
            const p = ps[st.edit]!;
            const rounds = p.rounds.map((x) => structuredClone(x));
            const i = st.k % rounds.length;
            rounds[i] = { ...rounds[i]!, items: st.kind === "reverse" ? [...rounds[i]!.items].reverse() : [{ type: "color", yarn: "C" }, ...rounds[i]!.items] };
            ps = ps.map((q, j) => (j === st.edit ? { ...q, rounds } : q));
          }
          const pattern = withYarns(ps);
          const stuffing = { mode: st.mode, ...(st.off ? { offParts: ["p1"] } : {}) };
          const warm = buildScene({ pattern, metrics: () => METRICS, stuffing, ...(cache ? { previous: cache } : {}) });
          cache = warm.cache;
          const cold = buildScene({ pattern, metrics: () => METRICS, stuffing });
          assert.deepEqual(warm.stuffing, cold.stuffing);
          for (let q = 0; q < cold.instances.length; q++) {
            assertMeshEqual(warm.instances[q]!.mesh, cold.instances[q]!.mesh, cold.instances[q]!.partId);
            assert.deepEqual(warm.instances[q]!.matrix, cold.instances[q]!.matrix);
          }
        }
      },
      120,
    );
  });

  it("attach 'end' de una hija asimétrica e inflada (hocico cerrado con los aumentos de un lado): el centro corrido de su último anillo cae en el ancla; sin relleno, en el eje", () => {
    // Revisión de experto-tejido (R5): la asimetría solo existe con relleno.
    const snout = readPart(sideSnoutText(), "hocico");
    const pattern = withYarns([fixtureAPart(), snout], {
      layout: {
        placements: [
          { target: { part: "cuerpo", copy: 0 }, at: { type: "free", positionCm: [0, 0, 0], rotationDeg: [0, 0, 0] } },
          { target: { part: "hocico", copy: 0 }, at: { type: "surface", host: { part: "cuerpo", copy: 0 }, round: 25, stitch: 3, attach: "end", rotationDeg: [0, 0, 0], offsetCm: 0 } },
        ],
      },
    });
    for (const mode of ["auto", "off"] as const) {
      const s = buildScene({ pattern, metrics: () => METRICS, stuffing: { mode } });
      const host = s.instances.find((i) => i.partId === "cuerpo")!;
      const child = s.instances.find((i) => i.partId === "hocico")!;
      assert.equal(child.mesh.shape!.stuffing, mode === "auto" ? "inflated" : "off");
      if (mode === "auto") assert.ok(maxOffset(child.mesh) > 0.05, "el hocico inflado es asimétrico");
      else assert.equal(maxOffset(child.mesh), 0, "sin relleno no hay asimetría");
      const sh = child.mesh.shape!;
      const J = sh.z.length - 1;
      const m = child.matrix;
      const p = [sh.cx[J]!, sh.cy[J]!, sh.z[J]!];
      const world = [0, 1, 2].map((q) => m[q]! * p[0]! + m[4 + q]! * p[1]! + m[8 + q]! * p[2]! + m[12 + q]!);
      const f = surfaceFrame(profileOf(fixtureAPart()), 25, 3, { mesh: host.mesh });
      for (let q = 0; q < 3; q++) assert.ok(Math.abs(world[q]! - f.position[q]!) < 1e-6, `${mode}: ${world} frente a ${f.position}`);
    }
  });
});

// ------------------------------------------------------------------ asimetría

describe("QA R5: asimetría", () => {
  it("aumentos repartidos (y escalonados) no ladean la pieza: corrimiento 0 exacto con bases de 3 a 8, hasta 12 aumentos, espiral y unidas, muestras al azar", () => {
    const r = rng(Number(process.env.SEED ?? 20261103));
    let pieces = 0;
    for (const joined of [false, true])
      for (let b = 3; b <= 8; b++)
        for (let m = 2; m <= 12; m++)
          for (const stagger of [false, true]) {
            const lines = roundPieceText("X", b, m, 3, { joined }).split("\n");
            const L = stagger
              ? lines.map((l) =>
                  l.replace(/\[(\d+) pb, (aum|dism)\] x(\d+)/, (_, k: string, s: string, d: string) => {
                    const kk = Number(k);
                    const a = Math.floor(kk / 2);
                    return a > 0 ? `[pb ${a}, ${s}${kk - a > 0 ? `, pb ${kk - a}` : ""}] x${d}` : `[${s}, pb ${kk}] x${d}`;
                  }),
                )
              : lines;
            const part = readPart(text(L), "x");
            for (let g = 0; g < 3; g++) {
              const mesh = meshOf(part, profileOf(part, genMetrics(r)));
              assert.equal(maxOffset(mesh), 0, `${joined ? "unida" : "espiral"} base ${b}, ${m} aumentos, escalonado ${stagger}`);
              pieces++;
            }
          }
    assert.equal(pieces, 2 * 6 * 11 * 2 * 3);
  });

  it("esfera típica 6 → 36 con «aum x6, N pb» agrupado al inicio de las V3 a V6 (y el cierre espejado): «todos juntos al inicio» cuentan como repartidos, corrimiento 0 inflada", (t) => {
    // Revisión de experto-tejido (R5, regla 1c): k cambios contiguos al inicio con k ≥ N/3 (N = puntos escritos) son la
    // forma abreviada de una vuelta pareja; las que quedan (V5, V6 y las dos primeras del cierre) no llegan a una racha de 3.
    const report: string[] = [];
    for (const [label, joined] of [
      ["espiral", false],
      ["unida", true],
    ] as const) {
      const part = readPart(sphereText(true, { joined }), "e");
      const m = meshOf(part, profileOf(part), { stuffing: "auto" });
      assert.equal(m.shape!.stuffing, "inflated", label);
      assert.equal(maxOffset(m), 0, label);
      report.push(`${label}: corrimiento ${maxOffset(m)} cm`);
    }
    // La abierta no se infla: sin relleno no hay asimetría.
    const open = readPart(sphereText(true, { closed: false }), "e");
    assert.equal(maxOffset(meshOf(open, profileOf(open), { stuffing: "auto" })), 0);
    assert.equal(maxOffset(meshOf(readPart(sphereText(false)), profileOf(readPart(sphereText(false))), { stuffing: "auto" })), 0);
    for (const line of report) t.diagnostic(line);
  });

  it("causal por truncado: los centros de los anillos 0…K no cambian al quitar las vueltas posteriores a K (piezas al azar)", () => {
    forAll("QA R5 causal", (r) => ({ part: genPiece(r), metrics: genMetrics(r), k: r.int(1, 60) }), ({ part, metrics, k }) => {
      const full = meshOf(part, profileOf(part, metrics)).shape!;
      const K = 1 + (k % Math.max(1, part.rounds.length));
      const cut: Part = { ...part, rounds: part.rounds.slice(0, K) };
      const cr = concreteRounds(cut).length;
      const short = meshOf(cut, profileOf(cut, metrics)).shape!;
      for (let j = 0; j <= cr; j++) {
        assert.equal(short.cx[j], full.cx[j], `anillo ${j} de ${cr}`);
        assert.equal(short.cy[j], full.cy[j]);
      }
    });
  });
});

// ------------------------------------------------------------------ rendimiento

describe("QA R5: peores casos de rendimiento (informados; topes holgados)", () => {
  const FACTOR = Number(process.env.VIEWER_3D_PERF_FACTOR ?? (process.env.CI ? 6 : 3));
  const time = (fn: () => void, n = 12): number => {
    for (let i = 0; i < 3; i++) fn();
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      fn();
      best = Math.min(best, performance.now() - t0);
    }
    return best;
  };
  const bigPiece = (plateau: number, top: number): Part => readPart(roundPieceText("grande", 6, top, plateau), "grande");

  it("partes de 100+ vueltas y 60+ puntos, 1.000 anillos e inflateRings; 30 partes infladas", (t) => {
    const w = METRICS.stitchWidthCm;
    for (const [plateau, top] of [
      [100, 10],
      [200, 12],
      [960, 10],
    ] as const) {
      const p = bigPiece(plateau, top);
      const profile = profileOf(p) as Extract<PartProfile, { kind: "revolution" }>;
      const g = revolutionGeometry(profile);
      const off = time(() => buildPartMesh(p, YARNS, profile), 6);
      const auto = time(() => buildPartMesh(p, YARNS, profile, { stuffing: "auto" }), 6);
      const inf = time(() => inflateRings(g, { stitchWidthCm: w, hinge: new Uint8Array(g.count) }), 6);
      const st = buildPartMesh(p, YARNS, profile, { stuffing: "auto" }).shape!.stuffing;
      t.diagnostic(`${g.count - 1} vueltas de hasta ${top * 6} puntos (${st}): buildPartMesh off ${off.toFixed(2)} ms, auto ${auto.toFixed(2)} ms; inflateRings ${inf.toFixed(3)} ms`);
      if (g.count <= 230) assert.ok(inf <= 2 * FACTOR, `inflateRings de ${g.count} anillos: ${inf} ms (criterio del worker: 2 ms con 100 vueltas)`);
    }
    const parts: Part[] = [];
    for (let i = 0; i < 30; i++) parts.push(readPart(roundPieceText(`p${i}`, 6, 6, 18), `p${i}`));
    const pattern = withYarns(parts);
    // Mediciones intercaladas y con calentamiento de las dos variantes: medir "auto" entero antes que "off"
    // le cargaba el JIT frío a "auto" y en el runner de CI dio +108 % (local, +18 %).
    const sceneAuto = () => buildScene({ pattern, metrics: () => METRICS, stuffing: { mode: "auto" } });
    const sceneOff = () => buildScene({ pattern, metrics: () => METRICS });
    for (let i = 0; i < 3; i++) {
      sceneAuto();
      sceneOff();
    }
    let sAuto = Infinity;
    let sOff = Infinity;
    for (let i = 0; i < 8; i++) {
      let t0 = performance.now();
      sceneAuto();
      sAuto = Math.min(sAuto, performance.now() - t0);
      t0 = performance.now();
      sceneOff();
      sOff = Math.min(sOff, performance.now() - t0);
    }
    t.diagnostic(`30 partes cerradas de 28 vueltas (36 puntos): buildScene auto ${sAuto.toFixed(2)} ms, off ${sOff.toFixed(2)} ms (+${((100 * (sAuto - sOff)) / sOff).toFixed(0)} %)`);
    // Local: +60 % como máximo. En CI, el runner compartido mete ruido: la cota escala con FACTOR (6 → 2,2 ×).
    const ratio = process.env.CI ? 1 + (0.6 * FACTOR) / 3 : 1.6;
    assert.ok(sAuto <= ratio * sOff + 1, `el relleno no sube más de ${Math.round((ratio - 1) * 100)} % la escena completa`);
  });
});

void (null as unknown as ShapeMetrics | StitchCode);
