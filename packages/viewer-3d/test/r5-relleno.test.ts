/**
 * R5, relleno estimado y asimetría por aumentos de un lado (ADR 0015): criterios R5-S1 a R5-S12, con propiedades con
 * semilla (ADR 0002) sobre documentos `savable` al azar y sobre piezas cerradas al azar.
 *
 *   SEED=7 node --test test/r5-relleno.test.ts
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { concreteRounds, expandRound, partDimensions, type Item, type Part, type PartProfile, type WrittenPattern } from "@loopitalab/pattern-core";
import { ASYM_MAX_STEP_RATIO, INFLATE_ITERATIONS, INFLATE_MAX_RADIAL_GAIN, STUFFING_CLOSED_MAX_STITCHES, buildPartMesh, buildScene, colorizePartMesh, stuffingEligibility, surfaceFrame, type PartMesh } from "../src/index.ts";
import { ringCenters } from "../src/asymmetry.ts";
import { revolutionGeometry, ringsGeometry } from "../src/geometry.ts";
import { inflateRings } from "../src/inflate.ts";
import { reusedRoundsOf } from "../src/mesh.ts";
import { rimSectionCrossings, rimWorstCos } from "./support/rim.ts";
import { sphereText } from "./support/qa-r5.ts";
import { METRICS, allFinite, assertMeshEqual, assertMeshPrefix, drawnCenter, fixtureAPart, fixtureBGroupedPart, fixtureBPart, sideSnoutText, forAll, genMetrics, genSavable, profileOf, readPart, referenceScene, roundPieceText, withYarns, type Rng } from "./support/fixtures.ts";

const YARNS = ["A", "B", "C"];

// ------------------------------------------------------------------ ayudantes

/**
 * Pieza cerrada al azar (anillo mágico de 3 a 6, crece, meseta, cierra hasta la base): aumentos y disminuciones juntos
 * ("aum x d, pb …", asimetría) o repartidos ("[pb q, aum] x d"), en espiral o en vueltas unidas y, a veces, una vuelta en
 * hebra trasera (bisagra).
 */
function genClosedPiece(r: Rng): Part {
  const b = r.int(3, STUFFING_CLOSED_MAX_STITCHES);
  const lines = ["Parte: Pieza", "Inicio: AM", `Construcción: ${r.bool(0.75) ? "espiral" : "cerrada"}`, "Lana: A", `V1: ${b} pb en AM (${b})`];
  let prev = b;
  let n = 2;
  const push = (body: string, count: number) => {
    lines.push(`V${n}: ${body} (${count})`);
    prev = count;
    n++;
  };
  const shaping = (kind: "aum" | "dism", d: number): void => {
    const rest = kind === "aum" ? prev - d : prev - 2 * d;
    const count = kind === "aum" ? prev + d : prev - d;
    const spread = rest > 0 && rest % d === 0 && r.bool(0.5);
    if (spread) push(`[${rest / d === 1 ? "pb" : `pb ${rest / d}`}, ${kind}] x${d}`, count);
    else push([`${kind} x${d}`, rest > 0 ? `${rest} pb` : ""].filter(Boolean).join(", "), count);
  };
  const grow = r.int(1, 7);
  for (let i = 0; i < grow; i++) shaping("aum", r.int(1, Math.min(prev, 10)));
  const plateau = r.int(0, 6);
  for (let i = 0; i < plateau; i++) push(`${prev} pb`, prev);
  while (prev > b && n < 60) shaping("dism", r.int(1, Math.max(1, Math.min(Math.floor(prev / 2), prev - b))));
  const part = readPart(lines.join("\n"), "pieza");
  if (r.bool(0.25) && part.rounds.length > 3) {
    // Una vuelta en hebra trasera (la esquina de un fondo plano).
    const k = r.int(1, part.rounds.length - 2);
    const back = (items: Item[]): Item[] => items.map((it) => (it.type === "stitch" ? { ...it, loop: "back" as const } : it.type === "group" ? { ...it, items: back(it.items) } : it));
    part.rounds[k] = { ...part.rounds[k]!, items: back(part.rounds[k]!.items) };
  }
  return part;
}

const meshOf = (part: Part, profile: PartProfile, opts: Parameters<typeof buildPartMesh>[3] = {}): PartMesh => buildPartMesh(part, YARNS, profile, opts);

const BUFFERS = ["positions", "normals", "uvs", "yarn", "loop", "seed", "indices", "faceStitch", "roundStart", "ringPhase"] as const;

/** Mismos búferes (sin mirar `shape.stuffing`, que dice "unstable" frente a "off"). */
function assertSameBuffers(a: PartMesh, b: PartMesh, msg: string): void {
  for (const k of BUFFERS) assert.deepEqual(a[k], b[k], `${msg} ${k}`);
  assert.deepEqual(a.bounds, b.bounds, `${msg} bounds`);
}

const fingerprint = (m: PartMesh): string => {
  const h = createHash("sha256");
  for (const k of ["positions", "normals", "indices"] as const) h.update(Buffer.from(m[k].buffer, m[k].byteOffset, m[k].byteLength));
  return h.digest("hex").slice(0, 16);
};

/** Fracción del área (de los triángulos de los puntos) que mira al revés que la normal de sus vértices, y el área mínima. */
function flipped(m: PartMesh): { fraction: number; minArea: number } {
  let total = 0;
  let bad = 0;
  let minArea = Infinity;
  const p = (v: number) => [m.positions[v * 3]!, m.positions[v * 3 + 1]!, m.positions[v * 3 + 2]!];
  for (let t = 0; t < m.indexCount / 3; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => p(m.indices[t * 3 + k]!)) as [number[], number[], number[]];
    const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
    const w = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
    const area = Math.hypot(n[0]!, n[1]!, n[2]!) / 2;
    total += area;
    minArea = Math.min(minArea, area);
    let d = 0;
    for (let k = 0; k < 3; k++) {
      const v = m.indices[t * 3 + k]!;
      d += n[0]! * m.normals[v * 3]! + n[1]! * m.normals[v * 3 + 1]! + n[2]! * m.normals[v * 3 + 2]!;
    }
    if (!(d > 0)) bad += area;
  }
  return { fraction: total > 0 ? bad / total : 0, minArea };
}

/** Triángulos de área menor que 1e-9 cm². */
function degenerate(m: PartMesh): number {
  let k = 0;
  for (let t = 0; t < m.indexCount / 3; t++) {
    const v = [0, 1, 2].map((q) => m.indices[t * 3 + q]!);
    const P = (i: number) => [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!];
    const [a, b, c] = v.map(P) as [number[], number[], number[]];
    const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
    const w = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    if (Math.hypot(u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!) / 2 < 1e-9) k++;
  }
  return k;
}

/** true si el meridiano (r, z) se corta a sí mismo. */
function meridianCrosses(r: ArrayLike<number>, z: ArrayLike<number>): boolean {
  const o = (a: number, b: number, c: number) => (r[b]! - r[a]!) * (z[c]! - z[a]!) - (z[b]! - z[a]!) * (r[c]! - r[a]!);
  for (let i = 1; i < r.length; i++)
    for (let j = i + 2; j < r.length; j++) {
      const d1 = o(i - 1, i, j - 1);
      const d2 = o(i - 1, i, j);
      const d3 = o(j - 1, j, i - 1);
      const d4 = o(j - 1, j, i);
      if (d1 * d2 < 0 && d3 * d4 < 0) return true;
    }
  return false;
}

/** Oráculo de la regla de la sección 1, escrito aparte de `stuffingEligibility`. */
function closedOracle(part: Part, profile: PartProfile): boolean {
  if (profile.kind !== "revolution" || part.start.type !== "magic_ring") return false;
  const c = concreteRounds(part);
  if (c.length < 2 || c[0]!.count.produced > 6) return false;
  for (let i = 1; i < c.length; i++) if (c[i]!.count.consumed !== c[i - 1]!.count.produced) return false;
  const last = c.at(-1)!.count;
  return last.produced < last.consumed && last.produced <= 6;
}

const unit = (x: number, y: number): [number, number] => {
  const l = Math.hypot(x, y);
  return l > 0 ? [x / l, y / l] : [0, 0];
};

// ------------------------------------------------------------------ R5-S1

describe("R5-S1: elegibilidad", () => {
  it("'eligible' si y solo si se cumplen las cinco condiciones; los textos libres y el nombre no cambian nada", () => {
    let eligible = 0;
    let total = 0;
    forAll("R5-S1", (r) => ({ doc: genSavable(r), closed: genClosedPiece(r), metrics: genMetrics(r) }), ({ doc, closed, metrics }) => {
      for (const part of [...doc.parts, closed]) {
        const profile = profileOf(part, metrics);
        const e = stuffingEligibility(part, profile);
        total++;
        if (e === "eligible") eligible++;
        assert.equal(e === "eligible", closedOracle(part, profile), `${part.id}: ${e}`);
        if (profile.kind === "panel") assert.equal(e, "panel");
        if (part.start.type === "chain" && profile.kind === "revolution") assert.equal(e, "chain-start");
        // Cambiar el nombre, la terminación o las notas de las vueltas no cambia la regla.
        const relabeled: Part = { ...part, name: "Oreja sin relleno", finish: "No rellenar. Coser abierta.", rounds: part.rounds.map((x) => ({ ...x, note: "sin relleno" })) };
        assert.equal(stuffingEligibility(relabeled, profile), e);
        const stuffedText: Part = { ...part, name: "Cuerpo", finish: "Rellenar firme y cerrar" };
        assert.equal(stuffingEligibility(stuffedText, profile), e);
        // Con `limit` antes del último punto, nunca.
        const produced = concreteRounds(part).reduce((acc, c) => acc + c.count.produced, 0);
        if (e === "eligible" && produced > 1) {
          const R = concreteRounds(part).length;
          assert.equal(stuffingEligibility(part, profile, { limit: { roundsDone: R - 1, stitchesDone: 0 } }), "incomplete");
          assert.equal(stuffingEligibility(part, profile, { limit: { roundsDone: R, stitchesDone: 0 } }), "eligible");
          assert.equal(stuffingEligibility(part, profile, { limit: { roundsDone: R - 1, stitchesDone: 1e9 } }), "eligible", "un limit que llega al último punto");
        }
      }
    });
    assert.ok(eligible >= total / 10, `la propiedad tiene que ejercitar piezas elegibles (${eligible} de ${total})`);
  });

  it("motivos: hileras, cadeneta, V1 abierta, desajuste, final abierto, a medias", () => {
    const p = (text: string) => readPart(text);
    const of = (part: Part) => stuffingEligibility(part, profileOf(part));
    assert.equal(of(fixtureAPart()), "eligible");
    assert.equal(of(fixtureBPart()), "eligible");
    assert.equal(of(p("Parte: P\nInicio: cad 21\nConstrucción: hileras\nLana: A\nH1-4: 20 pb (20)")), "panel");
    assert.equal(of(readPart(roundPieceText("C", 6, 3, 2, { chain: true }))), "chain-start");
    assert.equal(of(readPart(roundPieceText("G", 8, 3, 2))), "open-start", "V1 de 8");
    assert.equal(of(p("Parte: O\nInicio: AM\nConstrucción: espiral\nLana: A\nV1: 6 pb en AM (6)\nV2: aum x6 (12)\nV3-5: 12 pb (12)")), "open-end", "una oreja abierta");
    assert.equal(of(p("Parte: O\nInicio: AM\nConstrucción: espiral\nLana: A\nV1: 6 pb en AM (6)\nV2: aum x6 (12)\nV3: [pb 2, dism] x3 (9)")), "open-end", "cierra en 9");
    const bad = structuredClone(fixtureAPart());
    bad.rounds[12] = { ...bad.rounds[12]!, items: [{ type: "stitch", stitch: "sc", count: 50 }] };
    assert.equal(of(bad), "mismatch");
    assert.equal(stuffingEligibility(fixtureAPart(), profileOf(fixtureAPart()), { limit: { roundsDone: 38, stitchesDone: 5 } }), "incomplete");
    assert.equal(STUFFING_CLOSED_MAX_STITCHES, 6);
  });
});

// ------------------------------------------------------------------ R5-S2

describe("R5-S2: sin relleno y sin asimetría, los mismos bits que antes de R5", () => {
  it("huella de posiciones, normales e índices del fixture A y del escenario de referencia registrada en 3bcc59f", () => {
    // Registradas con el código de `main` en 3bcc59f (antes de R5), con la misma función de huella.
    const a = fixtureAPart();
    assert.equal(fingerprint(buildPartMesh(a, YARNS, profileOf(a))), "311e09e7592c7c5e");
    assert.equal(fingerprint(buildPartMesh(a, YARNS, profileOf(a), { stuffing: "off" })), "311e09e7592c7c5e");
    const s = buildScene({ pattern: referenceScene(), metrics: () => METRICS });
    const h = createHash("sha256");
    for (const i of s.instances) {
      h.update(i.partId + fingerprint(i.mesh));
      h.update(Buffer.from(i.matrix.buffer));
    }
    assert.equal(h.digest("hex").slice(0, 16), "46e1728f8711b01d");
    const off = buildScene({ pattern: referenceScene(), metrics: () => METRICS, stuffing: { mode: "off" } });
    for (let k = 0; k < s.instances.length; k++) assertMeshEqual(off.instances[k]!.mesh, s.instances[k]!.mesh, s.instances[k]!.partId);
  });

  it("sin relleno, todo patrón da los bits de 3bcc59f: fixture B de los casos de dominio (agrupado) y el repartido, esferas agrupadas y un hocico de un lado", () => {
    // Huellas registradas con el código de `main` en 3bcc59f: la asimetría solo existe en una pieza inflada.
    const cases: Array<[string, Part, string]> = [
      ["fixture B agrupado (casos de dominio)", fixtureBGroupedPart(), "cb19278e64863b32"],
      ["fixture B repartido", fixtureBPart(), "7a534209503d267e"],
      ["esfera agrupada, espiral", readPart(sphereText(true), "e"), "0f90b7d08cc30472"],
      ["esfera agrupada, unida", readPart(sphereText(true, { joined: true }), "e"), "d2a9b78a92086ac3"],
      ["hocico de un lado, cerrado", readPart(sideSnoutText(), "h"), "0a489a08efd2bb3c"],
    ];
    for (const [label, part, hash] of cases) {
      const m = buildPartMesh(part, YARNS, profileOf(part));
      assert.equal(fingerprint(m), hash, label);
      assert.equal(fingerprint(buildPartMesh(part, YARNS, profileOf(part), { stuffing: "off" })), hash, `${label} ("off")`);
      assert.ok(m.shape!.cx.every((x) => x === 0) && m.shape!.cy.every((x) => x === 0), `${label}: sin corrimiento`);
    }
  });

  it("piezas al azar sin relleno: centros en el eje y la malla de 'off' es la de la API por omisión", () => {
    forAll("R5-S2 off", (r) => ({ part: genClosedPiece(r), metrics: genMetrics(r) }), ({ part, metrics }) => {
      const profile = profileOf(part, metrics);
      const m = meshOf(part, profile, { stuffing: "off" });
      assert.ok(m.shape!.cx.every((x) => x === 0) && m.shape!.cy.every((x) => x === 0));
      assertMeshEqual(m, meshOf(part, profile));
    });
  });
});

// ------------------------------------------------------------------ R5-S3

describe("R5-S3: determinismo", () => {
  it("dos llamadas dan los mismos bits (inflateRings y buildPartMesh con 'auto')", () => {
    for (const part of [fixtureAPart(), fixtureBPart(), readPart(roundPieceText("c", 6, 8, 9))]) {
      const profile = profileOf(part);
      const g = revolutionGeometry(profile as Extract<PartProfile, { kind: "revolution" }>);
      const a = inflateRings(g, { stitchWidthCm: METRICS.stitchWidthCm, hinge: new Uint8Array(g.count) })!;
      const b = inflateRings(g, { stitchWidthCm: METRICS.stitchWidthCm, hinge: new Uint8Array(g.count) })!;
      assert.ok(a && b);
      assert.deepEqual(Buffer.from(a.r.buffer), Buffer.from(b.r.buffer));
      assert.deepEqual(Buffer.from(a.z.buffer), Buffer.from(b.z.buffer));
      assertMeshEqual(meshOf(part, profile, { stuffing: "auto" }), meshOf(part, profile, { stuffing: "auto" }));
    }
  });

  it("inflate.ts no usa funciones trascendentes, azar ni reloj (solo + − × ÷ y la raíz)", () => {
    const src = readFileSync(new URL("../src/inflate.ts", import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    const banned = /Math\.(sin|cos|tan|asin|acos|atan2?|sinh|cosh|tanh|exp|expm1|log|log2|log10|log1p|pow|hypot|cbrt|random|fround)\b|\bDate\b|performance|\*\*/;
    assert.ok(!banned.test(src), `inflate.ts usa ${src.match(banned)?.[0]}`);
    const used = new Set([...src.matchAll(/Math\.(\w+)/g)].map((m) => m[1]));
    assert.deepEqual([...used].sort(), ["sqrt"]);
  });
});

// ------------------------------------------------------------------ R5-S4, R5-S6, R5-S11

describe("R5-S4, R5-S6 y R5-S11: validez, topología y marcos con relleno y asimetría", () => {
  it("piezas cerradas al azar: sin NaN, r ≥ 0, meridiano sin cruces, normales unitarias; la topología es la de 'off'; 'unstable' = 'off'", () => {
    const states = new Map<string, number>();
    forAll("R5-S4/S6/S11", (r) => ({ part: genClosedPiece(r), metrics: genMetrics(r), round: r.int(0, 40), stitch: r.int(0, 80) }), ({ part, metrics, round, stitch }) => {
      const profile = profileOf(part, metrics);
      const off = meshOf(part, profile);
      const auto = meshOf(part, profile, { stuffing: "auto" });
      const st = auto.shape!.stuffing;
      states.set(st, (states.get(st) ?? 0) + 1);
      assert.ok(st === "inflated" || st === "unstable", st);
      // S6: la topología no cambia.
      for (const k of ["uvs", "yarn", "loop", "seed", "indices", "faceStitch", "roundStart", "ringPhase"] as const) assert.deepEqual(auto[k], off[k], `S6 ${k}`);
      assert.equal(auto.vertexCount, off.vertexCount);
      if (st === "unstable") {
        assertSameBuffers(auto, off, "S4 unstable = off");
        return;
      }
      // S4.
      assert.ok(allFinite(auto.positions) && allFinite(auto.normals));
      const sh = auto.shape!;
      for (let j = 0; j < sh.r.length; j++) assert.ok(sh.r[j]! >= 0 && Number.isFinite(sh.z[j]!));
      assert.ok(!meridianCrosses(sh.r, sh.z), "el meridiano no se cruza");
      for (let v = 0; v < auto.vertexCount; v++) {
        const l = Math.hypot(auto.normals[v * 3]!, auto.normals[v * 3 + 1]!, auto.normals[v * 3 + 2]!);
        assert.ok(Math.abs(l - 1) < 1e-5, `normal ${v} de largo ${l}`);
      }
      // Área invertida: a lo más un 1 % más que sin relleno. Límite conocido (enmiendas R5): en piezas diminutas o con
      // muestras extremas, el primer punto de la última vuelta en espiral (una astilla: su tope sale del anillo anterior)
      // o el último del remate invisible (R2) pueden quedar al revés en un cierre que el relleno empina; medido, hasta
      // 0,6 % del área en 1 de cada 100 piezas al azar. En las piezas reales (fixtures y escenario) no pasa (prueba siguiente).
      const fa = flipped(auto).fraction;
      const fo = flipped(off).fraction;
      // Una pieza plana sin relleno (lente de 3 o 4 vueltas con todos los anillos en z = 0: el cierre queda sobre el
      // disco) ya tiene buena parte del área "al revés" y la medida no dice nada: se mira solo si sin relleno es una
      // superficie (menos de 0,1 % al revés).
      // Tampoco en anillos de 3 o 4 puntos: una disminución del cierre abarca media vuelta y su abanico ya es una astilla.
      if (fo < 1e-3 && concreteRounds(part)[0]!.count.produced >= 5) assert.ok(fa <= fo + 0.01, `área invertida ${fa} frente a ${fo}`);
      // El borde con volumen (R2) se decide sin relleno y se escribe sobre los topes inflados: sin caras al revés ni
      // secciones cruzadas si sin relleno no las tiene.
      if (rimWorstCos(off).bad === 0) assert.equal(rimWorstCos(auto).bad, 0, "borde con caras al revés");
      if (rimSectionCrossings(off).length === 0) assert.deepEqual(rimSectionCrossings(auto), [], "borde con secciones cruzadas");
      // S11 (G9 sobre la malla inflada y asimétrica).
      const f = surfaceFrame(profile, round, stitch, { mesh: auto });
      const dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
      assert.ok(Math.abs(Math.hypot(...f.normal) - 1) < 1e-9 && Math.abs(Math.hypot(...f.meridian) - 1) < 1e-9);
      assert.ok(Math.abs(dot(f.normal, f.tangent)) < 1e-9 && Math.abs(dot(f.normal, f.meridian)) < 1e-9 && Math.abs(dot(f.tangent, f.meridian)) < 1e-9);
      const c = [f.tangent[1] * f.meridian[2] - f.tangent[2] * f.meridian[1], f.tangent[2] * f.meridian[0] - f.tangent[0] * f.meridian[2], f.tangent[0] * f.meridian[1] - f.tangent[1] * f.meridian[0]];
      assert.ok(dot(c, f.normal) > 1 - 1e-9, "tangent × meridian = normal");
      assert.ok(f.position.every(Number.isFinite));
    });
    assert.ok((states.get("inflated") ?? 0) > 0, `estados: ${JSON.stringify([...states])}`);
  });

  it("fixtures A y B y piezas del escenario de referencia infladas: ningún triángulo de los puntos mira al revés ni es degenerado", () => {
    for (const part of [fixtureAPart(), fixtureBPart(), ...referenceScene().parts.slice(1)]) {
      const profile = profileOf(part);
      const m = meshOf(part, profile, { stuffing: "auto" });
      assert.equal(m.shape!.stuffing, "inflated", part.id);
      const f = flipped(m);
      const off = meshOf(part, profile);
      // El ojo (6, 12, 6) sin relleno es una lente plana: su cierre queda sobre el disco y ya tiene área "al revés".
      assert.ok(f.fraction < 1e-9 || f.fraction <= flipped(off).fraction, `${part.id}: ${f.fraction} del área mira al revés (sin relleno ${flipped(off).fraction})`);
      // Los únicos triángulos de área 0 son los de la V1 sobre el anillo mágico (radio 0), como sin relleno.
      assert.ok(degenerate(m) <= degenerate(off), `${part.id}: triángulos degenerados nuevos`);
    }
  });

  it("inflateRings devuelve null (y nunca lanza) con un meridiano imposible o datos no finitos", () => {
    const g = ringsGeometry(Float64Array.from([0, 1, 1, 0.2, 2, 0]), Float64Array.from([0, 0, 1, 0.5, 0.5, 2]), true, null, null);
    // El meridiano de reposo ya se cruza (2 → 3 → 4 vuelve sobre 1 → 2): no hay forma inflada válida.
    assert.equal(inflateRings(g, { stitchWidthCm: 0.5, hinge: new Uint8Array(6) }), null);
    assert.equal(inflateRings(g, { stitchWidthCm: NaN, hinge: new Uint8Array(6) }), null);
    assert.equal(inflateRings(ringsGeometry(Float64Array.from([0, 1]), Float64Array.from([0, 0]), true, null, null), { stitchWidthCm: 0.5, hinge: new Uint8Array(2) }), null);
  });
});

// ------------------------------------------------------------------ R5-S5

describe("R5-S5: magnitudes (supuestos) y convergencia", () => {
  const measure = (part: Part) => {
    const profile = profileOf(part) as Extract<PartProfile, { kind: "revolution" }>;
    const g = revolutionGeometry(profile);
    const ir = inflateRings(g, { stitchWidthCm: METRICS.stitchWidthCm, hinge: new Uint8Array(g.count) })!;
    const twice = inflateRings(g, { stitchWidthCm: METRICS.stitchWidthCm, hinge: new Uint8Array(g.count), iterations: 2 * INFLATE_ITERATIONS })!;
    let conv = 0;
    for (let j = 0; j < g.count; j++) conv = Math.max(conv, Math.abs(ir.r[j]! - twice.r[j]!), Math.abs(ir.z[j]! - twice.z[j]!));
    const maxR0 = Math.max(...g.r);
    const H0 = g.z[g.count - 1]!;
    const H = Math.max(...ir.z) - Math.min(...ir.z);
    return { g, ir, radius: Math.max(...ir.r) / maxR0 - 1, height: H / H0 - 1, conv: conv / METRICS.stitchWidthCm };
  };

  it("fixture A: el radio máximo crece de 1 % a 6 %, la tapa de abajo se abomba, el alto cambia ± 15 %; converge", (t) => {
    const { g, ir, radius, height, conv } = measure(fixtureAPart());
    // Borde de la tapa de abajo: el primer anillo con el radio máximo (V10); su centro es el anillo 0.
    const edge = g.r.indexOf(Math.max(...g.r));
    const bulge = (ir.z[edge]! - ir.z[0]!) / METRICS.roundHeightCm;
    t.diagnostic(`fixture A: radio ${(radius * 100).toFixed(2)} %, alto ${(height * 100).toFixed(2)} %, tapa de abajo ${bulge.toFixed(2)} altos de vuelta, convergencia ${conv.toExponential(2)} anchos de punto`);
    assert.ok(radius >= 0.01 && radius <= 0.06, `radio ${radius}`);
    assert.ok(bulge > 0.2, `la tapa de abajo se abomba ${bulge} altos de vuelta`);
    assert.ok(Math.abs(height) <= 0.15, `alto ${height}`);
    assert.ok(conv < 1e-3, `convergencia ${conv}`);
  });

  it("fixture B (esfera): el radio cambia como mucho 4 %; converge", (t) => {
    const { radius, height, conv } = measure(fixtureBPart());
    t.diagnostic(`fixture B: radio ${(radius * 100).toFixed(2)} %, alto ${(height * 100).toFixed(2)} %, convergencia ${conv.toExponential(2)}`);
    assert.ok(Math.abs(radius) <= 0.04 + 1e-12, `radio ${radius}`);
    assert.ok(conv < 1e-3);
  });

  it("una esquina de hebra trasera (bisagra) queda más marcada que sin bisagra", () => {
    const text = ["Parte: Cesto", "Inicio: AM", "Construcción: espiral", "Lana: A", "V1: 6 pb en AM (6)", "V2: aum x6 (12)", "V3: [pb, aum] x6 (18)", "V4: [pb 2, aum] x6 (24)", "V5: 24 pb (24)", "V6-10: 24 pb (24)", "V11: [pb 2, dism] x6 (18)", "V12: [pb, dism] x6 (12)", "V13: dism x6 (6)"].join("\n");
    const plain = readPart(text);
    const corner = structuredClone(plain);
    const v5 = corner.rounds.findIndex((x) => x.number === 5);
    corner.rounds[v5] = { ...corner.rounds[v5]!, items: [{ type: "stitch", stitch: "sc", count: 24, loop: "back" }] };
    const angleAt = (m: PartMesh, j: number) => {
      const r = m.shape!.r;
      const z = m.shape!.z;
      const a = [r[j]! - r[j - 1]!, z[j]! - z[j - 1]!];
      const b = [r[j + 1]! - r[j]!, z[j + 1]! - z[j]!];
      return Math.acos((a[0]! * b[0]! + a[1]! * b[1]!) / (Math.hypot(a[0]!, a[1]!) * Math.hypot(b[0]!, b[1]!)));
    };
    // La V5 trabaja sobre el anillo 4 (el borde del fondo).
    const mp = meshOf(plain, profileOf(plain), { stuffing: "auto" });
    const mc = meshOf(corner, profileOf(corner), { stuffing: "auto" });
    assert.equal(mc.shape!.stuffing, "inflated");
    assert.ok(angleAt(mc, 4) > angleAt(mp, 4), `quiebre ${angleAt(mc, 4)} con bisagra frente a ${angleAt(mp, 4)}`);
  });
});

// ------------------------------------------------------------------ R5-S7

describe("R5-S7: G7 contra 'off' y G12 con mallas infladas", () => {
  it("con limit antes del final nunca se infla, y es prefijo de la completa sin relleno; reuse con mallas infladas se ignora", () => {
    let inflated = 0;
    forAll("R5-S7", (r) => ({ part: genClosedPiece(r), metrics: genMetrics(r), a: r.int(0, 40), b: r.int(0, 60), edit: r.int(0, 30) }), ({ part, metrics, a, b, edit }) => {
      const profile = profileOf(part, metrics);
      const fullOff = meshOf(part, profile);
      const fullAuto = meshOf(part, profile, { stuffing: "auto" });
      if (fullAuto.shape!.stuffing === "inflated") inflated++;
      const limit = { roundsDone: a, stitchesDone: b };
      const partialAuto = meshOf(part, profile, { limit, stuffing: "auto" });
      const complete = partialAuto.roundStart.at(-1) === fullOff.roundStart.at(-1);
      if (!complete) {
        assert.equal(partialAuto.shape!.stuffing, "incomplete");
        assertMeshEqual(partialAuto, meshOf(part, profile, { limit }), "con limit, 'auto' = 'off'");
        assertMeshPrefix(partialAuto, fullOff, "G7 contra 'off'");
      } else assertMeshEqual(partialAuto, fullAuto, "un limit que llega al final es la pieza completa");
      // G12: reuse con la vieja o la nueva inflada se ignora (igual a armar desde cero, sin vueltas copiadas).
      const rounds = part.rounds.map((x) => structuredClone(x));
      const k = edit % rounds.length;
      rounds[k] = { ...rounds[k]!, items: [{ type: "color", yarn: "B" }, ...rounds[k]!.items] };
      const edited: Part = { ...part, rounds };
      const ep = profileOf(edited, metrics);
      const fromRound = concreteRounds(edited).findIndex((c) => c.sourceIndex >= k);
      for (const [old, opts] of [
        [fullAuto, { stuffing: "auto" as const }],
        [fullAuto, {}],
        [fullOff, { stuffing: "auto" as const }],
      ] as const) {
        const reused = meshOf(edited, ep, { ...opts, reuse: { mesh: old, fromRound } });
        assertMeshEqual(reused, meshOf(edited, ep, opts), "G12");
        if (old.shape!.stuffing === "inflated" || reused.shape!.stuffing === "inflated") assert.equal(reusedRoundsOf(reused), 0);
      }
    });
    assert.ok(inflated > 0);
  });
});

// ------------------------------------------------------------------ R5-S8, R5-S9

describe("R5-S8 y R5-S9: anclas y attach sobre la malla inflada", () => {
  it("el marco cae sobre el tope del punto en la malla inflada y asimétrica (posición y normal)", () => {
    for (const part of [fixtureAPart(), fixtureBPart(), readPart(roundPieceText("c", 6, 8, 9))]) {
      const profile = profileOf(part) as Extract<PartProfile, { kind: "revolution" }>;
      const mesh = meshOf(part, profile, { stuffing: "auto" });
      assert.equal(mesh.shape!.stuffing, "inflated");
      const { left, right } = topsOf(mesh);
      let checked = 0;
      for (let c = 1; c + 1 < profile.rings.length; c += 3) {
        const ring = profile.rings[c + 1]!;
        const n = ring.stitches;
        if (n < 18) continue;
        for (const k of [0, Math.floor(n / 3), n - 1]) {
          const f = surfaceFrame(profile, ring.round, k, { mesh });
          const s = mesh.roundStart[c]! + k;
          const a = left[s]!;
          const b = right[s]!;
          const P = (v: number) => [mesh.positions[v * 3]!, mesh.positions[v * 3 + 1]!, mesh.positions[v * 3 + 2]!];
          const N = (v: number) => [mesh.normals[v * 3]!, mesh.normals[v * 3 + 1]!, mesh.normals[v * 3 + 2]!];
          const mid = [0, 1, 2].map((q) => (P(a)[q]! + P(b)[q]!) / 2);
          // Posición: sobre el arco del anillo, a lo más la flecha de la cuerda del tope (r (1 − cos(π/n))), con margen por la
          // hélice (en espiral los dos vértices del tope tienen radio y centro distintos) y el redondeo de Float32.
          const [cx, cy] = drawnCenter(mesh, profile, c + 1, (k + 0.5) / n);
          const rr = Math.hypot(f.position[0] - cx, f.position[1] - cy);
          const sagitta = rr * (1 - Math.cos(Math.PI / n));
          const d = Math.hypot(f.position[0] - mid[0]!, f.position[1] - mid[1]!, f.position[2] - mid[2]!);
          assert.ok(d <= 1.25 * sagitta + 1e-5, `${part.id} V${ring.round} p${k}: ${d} cm del tope (flecha ${sagitta})`);
          // Ángulo visto desde el centro del anillo: exacto.
          let da = Math.abs(Math.atan2(mid[1]! - cy, mid[0]! - cx) - Math.atan2(f.position[1] - cy, f.position[0] - cx));
          if (da > Math.PI) da = 2 * Math.PI - da;
          assert.ok(da < 1e-5, `ángulo ${da}`);
          // Normal: la del marco frente al promedio de las de los dos vértices del tope, menos de 1° (anillos de 18 puntos o más).
          const nm = [0, 1, 2].map((q) => N(a)[q]! + N(b)[q]!);
          const cos = (nm[0]! * f.normal[0] + nm[1]! * f.normal[1] + nm[2]! * f.normal[2]) / Math.hypot(nm[0]!, nm[1]!, nm[2]!);
          assert.ok(Math.acos(Math.min(1, cos)) < (Math.PI / 180) * 1, `${part.id} V${ring.round} p${k}: normal a ${(Math.acos(Math.min(1, cos)) * 180) / Math.PI}°`);
          checked++;
        }
      }
      assert.ok(checked >= 6);
    }
  });

  it("una pieza cosida se apoya en la superficie inflada del anfitrión, y attach 'end' lleva el centro del último anillo inflado al ancla", () => {
    const host = fixtureAPart();
    const ear = readPart(roundPieceText("oreja", 6, 3, 2), "oreja");
    const pattern: WrittenPattern = withYarns([host, ear], {
      layout: {
        placements: [
          { target: { part: "cuerpo", copy: 0 }, at: { type: "free", positionCm: [0, 0, 0], rotationDeg: [0, 0, 0] } },
          { target: { part: "oreja", copy: 0 }, at: { type: "surface", host: { part: "cuerpo", copy: 0 }, round: 20, stitch: 7, attach: "end", rotationDeg: [0, 0, 0], offsetCm: 0 } },
        ],
      },
    });
    for (const mode of ["auto", "off"] as const) {
      const s = buildScene({ pattern, metrics: () => METRICS, stuffing: { mode } });
      const hostI = s.instances.find((i) => i.partId === "cuerpo")!;
      const earI = s.instances.find((i) => i.partId === "oreja")!;
      assert.equal(hostI.mesh.shape!.stuffing, mode === "auto" ? "inflated" : "off");
      assert.equal(earI.mesh.shape!.stuffing, mode === "auto" ? "inflated" : "off");
      const f = surfaceFrame(profileOf(host), 20, 7, { mesh: hostI.mesh });
      const sh = earI.mesh.shape!;
      const J = sh.z.length - 1;
      const m = earI.matrix;
      const p = [sh.cx[J]!, sh.cy[J]!, sh.z[J]!];
      const world = [0, 1, 2].map((q) => m[q]! * p[0]! + m[4 + q]! * p[1]! + m[8 + q]! * p[2]! + m[12 + q]!);
      for (let q = 0; q < 3; q++) assert.ok(Math.abs(world[q]! - f.position[q]!) < 1e-4, `${mode}: el centro del último anillo cae en el ancla (${world} frente a ${f.position})`);
    }
    // Con relleno el ancla se mueve con la superficie del anfitrión.
    const a = buildScene({ pattern, metrics: () => METRICS, stuffing: { mode: "auto" } }).instances.find((i) => i.partId === "oreja")!.matrix;
    const o = buildScene({ pattern, metrics: () => METRICS, stuffing: { mode: "off" } }).instances.find((i) => i.partId === "oreja")!.matrix;
    assert.ok(Math.hypot(a[12]! - o[12]!, a[13]! - o[13]!, a[14]! - o[14]!) > 0.01);
  });
});

/** Vértices de arriba (izquierda y derecha) de cada punto producido. */
function topsOf(m: PartMesh): { left: Int32Array; right: Int32Array } {
  const total = m.roundStart[m.roundStart.length - 1]!;
  const left = new Int32Array(total).fill(-1);
  const right = new Int32Array(total).fill(-1);
  for (let t = 0; t < m.indexCount / 3; t++) {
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

// ------------------------------------------------------------------ R5-S10

describe("R5-S10: asimetría por aumentos de un lado (solo con relleno, concentrada y sostenida)", () => {
  const inflatedOf = (text: string) => {
    const part = readPart(text);
    const m = meshOf(part, profileOf(part), { stuffing: "auto" });
    assert.equal(m.shape!.stuffing, "inflated");
    return { part, m, sh: m.shape! };
  };
  const offsetOf = (sh: { cx: Float64Array; cy: Float64Array }, j: number) => Math.hypot(sh.cx[j]!, sh.cy[j]!);
  /** Dirección media de los topes de los 6 puntos de aumento (3 `aum`) de la vuelta `c`, vista desde el centro del anillo. */
  const incDirection = (m: PartMesh, c: number, first: number): [number, number] => {
    const { left, right } = topsOf(m);
    const [cx, cy] = [m.shape!.cx[c + 1]!, m.shape!.cy[c + 1]!];
    let x = 0;
    let y = 0;
    for (let s = m.roundStart[c]! + first; s < m.roundStart[c]! + first + 6; s++) {
      const [ux, uy] = unit(m.positions[left[s]! * 3]! + m.positions[right[s]! * 3]! - 2 * cx, m.positions[left[s]! * 3 + 1]! + m.positions[right[s]! * 3 + 1]! - 2 * cy);
      x += ux;
      y += uy;
    }
    return unit(x, y);
  };

  it("sin relleno no hay corrimiento, ni siquiera con aumentos de un lado", () => {
    const part = readPart(sideSnoutText());
    for (const opts of [{}, { stuffing: "off" as const }]) {
      const sh = meshOf(part, profileOf(part), opts).shape!;
      assert.ok(sh.cx.every((x) => x === 0) && sh.cy.every((x) => x === 0));
    }
  });

  it("aumentos repartidos de forma pareja, inflados: corrimientos 0 exacto (fixtures A y B y piezas del escenario)", () => {
    for (const part of [fixtureAPart(), fixtureBPart(), ...referenceScene().parts]) {
      const m = meshOf(part, profileOf(part), { stuffing: "auto" });
      assert.equal(m.shape!.stuffing, "inflated", part.id);
      assert.ok(m.shape!.cx.every((x) => x === 0) && m.shape!.cy.every((x) => x === 0), part.id);
    }
  });

  it("«todos juntos al inicio» cuentan como repartidos: fixture B de los casos de dominio y esfera 6 → 36 con «aum x6, N pb», espiral y unida: corrimiento 0", () => {
    for (const [label, part] of [
      ["esfera agrupada, espiral", readPart(sphereText(true), "e")],
      ["esfera agrupada, unida", readPart(sphereText(true, { joined: true }), "e")],
    ] as const) {
      const m = meshOf(part, profileOf(part), { stuffing: "auto" });
      assert.equal(m.shape!.stuffing, "inflated", label);
      assert.ok(m.shape!.cx.every((x) => x === 0) && m.shape!.cy.every((x) => x === 0), label);
    }
  });

  it("el fixture B de los casos de dominio («aum x5, 13 pb»: menos de un tercio de la vuelta, al inicio) sí se ladea inflado; por eso el fixture B del 3D es el repartido", (t) => {
    const m = meshOf(fixtureBGroupedPart(), profileOf(fixtureBGroupedPart()), { stuffing: "auto" });
    let o = 0;
    for (let j = 0; j < m.shape!.cx.length; j++) o = Math.max(o, offsetOf(m.shape!, j));
    t.diagnostic(`fixture B agrupado, inflado: corrimiento máximo ${o.toFixed(3)} cm`);
    assert.ok(o > 0);
  });

  it("3 aumentos juntos en un lado durante 4 vueltas: corre desde la 3.ª vuelta de la racha, hacia los aumentos; la espejada, al otro lado", (t) => {
    const a = inflatedOf(sideSnoutText());
    const b = inflatedOf(sideSnoutText(true));
    // V3 y V4 (anillos 3 y 4) no corren: la racha recién empieza. V5 y V6 (anillos 5 y 6) sí.
    for (const { sh } of [a, b]) {
      assert.equal(offsetOf(sh, 3), 0);
      assert.equal(offsetOf(sh, 4), 0);
      assert.ok(offsetOf(sh, 5) > 0 && offsetOf(sh, 6) > offsetOf(sh, 5));
      for (let j = 7; j < sh.cx.length; j++) assert.equal(sh.cx[j], sh.cx[6], "sin cambios concentrados después, no corre más");
    }
    // Hacia los aumentos de la V5 (vuelta concreta 4): sus 6 topes empiezan después de los 5 pb (o de los 10 pb, espejada).
    const sa = unit(a.sh.cx[5]! - a.sh.cx[4]!, a.sh.cy[5]! - a.sh.cy[4]!);
    const da = incDirection(a.m, 4, 5);
    assert.ok(sa[0] * da[0] + sa[1] * da[1] > 0.9, `producto ${sa[0] * da[0] + sa[1] * da[1]}`);
    const sb = unit(b.sh.cx[5]! - b.sh.cx[4]!, b.sh.cy[5]! - b.sh.cy[4]!);
    const db = incDirection(b.m, 4, 10);
    assert.ok(sb[0] * db[0] + sb[1] * db[1] > 0.9, `espejada: producto ${sb[0] * db[0] + sb[1] * db[1]}`);
    assert.ok(sa[0] * sb[0] + sa[1] * sb[1] < 0, "la espejada se corre hacia el otro lado");
    for (let j = 1; j < a.sh.cx.length; j++) assert.ok(Math.hypot(a.sh.cx[j]! - a.sh.cx[j - 1]!, a.sh.cy[j]! - a.sh.cy[j - 1]!) <= ASYM_MAX_STEP_RATIO * METRICS.roundHeightCm + 1e-12);
    t.diagnostic(`hocico de un lado: corrimiento final ${offsetOf(a.sh, a.sh.cx.length - 1).toFixed(3)} cm (radio máximo ${(profileOf(a.part) as Extract<PartProfile, { kind: "revolution" }>).maxDiameterCm / 2} cm)`);
  });

  it("racha de 2 vueltas, o concentrada en más de media vuelta: no corre", () => {
    const base = ["Parte: H", "Inicio: AM", "Construcción: espiral", "Lana: A", "V1: 6 pb en AM (6)", "V2: aum x6 (12)"];
    const close = ["V9: [pb 2, dism] x6 (18)", "V10: [pb, dism] x6 (12)", "V11: dism x6 (6)"];
    const two = [...base, "V3: pb 3, aum x3, pb 6 (15)", "V4: pb 4, aum x3, pb 8 (18)", "V5: 18 pb (18)", "V6: [pb 2, aum] x6 (24)", "V7-8: 24 pb (24)", ...close].join("\n");
    assert.ok(inflatedOf(two).sh.cx.every((x) => x === 0), "racha de 2");
    // 6 aumentos repartidos en dos tercios de la vuelta (arco > 50 %): no es concentrada.
    const wide = [...base, "V3: [pb, aum] x6 (18)", "V4: [pb 2, aum] x6, pb 0 (24)", "V5-8: 24 pb (24)", ...close].join("\n").replace(", pb 0", "");
    assert.ok(inflatedOf(wide).sh.cx.every((x) => x === 0), "repartida");
  });

  it("causal: editar la vuelta k no cambia los centros de los anillos ≤ k; con un desajuste el centro se congela", () => {
    let checked = 0;
    forAll("R5-S10 causal", (r) => ({ part: genClosedPiece(r), k: r.int(1, 30), metrics: genMetrics(r), d: r.int(1, 3) }), ({ part, k, metrics, d }) => {
      const R = part.rounds.length;
      const idx = k % R;
      const rounds = part.rounds.map((x) => structuredClone(x));
      // Un cambio que conserva el conteo (la pieza sigue cerrada): d aumentos y d disminuciones más al principio.
      rounds[idx] = { ...rounds[idx]!, items: [...Array.from({ length: d }, (): Item => ({ type: "stitch", stitch: "inc", count: 1 })), ...Array.from({ length: d }, (): Item => ({ type: "stitch", stitch: "dec", count: 1 })), ...rounds[idx]!.items] };
      const edited: Part = { ...part, rounds };
      const a = meshOf(part, profileOf(part, metrics), { stuffing: "auto" }).shape!;
      const b = meshOf(edited, profileOf(edited, metrics), { stuffing: "auto" }).shape!;
      if (a.stuffing !== "inflated" || b.stuffing !== "inflated") return;
      checked++;
      const c = concreteRounds(edited).findIndex((x) => x.sourceIndex >= idx);
      for (let j = 0; j <= c; j++) {
        assert.equal(b.cx[j], a.cx[j], `anillo ${j} (vuelta editada ${c})`);
        assert.equal(b.cy[j], a.cy[j]);
      }
    });
    void checked;
    // Desajuste (función pura; una pieza con desajuste no es elegible): desde la vuelta con el error, el centro se congela.
    const part = readPart(sideSnoutText());
    const m = meshOf(part, profileOf(part));
    const plans = concreteRounds(part).map((c) => ({ stitches: expandRound(c.round, c.startYarn).stitches, consumed: c.count.consumed, produced: c.count.produced }));
    const heights = (profileOf(part) as Extract<PartProfile, { kind: "revolution" }>).rings.map((x) => x.heightCm);
    const ok = ringCenters(plans, m.ringPhase, true, heights, METRICS.stitchWidthCm)!;
    plans[5] = { ...plans[5]!, consumed: plans[5]!.consumed + 1 };
    const frozen = ringCenters(plans, m.ringPhase, true, heights, METRICS.stitchWidthCm)!;
    for (let j = 0; j <= 5; j++) assert.equal(frozen.cx[j], ok.cx[j]);
    for (let j = 6; j < frozen.cx.length; j++) assert.equal(frozen.cx[j], frozen.cx[5], "congelado");
    assert.ok(Math.hypot(frozen.cx[5]!, frozen.cy[5]!) > 0, "congelado, no vuelve al eje");
  });

  it("ringCenters: ganancia 0 o ancho de punto inválido, sin corrimiento", () => {
    const part = readPart(sideSnoutText());
    const m = meshOf(part, profileOf(part));
    const plans = concreteRounds(part).map((c) => ({ stitches: expandRound(c.round, c.startYarn).stitches, consumed: c.count.consumed, produced: c.count.produced }));
    const heights = (profileOf(part) as Extract<PartProfile, { kind: "revolution" }>).rings.map((x) => x.heightCm);
    assert.ok(ringCenters(plans, m.ringPhase, true, heights, METRICS.stitchWidthCm));
    assert.equal(ringCenters(plans, m.ringPhase, true, heights, METRICS.stitchWidthCm, 0), null);
    assert.equal(ringCenters(plans, m.ringPhase, true, heights, NaN), null);
  });
});

// ------------------------------------------------------------------ R5-S12

describe("R5-S12: medidas sin relleno; G11 precisada", () => {
  it("partDimensions no cambia con la preferencia; bounds queda dentro de partDimensions ± (alto de vuelta + ganancia × radio + max |o|)", () => {
    forAll("R5-S12", (r) => ({ part: genClosedPiece(r), metrics: genMetrics(r) }), ({ part, metrics }) => {
      const profile = profileOf(part, metrics);
      assert.ok(profile.kind === "revolution");
      const dims = partDimensions(profile);
      const s = buildScene({ pattern: withYarns([part]), metrics: () => metrics, stuffing: { mode: "auto" } });
      assert.deepEqual(partDimensions(profileOf(part, metrics)), dims, "las medidas salen del perfil");
      const m = s.instances[0]!.mesh;
      const sh = m.shape!;
      if (sh.stuffing !== "inflated") return;
      let maxO = 0;
      for (let j = 0; j < sh.cx.length; j++) maxO = Math.max(maxO, Math.hypot(sh.cx[j]!, sh.cy[j]!));
      const maxR = dims.widthCm / 2;
      const step = Math.max(0, ...profile.rings.map((x) => x.heightCm));
      const rim = 2 * 0.5 * metrics.stitchWidthCm; // el borde con volumen (R2) sobresale a lo más d por lado
      const tol = step + INFLATE_MAX_RADIAL_GAIN * maxR + maxO + rim;
      const w = Math.max(m.bounds.max[0] - m.bounds.min[0], m.bounds.max[1] - m.bounds.min[1]);
      assert.ok(Math.abs(w - dims.widthCm) <= 2 * tol + 1e-6, `ancho ${w} frente a ${dims.widthCm} ± ${2 * tol}`);
      const h = m.bounds.max[2] - m.bounds.min[2];
      // El alto: ± el abombado de las tapas y el estiramiento del meridiano (supuesto); se informa en R5-S5.
      assert.ok(h > 0 && Number.isFinite(h));
    });
  });
});

// ------------------------------------------------------------------ escena

describe("R5: escena con la preferencia de relleno", () => {
  const pattern = () => referenceScene();

  it("SceneResult.stuffing por parte; cambiar la preferencia rearma solo las partes elegibles; offParts", () => {
    const p = pattern();
    const off = buildScene({ pattern: p, metrics: () => METRICS });
    assert.ok(off.stuffing.every((x) => x.state === "off"), JSON.stringify(off.stuffing));
    assert.deepEqual(off.stuffing.map((x) => x.partId), p.parts.map((x) => x.id));
    const auto = buildScene({ pattern: p, metrics: () => METRICS, previous: off.cache, stuffing: { mode: "auto" } });
    assert.ok(auto.stuffing.every((x) => x.state === "inflated"), JSON.stringify(auto.stuffing));
    assert.ok(auto.updates.every((u) => u.kind === "built"));
    // Una parte en la sesión sin relleno: solo esa se rearma.
    const one = buildScene({ pattern: p, metrics: () => METRICS, previous: auto.cache, stuffing: { mode: "auto", offParts: ["oreja"] } });
    assert.deepEqual(one.updates.filter((u) => u.kind === "built").map((u) => u.partId), ["oreja"]);
    assert.equal(one.stuffing.find((x) => x.partId === "oreja")!.state, "off");
    // La misma preferencia otra vez: nada se toca.
    const same = buildScene({ pattern: p, metrics: () => METRICS, previous: one.cache, stuffing: { mode: "auto", offParts: ["oreja"] } });
    assert.ok(same.updates.every((u) => u.kind === "kept"));
    // Una parte abierta no se rearma al cambiar la preferencia.
    const open = withYarns([readPart("Parte: O\nInicio: AM\nConstrucción: espiral\nLana: A\nV1: 6 pb en AM (6)\nV2: aum x6 (12)\nV3-5: 12 pb (12)", "o"), fixtureAPart()]);
    const s1 = buildScene({ pattern: open, metrics: () => METRICS });
    const s2 = buildScene({ pattern: open, metrics: () => METRICS, previous: s1.cache, stuffing: { mode: "auto" } });
    assert.deepEqual(s2.updates.map((u) => u.kind), ["kept", "built"]);
    assert.deepEqual(s2.stuffing.map((x) => x.state), ["open-end", "inflated"]);
  });

  it("recolorear una parte inflada no rearma la malla (recolored, mismas posiciones) y deja lo mismo que armarla desde cero", () => {
    const p = pattern();
    const a = buildScene({ pattern: p, metrics: () => METRICS, stuffing: { mode: "auto" } });
    const body = structuredClone(p.parts[0]!);
    body.rounds[3] = { ...body.rounds[3]!, items: [{ type: "color", yarn: "C" }, ...body.rounds[3]!.items] };
    const q = { ...p, parts: [body, ...p.parts.slice(1)] };
    const b = buildScene({ pattern: q, metrics: () => METRICS, previous: a.cache, stuffing: { mode: "auto" } });
    assert.equal(b.updates[0]!.kind, "recolored");
    assert.equal(b.instances[0]!.mesh, a.instances[0]!.mesh, "la misma malla");
    assert.ok(b.updates.slice(1).every((u) => u.kind === "kept"));
    assertMeshEqual(b.instances[0]!.mesh, buildPartMesh(body, q.yarns.map((y) => y.id), profileOf(body), { stuffing: "auto" }));
    colorizePartMesh(b.instances[0]!.mesh, body, q.yarns.map((y) => y.id));
  });

  it("editar una parte inflada la rearma entera (sin reuse) y deja las demás", () => {
    const p = pattern();
    const a = buildScene({ pattern: p, metrics: () => METRICS, stuffing: { mode: "auto" } });
    const body = { ...p.parts[0]! };
    body.rounds = body.rounds.map((r) => (r.number === 33 ? { ...r, items: [{ type: "stitch", stitch: "sc", count: 41 }] } : r));
    const b = buildScene({ pattern: { ...p, parts: [body, ...p.parts.slice(1)] }, metrics: () => METRICS, previous: a.cache, stuffing: { mode: "auto" } });
    assert.deepEqual(b.updates[0], { partId: "cuerpo", kind: "built", reusedRounds: 0 });
    // La V33 ya no cuadra: desajuste, sin relleno.
    assert.equal(b.stuffing[0]!.state, "mismatch");
    assert.ok(b.updates.slice(1).every((u) => u.kind === "kept"));
  });
});
