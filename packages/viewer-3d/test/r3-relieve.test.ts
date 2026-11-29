/**
 * R3, "punto bajo convincente" (plan de realismo 3D; `docs/referencia-pb-3d.md` §1.2, §1.4 y §2):
 *
 * - campo de alturas del pb por el derecho (puro): periódico en u, continuo en el borde de v, valores en rango, fila
 *   de lazadas E3 más alta que el fondo E0, V abierta hacia arriba, surco más bajo que las hebras, cabos presentes;
 * - cavidad derivada del campo; texturas con la fila 0 en v = 0;
 * - deriva de la espiral: cizalle u' = u + lean × (v − 0,5), espejo para zurdas y para una pieza del revés, y con
 *   lean 0 el campo es idéntico al sin cizalle (hoy `SPIRAL_LEAN_STITCHES_PER_ROUND` = 0);
 * - semilla por punto (`seed`): determinista desde parte, vuelta y punto; la misma en todos los vértices de un punto y
 *   de su borde; estable bajo `limit` (G7) y `reuse` (G12); recolorear no la toca ni la sube;
 * - material: atributo `seed`, parallax solo en `"relief"`, cavidad como `aoMap` en el material extendido y en el base.
 *
 *   SEED=7 node --test test/r3-relieve.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import * as THREE from "three";
import { buildPartMesh, buildScene, colorizePartMesh, seedSalt, stitchSeed, type PartMesh } from "../src/index.ts";
import { meshLayoutOf, reusedRoundsOf } from "../src/mesh.ts";
import {
  CAVITY_OCCLUSION_INTENSITY,
  PARALLAX_ENABLED,
  PB_FLOOR_H,
  PB_GROOVE_H,
  PB_LEG_BOTTOM,
  PB_LEG_TOP,
  PB_LEG_H,
  PB_LEG_WIDTH_BOTTOM,
  PB_LEG_WIDTH_TOP,
  PB_TOP_LOOPS_V,
  PLY_COUNT,
  PLY_DEPTH,
  PLY_LAY_DEG,
  PROGRAM_CACHE_KEYS,
  PartBuffers,
  SPIRAL_LEAN_STITCHES_PER_ROUND,
  STITCH_NORMAL_MAP_SIZE,
  createBaseMaterial,
  createFiberMaterial,
  createStitchFieldMap,
  createStitchNormalMap,
  createThreeRenderer,
  createYarnTable,
  spiralLean,
  stitchCavity,
  stitchAtlasLayout,
  stitchFieldData,
  stitchHeightAt,
  stitchHeightField,
  stitchLocation,
} from "../src/three/index.ts";
import { fakeGl } from "./support/fake-gl.ts";
import { METRICS, assertMeshPrefix, fixtureAPart, forAll, genSavable, profileOf, readPart, roundPieceText, withYarns } from "./support/fixtures.ts";

const YARNS = ["A", "B", "C"];
const N = 128;
const at = (h: Float32Array, n: number, u: number, v: number): number => h[Math.min(n - 1, Math.floor(v * n)) * n + Math.min(n - 1, Math.floor(u * n))]!;

/** Mayor diferencia entre texeles vecinos dentro de la textura (sin cruzar el borde). */
function interiorStep(h: Float32Array, n: number): number {
  let m = 0;
  for (let y = 0; y < n; y++)
    for (let x = 0; x + 1 < n; x++) {
      m = Math.max(m, Math.abs(h[y * n + x + 1]! - h[y * n + x]!));
      if (y + 1 < n) m = Math.max(m, Math.abs(h[(y + 1) * n + x]! - h[y * n + x]!));
    }
  return m;
}

describe("campo de alturas del pb por el derecho (R3, referencia §1.2)", () => {
  const h = stitchHeightField(N);

  it("valores finitos en rango [0, 1], con el fondo E0 como mínimo", () => {
    let min = Infinity;
    let max = -Infinity;
    for (const x of h) {
      assert.ok(Number.isFinite(x));
      min = Math.min(min, x);
      max = Math.max(max, x);
    }
    assert.ok(min >= PB_FLOOR_H - 1e-6 && max <= 1, `${min} … ${max}`);
  });

  it("periódico en u (y en v): el valor en u y en u + 1 es el mismo, y el borde empalma sin salto", () => {
    forAll(
      "periodo",
      (r) => ({ u: r.next(), v: r.next(), k: r.int(-3, 3), m: r.int(-3, 3) }),
      ({ u, v, k, m }) => {
        assert.ok(Math.abs(stitchHeightAt(u, v) - stitchHeightAt(u + k, v)) < 1e-9, `u ${u} + ${k}`);
        assert.ok(Math.abs(stitchHeightAt(u, v) - stitchHeightAt(u, v + m)) < 1e-9, `v ${v} + ${m}`);
      },
    );
    const step = interiorStep(h, N);
    for (let y = 0; y < N; y++) assert.ok(Math.abs(h[y * N]! - h[y * N + N - 1]!) <= step + 1e-6, `fila ${y}: salto en u`);
    // Continuo en el borde de v: la fila E3 de una vuelta empalma con la base de la siguiente.
    for (let x = 0; x < N; x++) assert.ok(Math.abs(h[x]! - h[(N - 1) * N + x]!) <= step + 1e-6, `columna ${x}: salto en v`);
  });

  it("simétrico entre las dos hebras de la V (E2 es el espejo de E1); los cabos, con la misma torsión en las dos, solo lo rompen dentro de su amplitud", () => {
    const smooth = stitchHeightField(N, { plies: 0 });
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) assert.ok(Math.abs(smooth[y * N + x]! - smooth[y * N + (N - 1 - x)]!) < 1e-5);
    const amp = PLY_DEPTH * (PB_LEG_H - PB_FLOOR_H) + 1e-5;
    let asym = 0;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) asym = Math.max(asym, Math.abs(h[y * N + x]! - h[y * N + (N - 1 - x)]!));
    assert.ok(asym > 0 && asym <= amp, `asimetría ${asym} (tope ${amp})`);
  });

  it("tela densa: menos del 25 % del punto queda en el fondo E0, y el máximo del campo es la cresta de las patas", () => {
    for (const n of [N, STITCH_NORMAL_MAP_SIZE]) {
      const f = n === N ? h : stitchHeightField(n);
      let floor = 0;
      let max = 0;
      for (const x of f) {
        if (x < PB_FLOOR_H + 0.01) floor++;
        max = Math.max(max, x);
      }
      assert.ok(floor / f.length < 0.25, `${n}²: fondo ${(100 * floor) / f.length} %`);
      assert.ok(max <= PB_LEG_H + 1e-6 && max > PB_LEG_H - 0.005, `${n}²: máximo ${max}`);
    }
  });

  it("las patas se ensanchan hacia arriba: arriba casi tocan a las del punto vecino (a 0,08) y abajo se funden", () => {
    assert.ok(PB_LEG_WIDTH_TOP > PB_LEG_WIDTH_BOTTOM);
    // Borde exterior de la pata izquierda arriba y de la derecha del punto vecino (corrida un punto).
    const gap = PB_LEG_TOP[0] - PB_LEG_WIDTH_TOP / 2 - (1 - PB_LEG_TOP[0] + PB_LEG_WIDTH_TOP / 2 - 1);
    assert.ok(Math.abs(gap - 0.08) < 1e-9, `separación ${gap}`);
    // Abajo, entre las dos patas (sobre el vértice) no hay fondo.
    for (const v of [0.12, 0.18]) assert.ok(stitchHeightAt(0.5, v, { plies: 0 }) > PB_FLOOR_H + 0.3, `v ${v}`);
  });

  it("la fila de lazadas del tope (E3) es más alta que el fondo (E0)", () => {
    const floor = stitchHeightAt(0.02, 0.45);
    assert.ok(Math.abs(floor - PB_FLOOR_H) < 1e-9, `fondo ${floor}`);
    for (const u of [0.1, 0.25, 0.4, 0.6, 0.75, 0.9]) assert.ok(stitchHeightAt(u, PB_TOP_LOOPS_V + 0.02) > floor + 0.25, `E3 en u = ${u}`);
  });

  it("la V se abre hacia arriba: la cresta de cada hebra se aleja del centro al subir (fila 0 = v 0, flipY falso)", () => {
    const smooth = stitchHeightField(N, { plies: 0 });
    const crest = (v: number, from: number, to: number): number => {
      let best = -1;
      let bu = 0;
      for (let x = Math.floor(from * N); x < Math.floor(to * N); x++) {
        const val = at(smooth, N, (x + 0.5) / N, v);
        if (val > best) [best, bu] = [val, (x + 0.5) / N];
      }
      return bu;
    };
    const lowL = crest(0.22, 0, 0.5);
    const highL = crest(0.55, 0, 0.5);
    const lowR = crest(0.22, 0.5, 1);
    const highR = crest(0.55, 0.5, 1);
    assert.ok(highL < lowL - 0.05, `izquierda ${lowL} → ${highL}`);
    assert.ok(highR > lowR + 0.05, `derecha ${lowR} → ${highR}`);
    // Abajo las dos hebras están más cerca que arriba: una V, no una Λ (que sería la π del revés).
    assert.ok(highR - highL > lowR - lowL + 0.1);
    const tex = createStitchNormalMap(16);
    assert.equal(tex.flipY, false);
  });

  it("el surco (E4) entre las hebras queda más bajo que las hebras", () => {
    for (const v of [0.25, 0.4, 0.55]) {
      const groove = stitchHeightAt(0.5, v);
      // Eje de la hebra izquierda a esa altura.
      const t = (v - PB_LEG_BOTTOM[1]) / (PB_LEG_TOP[1] - PB_LEG_BOTTOM[1]);
      const legU = PB_LEG_BOTTOM[0] + t * (PB_LEG_TOP[0] - PB_LEG_BOTTOM[0]);
      const leg = stitchHeightAt(legU, v, { plies: 0 });
      assert.ok(groove < leg - 0.3, `v ${v}: surco ${groove}, hebra ${leg}`);
      assert.ok(groove <= Math.max(PB_GROOVE_H, PB_FLOOR_H) + 0.05, `v ${v}: surco ${groove}`);
    }
  });

  it("cabos: PLY_COUNT cabos de baja amplitud con estrías en hélice (cruzan la hebra en diagonal); sin cabos, la hebra es lisa", () => {
    // Cortes perpendiculares al eje de la hebra izquierda en dos alturas. El cociente de alturas sobre el fondo (con
    // cabos / lisa) marca las estrías; cada mínimo cae donde lo predice la hélice: N (s + a lo largo × tan(lay) / r + 1) / 2
    // entero, con s la distancia al eje en radios. Solo la mitad de afuera (lejos del surco y de la otra pata).
    const A = 0.9;
    const [bx, by] = PB_LEG_BOTTOM;
    const [tx, ty] = PB_LEG_TOP;
    const dx = tx - bx;
    const dy = (ty - by) * A;
    const len = Math.hypot(dx, dy);
    const [nx, ny] = [-dy / len, dx / len];
    const lay = Math.tan((PLY_LAY_DEG * Math.PI) / 180);
    const firstGroove: number[] = [];
    for (const t0 of [0.45, 0.7]) {
      const r = PB_LEG_WIDTH_BOTTOM / 2 + ((PB_LEG_WIDTH_TOP - PB_LEG_WIDTH_BOTTOM) / 2) * t0;
      const along = t0 * len;
      const [cx, cy] = [bx + t0 * dx, by * A + t0 * dy];
      const xs: number[] = [];
      const q: number[] = [];
      const lisa: number[] = [];
      for (let i = 0; i <= 600; i++) {
        const sr = -0.3 + (1.2 * i) / 600;
        const [u, v] = [cx + sr * r * nx, (cy + sr * r * ny) / A];
        const h0 = stitchHeightAt(u, v, { plies: 0 }) - PB_FLOOR_H;
        xs.push(sr);
        lisa.push(h0);
        q.push((stitchHeightAt(u, v) - PB_FLOOR_H) / h0);
      }
      let crests = 0;
      for (let i = 1; i + 1 < lisa.length; i++) if (lisa[i]! > lisa[i - 1]! && lisa[i]! >= lisa[i + 1]!) crests++;
      assert.ok(crests <= 1, "sin cabos: a lo más una cresta");
      const minima: number[] = [];
      for (let i = 1; i + 1 < q.length; i++) if (q[i]! < q[i - 1]! && q[i]! <= q[i + 1]!) minima.push(xs[i]!);
      assert.ok(minima.length >= 2, `t ${t0}: ${minima.length} estrías`);
      for (const m of minima) {
        const phase = (PLY_COUNT * (m + (along * lay) / r + 1)) / 2;
        assert.ok(Math.abs(phase - Math.round(phase)) < 0.06, `t ${t0}: estría en s = ${m}, fase ${phase}`);
      }
      for (let k = 1; k < minima.length; k++) assert.ok(Math.abs(minima[k]! - minima[k - 1]! - 2 / PLY_COUNT) < 0.03, "separación de un cabo");
      const lo = Math.min(...q);
      assert.ok(lo >= 1 - PLY_DEPTH - 1e-9 && lo < 1 - PLY_DEPTH / 2, `amplitud baja: ${lo}`);
      firstGroove.push(minima[0]!);
    }
    // En diagonal: la estría se corre a lo ancho al avanzar por la hebra.
    assert.ok(Math.abs(firstGroove[0]! - firstGroove[1]!) > 0.02, `misma posición en las dos alturas: ${firstGroove}`);
  });

  it("cavidad: en [0, 1], más oscura en el fondo y el surco que en la cresta de las hebras", () => {
    const smooth = stitchHeightField(N);
    const ao = stitchCavity(smooth, N);
    for (const x of ao) assert.ok(x >= 0 && x <= 1);
    const crest = at(ao, N, (PB_LEG_BOTTOM[0] + PB_LEG_TOP[0]) / 2, (PB_LEG_BOTTOM[1] + PB_LEG_TOP[1]) / 2);
    assert.ok(at(ao, N, 0.02, 0.45) < crest - 0.1, "fondo");
    assert.ok(at(ao, N, 0.5, 0.4) < crest - 0.1, "surco");
  });

  it("texturas: normales RGBA y campo RGBA (cavidad, altura y, desde R4, dirección de la hebra) del mismo tamaño (el atlas de R4), generados una vez por proceso", () => {
    const a = stitchFieldData(32, 0.37);
    const b = stitchFieldData(32, 0.37);
    assert.equal(b.ms, 0, "la segunda vez viene de la memoria");
    assert.equal(a.normals, b.normals);
    assert.equal(a.field, b.field);
    const field = createStitchFieldMap(32, 0.37);
    assert.equal(field.format, THREE.RGBAFormat);
    assert.equal(field.flipY, false);
    assert.equal(field.wrapS, THREE.RepeatWrapping);
    // R4: atlas de 32 de ancho por `rows` filas (punto, guardas y borde), con repeat.y = 32 / rows.
    assert.equal(a.rows, stitchAtlasLayout(32).rows);
    assert.equal((field.image.data as Uint8Array).length, 32 * a.rows * 4);
    assert.equal(field.repeat.y, 32 / a.rows);
    assert.equal(STITCH_NORMAL_MAP_SIZE, 256);
    // En el fondo plano, la normal apunta hacia afuera de la tela y la altura del parallax es 0.
    const n = createStitchNormalMap(32).image.data as Uint8Array;
    const k = (Math.floor(0.45 * 32) * 32 + 0) * 4;
    assert.deepEqual([n[k], n[k + 1], n[k + 2]], [128, 128, 255]);
    assert.equal((createStitchFieldMap(32).image.data as Uint8Array)[(Math.floor(0.45 * 32) * 32) * 4 + 1], 0);
  });
});

describe("constantes de R3: cada cifra con su marca (regla de oro 6)", () => {
  it("las del pb, los cabos, la semilla y la deriva son supuestos con su pregunta de la referencia §5; las de cavidad y parallax, valores iniciales", () => {
    const src = readFileSync(new URL("../src/three/constants.ts", import.meta.url), "utf8");
    // Hasta la sección de R4 (que tiene su propia prueba en `r4-material.test.ts`).
    const r3 = src.slice(src.indexOf("Relieve del punto bajo por el derecho (R3)"), src.indexOf("Material y halo (R4)"));
    const docs = r3.match(/\/\*\*[\s\S]*?\*\/\s*export const \w+/g) ?? [];
    assert.ok(docs.length >= 30, `${docs.length} constantes`);
    for (const raw of docs) {
      const d = raw.replace(/\s*\n\s*\*\s*/g, " ");
      const name = d.match(/export const (\w+)$/)![1]!;
      if (/^(PB_|PLY_|STITCH_SEED_|SPIRAL_LEAN)/.test(name)) {
        assert.match(d, /\(referencia-pb-3d §5,\s+preguntas?\s+\d/, name);
        assert.match(d, /Supuesto, validar con fotos|Valor inicial; validar con fotos \(referencia-pb-3d §5/, name);
      }
      // R4 revisó las "calibrar en R4": las que no cambiaron quedan como "validar con fotos" (enmienda RR4-12).
      else assert.match(d, /Valor inicial; validar con fotos \(referencia-pb-3d §5|Valor inicial, calibrar en R7|Medición en el README/, name);
      assert.doesNotMatch(d, /calibrar en R4/, name);
    }
  });
});

describe("deriva de la espiral (R3, referencia §2): infraestructura con 0 por defecto", () => {
  it("hoy no se dibuja deriva: la constante vale 0 y el campo es el mismo que sin cizalle", () => {
    assert.equal(SPIRAL_LEAN_STITCHES_PER_ROUND, 0);
    assert.equal(spiralLean(SPIRAL_LEAN_STITCHES_PER_ROUND, { handedness: "left", insideOut: true }), 0);
    assert.deepEqual(stitchHeightField(32, { lean: 0 }), stitchHeightField(32));
    assert.deepEqual(stitchFieldData(32, 0).normals, stitchFieldData(32).normals);
  });

  it("zurda y del revés invierten el signo; las dos juntas lo dejan igual", () => {
    forAll(
      "signo",
      (r) => r.next() * 0.6 - 0.3,
      (lean) => {
        if (lean === 0) return;
        assert.equal(spiralLean(lean), lean);
        assert.equal(spiralLean(lean, { handedness: "right" }), lean);
        assert.equal(spiralLean(lean, { handedness: "left" }), -lean);
        assert.equal(spiralLean(lean, { insideOut: true }), -lean);
        assert.equal(spiralLean(lean, { handedness: "left", insideOut: true }), lean);
      },
    );
    assert.equal(spiralLean(Number.NaN, { handedness: "left" }), 0);
  });

  it("cizalle u' = u + lean × (v − 0,5): el centro de la vuelta no se mueve, y la zurda dibuja el espejo", () => {
    forAll(
      "cizalle",
      (r) => ({ u: r.next(), v: r.next(), lean: 0.05 + r.next() * 0.25 }),
      ({ u, v, lean }) => {
        const sheared = stitchHeightAt(u, v, { lean });
        assert.ok(Math.abs(sheared - stitchHeightAt(u + lean * (v - 0.5), v)) < 1e-9);
        // Espejo: con el signo invertido, el campo es el reflejo en u (el pb sin cabos es simétrico).
        const plain = stitchHeightAt(u, v, { lean, plies: 0 });
        const mirrored = stitchHeightAt(1 - u, v, { lean: spiralLean(lean, { handedness: "left" }), plies: 0 });
        assert.ok(Math.abs(plain - mirrored) < 1e-6, `u ${u} v ${v}`);
      },
      100,
    );
    assert.equal(stitchHeightAt(0.3, 0.5, { lean: 0.2 }), stitchHeightAt(0.3, 0.5), "en v = 0,5 no hay corrimiento");
    assert.notDeepEqual(stitchHeightField(32, { lean: 0.2 }), stitchHeightField(32));
  });
});

/** Vuelta concreta y punto dentro de la vuelta de cada vértice, por sus triángulos. */
function seedsByStitch(mesh: PartMesh): Map<number, Set<number>> {
  const out = new Map<number, Set<number>>();
  for (let t = 0; t < mesh.indexCount / 3; t++) {
    const st = mesh.faceStitch[t]!;
    let s = out.get(st);
    if (!s) out.set(st, (s = new Set()));
    for (let k = 0; k < 3; k++) s.add(mesh.seed[mesh.indices[t * 3 + k]!]!);
  }
  return out;
}

describe("semilla por punto (R3, atributo `seed`)", () => {
  it("determinista, en 0 … 255 y bien repartida", () => {
    const salt = seedSalt("cabeza");
    assert.equal(salt, seedSalt("cabeza"));
    assert.notEqual(salt, seedSalt("oreja"));
    const seen = new Set<number>();
    for (let c = 0; c < 40; c++)
      for (let s = 0; s < 60; s++) {
        const x = stitchSeed(salt, c, s);
        assert.equal(x, stitchSeed(salt, c, s));
        assert.ok(Number.isInteger(x) && x >= 0 && x <= 255);
        seen.add(x);
      }
    assert.ok(seen.size > 200, `${seen.size} valores distintos`);
  });

  it("todos los vértices de un punto (también los de su borde) llevan la semilla de su parte, vuelta y punto", () => {
    forAll(
      "semilla de la malla",
      (r) => genSavable(r),
      (doc) => {
        for (const part of doc.parts) {
          const mesh = buildPartMesh(part, doc.yarns.map((y) => y.id), profileOf(part));
          const salt = seedSalt(part.id);
          for (const [stitch, seeds] of seedsByStitch(mesh)) {
            const loc = stitchLocation(mesh, stitch)!;
            assert.deepEqual([...seeds], [stitchSeed(salt, loc.roundIndex, loc.stitchInRound)], `${part.id} punto ${stitch}`);
          }
        }
      },
      60,
    );
  });

  it("G7: la malla parcial tiene la misma semilla en su prefijo; el borde de la vuelta a medias lleva la de sus puntos", () => {
    const part = fixtureAPart();
    const full = buildPartMesh(part, YARNS, profileOf(part));
    forAll(
      "semilla con limit",
      (r) => ({ roundsDone: r.int(0, full.roundStart.length - 1), stitchesDone: r.int(0, 40) }),
      (limit) => {
        const partial = buildPartMesh(part, YARNS, profileOf(part), { limit });
        assertMeshPrefix(partial, full, JSON.stringify(limit));
        const v = meshLayoutOf(partial).stitchVertexCount;
        assert.deepEqual(partial.seed.subarray(0, v), full.seed.subarray(0, v));
        for (const [stitch, seeds] of seedsByStitch(partial)) assert.equal(seeds.size, 1, `punto ${stitch}`);
      },
      60,
    );
  });

  it("G12: con `reuse` la semilla es la de armar desde cero; con otra `id` no se copia el prefijo", () => {
    const part = readPart(roundPieceText("Cabeza", 6, 6, 4), "cabeza");
    const old = buildPartMesh(part, YARNS, profileOf(part));
    const edited = structuredClone(part);
    edited.rounds.at(-1)!.items = [{ type: "stitch", stitch: "sc", count: 36 }];
    const reused = buildPartMesh(edited, YARNS, profileOf(edited), { reuse: { mesh: old, fromRound: 6 } });
    assert.ok(reusedRoundsOf(reused) > 0);
    assert.deepEqual(reused.seed, buildPartMesh(edited, YARNS, profileOf(edited)).seed);
    const renamed = { ...edited, id: "otra" };
    const fromOther = buildPartMesh(renamed, YARNS, profileOf(renamed), { reuse: { mesh: old, fromRound: 6 } });
    assert.equal(reusedRoundsOf(fromOther), 0, "la sal de la semilla es parte de la clave de reutilización");
    assert.deepEqual(fromOther.seed, buildPartMesh(renamed, YARNS, profileOf(renamed)).seed);
    assert.notDeepEqual(fromOther.seed, reused.seed);
  });

  it("recolorear no cambia la semilla ni la sube (solo el rango de `yarn`, CA4-P1/P8/P10)", () => {
    const part = readPart(roundPieceText("Cabeza", 6, 4, 3), "cabeza");
    const mesh = buildPartMesh(part, YARNS, profileOf(part));
    const seeds = mesh.seed.slice();
    const b = new PartBuffers(mesh);
    const seedAttr = b.geometry.getAttribute("seed") as THREE.BufferAttribute;
    const version = seedAttr.version;
    const ranges = structuredClone(seedAttr.updateRanges);
    const recolored = structuredClone(part);
    recolored.rounds[3]!.items = [{ type: "color", yarn: "B" }, ...recolored.rounds[3]!.items];
    const range = colorizePartMesh(mesh, recolored, YARNS);
    assert.ok(range.to > range.from);
    assert.deepEqual(mesh.seed, seeds);
    b.writeYarnRange(range.from, range.to);
    assert.equal(seedAttr.version, version, "`seed` no sube de versión");
    assert.deepEqual(seedAttr.updateRanges, ranges, "sin rango nuevo en `seed`");
  });

  it("los atributos reservados llevan la semilla de la malla", () => {
    const mesh = buildPartMesh(fixtureAPart(), YARNS, profileOf(fixtureAPart()));
    const b = new PartBuffers(mesh);
    const seed = b.geometry.getAttribute("seed") as THREE.BufferAttribute;
    assert.equal(seed.itemSize, 1);
    assert.ok(seed.array instanceof Uint8Array);
    assert.deepEqual((seed.array as Uint8Array).subarray(0, mesh.vertexCount), mesh.seed);
    assert.deepEqual(seed.updateRanges, [{ start: 0, count: mesh.vertexCount }]);
  });
});

describe("material de R3 (cavidad, semilla y parallax solo en relief)", () => {
  const compile = (lod: "relief" | "smooth") => {
    const m = createFiberMaterial(createYarnTable(), lod, createStitchNormalMap(8), createStitchFieldMap(8));
    const lib = THREE.ShaderLib.physical;
    const shader = { uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
    m.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    return { m, v: shader.vertexShader, f: shader.fragmentShader };
  };

  for (const lod of ["relief", "smooth"] as const) {
    it(`${lod}: atributo seed con varying flat, variación de tono y rugosidad por presencia de fibra`, () => {
      const { m, v, f } = compile(lod);
      assert.equal(m.customProgramCacheKey(), PROGRAM_CACHE_KEYS[lod], "sigue siendo un programa por nivel");
      assert.match(v, /attribute float seed;/);
      assert.match(v, /flat varying float vSeed;/);
      assert.match(v, /vFiberPresence = smoothstep\(0\.0, /);
      assert.match(f, /flat varying float vSeed;/);
      assert.ok(f.includes("diffuseColor.rgb *= 1.0 + STITCH_SEED_TONE * vSeed * vFiberPresence;"));
      assert.ok(f.includes("STITCH_SEED_ROUGHNESS * vSeed * vFiberPresence"));
    });
  }

  it("parallax y cavidad solo en relief: smooth no tiene aoMap ni pasos de parallax activos", () => {
    const relief = compile("relief");
    const smooth = compile("smooth");
    assert.ok(relief.m.aoMap !== null);
    assert.equal(relief.m.aoMapIntensity, CAVITY_OCCLUSION_INTENSITY);
    assert.equal(smooth.m.aoMap, null);
    assert.equal(smooth.m.normalMap, null);
    // El bloque del parallax solo se compila con USE_AOMAP y el mapa de normales en espacio tangente (solo relief).
    for (const { f } of [relief, smooth]) {
      assert.ok(f.includes("#if defined( USE_AOMAP ) && defined( USE_NORMALMAP_TANGENTSPACE )"));
      assert.ok(f.includes("textureGrad(aoMap"));
      assert.ok(f.includes("(vAoMapUv + fiberUvOffset)"));
      assert.ok(f.includes("(vNormalMapUv + fiberUvOffset)"));
      assert.match(f, new RegExp(`#define PARALLAX_ENABLED ${PARALLAX_ENABLED ? 1 : 0}`));
    }
    // Con el aspecto neutro, el corrimiento de las uv vale 0: multiplica por la presencia de fibra.
    assert.ok(relief.f.includes("fiberUvOffset = vFiberPresence * (fiberUvP - vNormalMapUv);"));
  });

  it("neutro = base: el material base lleva el mismo mapa de normales y la misma cavidad", () => {
    const normal = createStitchNormalMap(8);
    const field = createStitchFieldMap(8);
    const fiber = createFiberMaterial(createYarnTable(), "relief", normal, field);
    const base = createBaseMaterial("relief", normal, "#BA222C", field);
    assert.equal(base.aoMap, fiber.aoMap);
    assert.equal(base.aoMapIntensity, fiber.aoMapIntensity);
    assert.equal(base.normalMap, fiber.normalMap);
    assert.equal(createBaseMaterial("smooth", normal, "#BA222C", field).aoMap, null);
  });

  it("el renderer: dos programas, campo liberado en dispose, recolorear sube solo `yarn`, y `handedness` aceptada", () => {
    const f = fakeGl();
    const scene = new THREE.Scene();
    const r = createThreeRenderer({ gl: f.gl, scene, camera: new THREE.PerspectiveCamera(), invalidate: () => {}, scheduleIdle: () => () => {}, handedness: "left" });
    assert.ok(r.stats().stitchFieldMs >= 0);
    const head = readPart(roundPieceText("Cabeza", 6, 4, 3), "cabeza");
    const s1 = buildScene({ pattern: withYarns([head]), metrics: () => METRICS });
    r.setScene(s1, [{ hex: "#BA222C", halo: 0.3, sheen: 0, definition: 0.5 }]);
    const recolored = structuredClone(head);
    recolored.rounds[2]!.items = [{ type: "color", yarn: "B" }, ...recolored.rounds[2]!.items];
    const s2 = buildScene({ pattern: withYarns([recolored]), metrics: () => METRICS, previous: s1.cache });
    assert.equal(s2.updates[0]?.kind, "recolored");
    r.resetStats();
    r.setScene(s2, [{ hex: "#BA222C", halo: 0.3, sheen: 0, definition: 0.5 }]);
    const st = r.stats();
    assert.equal(st.partsRecolored, 1);
    assert.equal(st.attributesMarked, 1, "solo `yarn`");
    const textures = new Set<string>();
    scene.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (mat?.aoMap) textures.add(mat.aoMap.name);
    });
    assert.deepEqual([...textures], ["loopita-stitch-field"]);
    let disposed = false;
    const mesh = scene.getObjectByName("cabeza#0") as THREE.Mesh;
    (mesh.material as THREE.MeshStandardMaterial).aoMap!.addEventListener("dispose", () => (disposed = true));
    r.dispose();
    assert.ok(disposed, "el campo se libera en dispose");
  });
});
