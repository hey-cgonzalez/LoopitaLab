/**
 * QA de R3 ("punto bajo convincente"), revisión dirigida. Cubre los huecos que dejaba `r3-relieve.test.ts`:
 *
 * - semilla por punto en documentos al azar **con `limit`** (G7): el prefijo es el de la pieza completa y cada punto,
 *   también los del tramo abierto de la vuelta anterior, lleva `stitchSeed(sal, vuelta, punto)`;
 * - la caché del campo por proceso se comparte de forma segura entre renderers: texturas propias de cada uno, datos
 *   compartidos que nadie escribe, y liberar un visor no toca las texturas del otro;
 * - recolorear en el renderer no sube `seed` ni programa el horneado de la sombra de contacto;
 * - sombreador: el corrimiento de las uv se declara antes de usarse y ninguna lectura del mapa de normales ni de la
 *   cavidad queda con las uv sin corregir (si `three` cambiara sus fragmentos, el reemplazo fallaría en silencio);
 * - presencia de fibra 0 exacta con el aspecto neutro (de ella depende "neutro = base").
 *
 * Además deja como `todo` (no rompe la suite) dos fallas de R2 anteriores a R3 en el borde con volumen, con su caso
 * mínimo, para que `visor-3d` las cierre (informe de QA de R3).
 *
 *   SEED=7 node --test test/qa-r3.test.ts
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as THREE from "three";
import type { Part, ShapeMetrics } from "@loopitalab/pattern-core";
import { buildPartMesh, buildScene, seedSalt, stitchSeed, type PartMesh } from "../src/index.ts";
import { meshLayoutOf } from "../src/mesh.ts";
import {
  FIBER_PRESENCE_RAMP,
  LOOK_STRIDE,
  atlasNormalFrames,
  buildStitchAtlas,
  createFiberMaterial,
  createStitchFieldMap,
  createStitchNormalMap,
  createThreeRenderer,
  createYarnTable,
  fieldBytes,
  normalsFromHeights,
  stitchCavity,
  stitchFieldData,
  stitchHeightField,
  stitchLocation,
  writeLooks,
} from "../src/three/index.ts";
import { fakeGl } from "./support/fake-gl.ts";
import { METRICS, assertMeshPrefix, forAll, genMetrics, genSavable, profileOf, readPart, roundPieceText, withYarns } from "./support/fixtures.ts";
import { rimSectionCrossings } from "./support/rim.ts";

const YARNS = ["A", "B", "C"];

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

describe("QA R3: semilla por punto con limit en documentos al azar (G7)", () => {
  it("prefijo igual al de la pieza completa y cada punto (también el tramo abierto de la vuelta anterior) con la semilla de su vuelta y punto", () => {
    forAll(
      "QA-R3-semilla-limit",
      (r) => ({ doc: genSavable(r), metrics: genMetrics(r), a: r.int(0, 30), b: r.int(0, 50) }),
      ({ doc, metrics, a, b }) => {
        for (const part of doc.parts) {
          const profile = profileOf(part, metrics);
          const full = buildPartMesh(part, YARNS, profile);
          const lim = buildPartMesh(part, YARNS, profile, { limit: { roundsDone: a, stitchesDone: b } });
          assertMeshPrefix(lim, full, `${part.id} limit ${a}/${b}`);
          const salt = seedSalt(part.id);
          for (const [stitch, seeds] of seedsByStitch(lim)) {
            const loc = stitchLocation(lim, stitch);
            assert.ok(loc, `${part.id}: punto ${stitch} sin ubicación`);
            assert.deepEqual([...seeds], [stitchSeed(salt, loc.roundIndex, loc.stitchInRound)], `${part.id} punto ${stitch} (limit ${a}/${b})`);
          }
          // Los vértices sin triángulo (no debería haber) tampoco quedan con una semilla ajena: todo vértice está en
          // algún triángulo de su punto.
          const used = new Uint8Array(lim.vertexCount);
          for (let i = 0; i < lim.indexCount; i++) used[lim.indices[i]!] = 1;
          assert.ok(used.every((x) => x === 1), `${part.id}: vértices sin triángulo`);
        }
      },
      80,
    );
  });
});

describe("QA R3: caché del campo por proceso compartida entre renderers", () => {
  const mount = () => {
    const f = fakeGl();
    const scene = new THREE.Scene();
    const r = createThreeRenderer({ gl: f.gl, scene, camera: new THREE.PerspectiveCamera(), invalidate: () => {}, scheduleIdle: () => () => {} });
    const head = readPart(roundPieceText("Cabeza", 6, 4, 3), "cabeza");
    r.setScene(buildScene({ pattern: withYarns([head]), metrics: () => METRICS }), [{ hex: "#BA222C", halo: 0.3, sheen: 0, definition: 0.5 }]);
    const mat = (scene.getObjectByName("cabeza#0") as THREE.Mesh).material as THREE.MeshStandardMaterial;
    return { r, mat };
  };

  it("cada visor tiene sus texturas; los datos son los mismos arreglos; liberar uno no toca al otro ni a los datos", () => {
    const one = mount();
    const two = mount();
    assert.equal(two.r.stats().stitchFieldMs, 0, "el segundo visor no regenera el campo");
    assert.ok(one.mat.normalMap && one.mat.aoMap && two.mat.normalMap && two.mat.aoMap);
    assert.notEqual(one.mat.normalMap, two.mat.normalMap, "cada visor tiene su DataTexture de normales");
    assert.notEqual(one.mat.aoMap, two.mat.aoMap, "cada visor tiene su DataTexture del campo");
    const shared = stitchFieldData(undefined, 0);
    assert.equal((one.mat.normalMap!.image as { data: Uint8Array }).data, shared.normals);
    assert.equal((two.mat.aoMap!.image as { data: Uint8Array }).data, shared.field);
    let otherDisposed = false;
    two.mat.normalMap!.addEventListener("dispose", () => (otherDisposed = true));
    two.mat.aoMap!.addEventListener("dispose", () => (otherDisposed = true));
    one.r.dispose();
    assert.equal(otherDisposed, false, "liberar un visor no libera las texturas del otro");
    // Nadie escribió los datos compartidos: son los de generarlos de nuevo.
    // R4: los datos son el atlas (punto, guardas y borde); el tramo del punto sigue siendo el campo de siempre.
    const n = shared.size;
    const h = stitchHeightField(n);
    const fresh = buildStitchAtlas(n);
    assert.ok(Buffer.from(shared.normals).equals(Buffer.from(fresh.normals)), "normales iguales a generarlas de nuevo");
    assert.ok(Buffer.from(shared.field).equals(Buffer.from(fresh.field)), "campo igual a generarlo de nuevo");
    const frames = atlasNormalFrames(fresh.layout);
    assert.ok(Buffer.from(shared.normals.subarray(0, n * n * 4)).equals(Buffer.from(normalsFromHeights(h, n, undefined, n, undefined, frames.stitch))));
    const rg = fieldBytes(h, stitchCavity(h, n), n);
    for (let i = 0; i < n * n; i += 97) assert.deepEqual([shared.field[i * 4], shared.field[i * 4 + 1]], [rg[i * 2], rg[i * 2 + 1]]);
    // Un visor nuevo después de liberar el primero sigue leyendo de la memoria.
    const three = mount();
    assert.equal(three.r.stats().stitchFieldMs, 0);
    two.r.dispose();
    three.r.dispose();
  });
});

describe("QA R3: recolorear en el renderer", () => {
  it("no sube `seed` ni programa el horneado de la sombra de contacto", () => {
    const f = fakeGl();
    const scene = new THREE.Scene();
    const scheduled: Array<() => void> = [];
    const r = createThreeRenderer({
      gl: f.gl,
      scene,
      camera: new THREE.PerspectiveCamera(),
      invalidate: () => {},
      scheduleIdle: (fn) => {
        scheduled.push(fn);
        return () => {};
      },
    });
    const head = readPart(roundPieceText("Cabeza", 6, 4, 3), "cabeza");
    const looks = [{ hex: "#BA222C", halo: 0.3, sheen: 0, definition: 0.5 }];
    const s1 = buildScene({ pattern: withYarns([head]), metrics: () => METRICS });
    r.setScene(s1, looks);
    const mesh = scene.getObjectByName("cabeza#0") as THREE.Mesh;
    const seed = mesh.geometry.getAttribute("seed") as THREE.BufferAttribute;
    const version = seed.version;
    const pendingBefore = scheduled.length;
    const recolored = structuredClone(head);
    recolored.rounds[1]!.items = [{ type: "color", yarn: "B" }, ...recolored.rounds[1]!.items];
    const s2 = buildScene({ pattern: withYarns([recolored]), metrics: () => METRICS, previous: s1.cache });
    assert.equal(s2.updates[0]?.kind, "recolored");
    r.setScene(s2, looks);
    assert.equal(seed.version, version, "`seed` no sube de versión al recolorear");
    assert.equal(scheduled.length, pendingBefore, "recolorear no programa el horneado de la sombra");
    assert.equal(r.stats().contactShadowPending, false);
    r.dispose();
  });
});

describe("QA R3: sombreador del relieve", () => {
  const compile = (lod: "relief" | "smooth") => {
    const m = createFiberMaterial(createYarnTable(), lod, createStitchNormalMap(8), createStitchFieldMap(8));
    const lib = THREE.ShaderLib.physical;
    const shader = { uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
    m.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    return shader.fragmentShader;
  };
  /** El fragmento con los `#include` de `three` resueltos, como lo compila `WebGLProgram`. */
  const resolve = (src: string): string => {
    let out = src;
    for (let i = 0; i < 4; i++) out = out.replace(/#include <(\w+)>/g, (_, name: string) => (THREE.ShaderChunk as Record<string, string>)[name] ?? "");
    return out;
  };

  for (const lod of ["relief", "smooth"] as const) {
    it(`${lod}: el corrimiento se declara antes de usarse y ninguna lectura del mapa de normales o de la cavidad queda sin él`, () => {
      const f = resolve(compile(lod));
      const decl = f.indexOf("vec2 fiberUvOffset = vec2(0.0);");
      assert.ok(decl > 0, "declaración del corrimiento");
      assert.equal(f.indexOf("vec2 fiberUvOffset"), f.lastIndexOf("vec2 fiberUvOffset"), "una sola declaración");
      const uses = [...f.matchAll(/fiberUvOffset\)/g)].map((m) => m.index!);
      assert.ok(uses.length >= 2 && uses.every((i) => i > decl), "se usa después de declararse");
      assert.doesNotMatch(f, /texture2D\(\s*normalMap,\s*vNormalMapUv\s*\)/, "lectura de normales sin corrimiento");
      assert.doesNotMatch(f, /texture2D\(\s*aoMap,\s*vAoMapUv\s*\)/, "lectura de la cavidad sin corrimiento");
      // El orden de main(): normales, luces y después la cavidad (aomap_fragment usa el corrimiento ya calculado).
      assert.ok(f.indexOf("(vNormalMapUv + fiberUvOffset)") < f.indexOf("(vAoMapUv + fiberUvOffset)"));
    });
  }

  it("presencia de fibra: 0 exacto con el aspecto neutro y 1 desde la rampa (smoothstep del sombreador)", () => {
    const table = createYarnTable();
    writeLooks(table, [{ hex: "#BA222C", halo: 0, sheen: 0, definition: 0 }]);
    const smoothstep = (a: number, b: number, x: number) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    // R4: la tabla lleva 4 valores por lana (halo, brillo, definición y metalizado), y la presencia mira los cuatro.
    for (let i = 0; i < table.look.value.length / LOOK_STRIDE; i++) {
      const [x, y, z, w] = [0, 1, 2, 3].map((k) => table.look.value[i * LOOK_STRIDE + k]!);
      assert.equal(smoothstep(0, FIBER_PRESENCE_RAMP, Math.max(x!, y!, z!, w!)), 0, `lana ${i}`);
    }
    assert.ok(FIBER_PRESENCE_RAMP > 0 && FIBER_PRESENCE_RAMP <= 1);
    assert.equal(smoothstep(0, FIBER_PRESENCE_RAMP, FIBER_PRESENCE_RAMP), 1);
  });
});

/**
 * Fallas de R2 anteriores a R3 (fallaban igual en `main` `fccdd11`), registradas como deuda R2-D1 y R2-D2 en el ADR 0010.
 * Estaban en `todo`; las cerraron las enmiendas R2-12 y R2-13 y ahora son pruebas normales. Las semillas de R2-D1 (424245,
 * 402660 y 403146) corren en `test/r2-borde.test.ts` ("deuda R2-D1 y R2-D2").
 */
describe("QA R3: fallas del borde con volumen de R2 (anteriores a R3, cerradas por R2-12 y R2-13)", () => {
  /** Promedio del coseno entre la normal de cada triángulo del borde y las normales de sus vértices; el peor. */
  function worstRimCos(m: PartMesh): number {
    const L = meshLayoutOf(m);
    let worst = Infinity;
    const P = (i: number) => [m.positions[i * 3]!, m.positions[i * 3 + 1]!, m.positions[i * 3 + 2]!];
    for (let t = L.stitchIndexCount / 3; t < m.indexCount / 3; t++) {
      const ids = [0, 1, 2].map((k) => m.indices[t * 3 + k]!);
      const [A, B, C] = ids.map(P) as [number[], number[], number[]];
      const u = [B[0]! - A[0]!, B[1]! - A[1]!, B[2]! - A[2]!];
      const w = [C[0]! - A[0]!, C[1]! - A[1]!, C[2]! - A[2]!];
      const n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
      const l = Math.hypot(n[0]!, n[1]!, n[2]!);
      let d = 0;
      for (const v of ids) d += (n[0]! * m.normals[v * 3]! + n[1]! * m.normals[v * 3 + 1]! + n[2]! * m.normals[v * 3 + 2]!) / l / 3;
      worst = Math.min(worst, d);
    }
    return worst;
  }

  it(
    "tramo abierto de la vuelta anterior muy corto (0,056 del punto) junto a un inglete: no se dibuja y el resto del borde no se da vuelta (R2-borde-donde, semilla 400858)",
    () => {
      // 18 puntos en la vuelta 4 sobre 19 de la vuelta 3 (la cadeneta suma uno); con limit 17 de 18 queda abierto
      // 1 − 17/18 de la vuelta anterior: un trozo de 0,056 del último punto, apenas sobre RIM_MIN_PIECE_SPAN (0,05).
      const part = {
        id: "p1",
        name: "Pieza p1",
        construction: "joined",
        start: { type: "magic_ring" },
        startYarn: "C",
        rounds: [
          { number: 1, items: [{ type: "stitch", stitch: "sc", count: 6 }], expected: 6 },
          { number: 2, items: [{ type: "stitch", stitch: "inc", count: 6 }], expected: 12 },
          { number: 3, items: [{ type: "group", times: 6, items: [{ type: "stitch", stitch: "sc", count: 1 }, { type: "stitch", stitch: "inc", count: 1 }] }, { type: "stitch", stitch: "ch", count: 1 }], expected: 18 },
          { number: 4, items: [{ type: "stitch", stitch: "sc", count: 18 }], expected: 18 },
          { number: 5, items: [{ type: "group", times: 6, items: [{ type: "stitch", stitch: "sc", count: 1 }, { type: "stitch", stitch: "dec", count: 1 }] }], expected: 12 },
          { number: 6, items: [{ type: "stitch", stitch: "dec", count: 6 }], expected: 6 },
        ],
      } as unknown as Part;
      const metrics: ShapeMetrics = { stitchWidthCm: 0.45454545454545453, roundHeightCm: 0.45454545454545453, gaugeStitch: "sc", assumed: false };
      const m = buildPartMesh(part, YARNS, profileOf(part, metrics), { limit: { roundsDone: 3, stitchesDone: 17 } });
      const worst = worstRimCos(m);
      assert.ok(worst > 0, `el peor triángulo del borde mira hacia adentro (coseno medio ${worst.toFixed(3)})`);
      assert.deepEqual(rimSectionCrossings(m), [], "ninguna sección del borde cruza a la siguiente");
      // El trozo corto del punto 35 (el último de la vuelta 3, antes de la cadeneta) no lleva borde; el de la cadeneta sí.
      const rimStitches = new Set<number>();
      for (let t = meshLayoutOf(m).stitchIndexCount / 3; t < m.indexCount / 3; t++) rimStitches.add(m.faceStitch[t]!);
      assert.ok(!rimStitches.has(35) && rimStitches.has(36));
    },
  );
});
