/**
 * R4 ("Material y halo", `docs/plan-realismo-3d.md` §3): pruebas puras con semilla (ADR 0002) de lo que se deriva sin GPU
 * y pruebas del backend `three` con el `WebGLRenderer` falso.
 *
 * - dirección de la hebra desde el campo (brillo a lo largo de la hebra);
 * - relieve propio del borde: campo del borde, atlas y uv del tubo fuera de [0, 1];
 * - destellos de lurex deterministas;
 * - capas de pelaje según halo y calidad, y ancho del punto de la malla;
 * - el renderer: pelaje solo con calidad alta y halo ≥ 0,5, fuera de `pick`, `bounds` y la sombra, liberado en
 *   `dispose`; variante física `"sheen"` solo para el A/B; dos programas del material al montar.
 *
 *   SEED=7 node --test test/r4-material.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import * as THREE from "three";
import { buildPartMesh, buildScene, colorizePartMesh, RIM_UV_EDGE, RIM_UV_GUARD, RIM_UV_SPAN, rimUvV, type PartMesh } from "../src/index.ts";
import { meshLayoutOf } from "../src/mesh.ts";
import {
  ATLAS_V_SCALE,
  CELL_V_GLSL,
  RIM_CELL_V_SCALE,
  RIM_CELL_V_THRESHOLD,
  cellV,
  FUR_MIN_HALO,
  FUR_PROGRAM_CACHE_KEY,
  FUR_SHELLS_MAX,
  FUR_SHELLS_MIN,
  PARALLAX_MAX_OFFSET,
  PB_ASPECT_H_OVER_W,
  PB_FLOOR_H,
  PB_LEG_BOTTOM,
  PB_LEG_TOP,
  PB_TOP_LOOPS_TILT_DEG,
  PB_TOP_LOOPS_V,
  PROGRAM_CACHE_KEYS,
  RENDER_QUALITY,
  RIM_PERIMETER_WIDTHS,
  RIM_STRAND_CENTER_S,
  RIM_STRAND_H,
  SHEEN_PROGRAM_CACHE_KEYS,
  SPARKLE_CELLS_U,
  SPARKLE_CELLS_V,
  SPARKLE_DENSITY,
  SPARKLE_GLSL,
  SPARKLE_SALT,
  SPARKLE_TILT,
  STITCH_NORMAL_MAP_SIZE,
  buildStitchAtlas,
  createFiberMaterial,
  createFurMaterial,
  createSheenMaterial,
  createStitchFieldMap,
  createStitchNormalMap,
  createThreeRenderer,
  createYarnTable,
  furLengthCm,
  furShellCount,
  meshStitchWidthCm,
  rimSampleAt,
  sparkleCell,
  sparkleCellOf,
  sparkleDensity,
  sparkleHash,
  stitchAtlasLayout,
  stitchFieldData,
  stitchSampleAt,
  stitchStrandField,
} from "../src/three/index.ts";
import { fakeGl } from "./support/fake-gl.ts";
import { METRICS, fixtureAPart, forAll, genMetrics, genSavable, profileOf, readPart, roundPieceText, withYarns } from "./support/fixtures.ts";

const YARNS = ["A", "B", "C"];
const angleFromVertical = (dx: number, dy: number) => (Math.atan2(Math.abs(dx), Math.abs(dy)) * 180) / Math.PI;

describe("R4: dirección de la hebra desde el campo", () => {
  it("en la cresta de cada pata de la V la hebra sigue su eje (≈ 16,5° de la vertical, espejadas) con peso alto", () => {
    const A = PB_ASPECT_H_OVER_W;
    const axis = (PB_LEG_TOP[0] - PB_LEG_BOTTOM[0]) / ((PB_LEG_TOP[1] - PB_LEG_BOTTOM[1]) * A);
    const expected = (Math.atan(Math.abs(axis)) * 180) / Math.PI;
    const mid = [(PB_LEG_BOTTOM[0] + PB_LEG_TOP[0]) / 2, (PB_LEG_BOTTOM[1] + PB_LEG_TOP[1]) / 2] as const;
    const left = stitchSampleAt(mid[0], mid[1], { plies: 0 });
    const right = stitchSampleAt(1 - mid[0], mid[1], { plies: 0 });
    assert.ok(left.w > 0.8 && right.w > 0.8, `peso ${left.w} ${right.w}`);
    assert.ok(Math.abs(angleFromVertical(left.dx, left.dy) - expected) < 0.5, `izquierda ${angleFromVertical(left.dx, left.dy)}`);
    // Espejo: misma inclinación, sentido contrario a lo ancho.
    assert.ok(Math.abs(left.dx + right.dx) < 1e-9 && Math.abs(left.dy - right.dy) < 1e-9);
  });

  it("en la fila de lazadas del tope (E3) la hebra va casi horizontal (±6°); en el fondo, sin peso", () => {
    const top = stitchSampleAt(0.08, PB_TOP_LOOPS_V, { plies: 0 });
    const tilt = (Math.atan2(Math.abs(top.dy), Math.abs(top.dx)) * 180) / Math.PI;
    assert.ok(Math.abs(tilt - PB_TOP_LOOPS_TILT_DEG) < 0.5, `inclinación ${tilt}`);
    assert.ok(top.w > 0.5);
    const floor = stitchSampleAt(0.02, 0.45, { plies: 0 });
    assert.equal(floor.h, PB_FLOOR_H);
    assert.equal(floor.w, 0);
  });

  it("propiedad: la altura es la de siempre, la dirección es unitaria y el peso está en [0, 1] (y el vértice E2v no aporta dirección)", () => {
    forAll(
      "R4-hebra",
      (r) => ({ u: r.next() * 3 - 1, v: r.next() * 3 - 1, plies: r.pick([0, 4]) }),
      ({ u, v, plies }) => {
        const s = stitchSampleAt(u, v, { plies });
        assert.ok(Number.isFinite(s.h) && s.h >= 0 && s.h <= 1);
        assert.ok(Math.abs(Math.hypot(s.dx, s.dy) - 1) < 1e-9);
        assert.ok(s.w >= 0 && s.w <= 1);
        // Periódico en u y en v.
        const t = stitchSampleAt(u + 1, v - 1, { plies });
        assert.ok(Math.abs(t.h - s.h) < 1e-9 && Math.abs(t.w - s.w) < 1e-9);
      },
    );
  });

  it("textura: ángulo doble por peso, y la mezcla de dos hebras casi iguales no se anula (θ y θ + π son la misma)", () => {
    const n = 32;
    const f = stitchStrandField(n, { plies: 0 });
    for (let i = 0; i < n * n; i++) assert.ok(Math.hypot(f[i * 2]!, f[i * 2 + 1]!) <= 1 + 1e-9);
    // θ = 89° y θ = −89° (casi vertical, sentidos contrarios): en ángulo doble quedan juntas, su promedio sigue vertical.
    const dbl = (deg: number) => [Math.cos((2 * deg * Math.PI) / 180), Math.sin((2 * deg * Math.PI) / 180)];
    const [a, b] = [dbl(89), dbl(-89)];
    const mean = [(a[0]! + b[0]!) / 2, (a[1]! + b[1]!) / 2];
    assert.ok(Math.hypot(mean[0]!, mean[1]!) > 0.99 && mean[0]! < -0.99);
    // En el atlas, canales B y A del campo.
    const d = stitchFieldData(32);
    const k = (Math.floor(0.4 * 32) * 32 + Math.floor(0.35 * 32)) * 4;
    assert.ok(Math.abs(d.field[k + 2]! - 128) + Math.abs(d.field[k + 3]! - 128) > 30, "la pata tiene dirección");
  });
});

describe("R4: relieve propio del borde (deuda de R2)", () => {
  it("el campo del borde es periódico en u y en s, con las dos hebras a los lados del lomo y el pliegue abajo", () => {
    forAll(
      "R4-borde-campo",
      (r) => ({ u: r.next(), s: r.next() }),
      ({ u, s }) => {
        const a = rimSampleAt(u, s);
        const b = rimSampleAt(u + 2, s - 1);
        assert.ok(Math.abs(a.h - b.h) < 1e-9);
        assert.ok(a.h >= PB_FLOOR_H && a.h <= 1);
      },
    );
    const at = (u: number, s: number) => rimSampleAt(u, s, { plies: 0 }).h;
    assert.equal(at(0.5, 0), PB_FLOOR_H, "pliegue con la tela");
    const crest = PB_FLOOR_H + 0.8 * (RIM_STRAND_H - PB_FLOOR_H);
    assert.ok(at(0.5, RIM_STRAND_CENTER_S + 0.05) > crest, "hebra delantera");
    assert.ok(at(0.5, 1 - RIM_STRAND_CENTER_S - 0.05) > crest, "hebra trasera");
    // V acostada: hacia u = 0 las dos hebras se juntan sobre el lomo (s = ½) y el surco entre ellas es más bajo hacia u = 1.
    assert.ok(at(0.15, 0.5) > at(0.85, 0.5) + 0.05, `${at(0.15, 0.5)} ${at(0.85, 0.5)}`);
    // Las hebras del borde van a lo largo del punto (casi horizontales).
    const d = rimSampleAt(0.5, RIM_STRAND_CENTER_S + 0.05, { plies: 0 });
    assert.ok(Math.abs(d.dx) > 0.9 && d.w > 0.5);
  });

  it("atlas: el punto, una guarda que repite el punto, el borde (con la última fila igual a la primera) y la otra guarda", () => {
    for (const size of [8, 16, 32, 256]) {
      const L = stitchAtlasLayout(size);
      assert.equal(L.rows, L.size + 2 * L.guard + L.rim);
      assert.equal(L.size / L.rows, size === STITCH_NORMAL_MAP_SIZE ? ATLAS_V_SCALE : L.size / L.rows);
    }
    const a = buildStitchAtlas(32);
    const { size: n, guard: g, rim } = a.layout;
    const row = (buf: Uint8Array, r: number) => Buffer.from(buf.subarray(r * n * 4, (r + 1) * n * 4));
    for (const buf of [a.normals, a.field]) {
      for (let r = 0; r < g; r++) {
        assert.ok(row(buf, n + r).equals(row(buf, r)), `guarda de arriba ${r}`);
        assert.ok(row(buf, n + g + rim + r).equals(row(buf, n - g + r)), `guarda de abajo ${r}`);
      }
      assert.ok(row(buf, n + g + rim - 1).equals(row(buf, n + g)), "s = 1 es s = 0");
    }
    // La guarda alcanza para el parallax: el corrimiento máximo cabe en ella (en altos de punto).
    assert.ok(PARALLAX_MAX_OFFSET <= RIM_UV_GUARD, `${PARALLAX_MAX_OFFSET} > ${RIM_UV_GUARD}`);
    assert.ok(RIM_PERIMETER_WIDTHS > 1 && RIM_PERIMETER_WIDTHS < 3);
  });

  it("uv del borde: s = 0 y s = 1 caen en el centro de la primera y la última fila del tramo del borde del atlas", () => {
    const L = stitchAtlasLayout(STITCH_NORMAL_MAP_SIZE);
    const rowOf = (v: number) => v * L.size - 0.5; // centro de texel → índice de fila
    assert.ok(Math.abs(rowOf(rimUvV(0)) - (L.size + L.guard)) < 1e-6);
    assert.ok(Math.abs(rowOf(rimUvV(1)) - (L.size + L.guard + L.rim - 1)) < 1e-6);
    assert.equal(RIM_UV_SPAN * L.size, L.rim);
    assert.ok(RIM_UV_EDGE > 0 && RIM_UV_EDGE < 0.05);
  });

  it("propiedad (G7, G12 y semilla intactos): en la malla, v ≤ 1 en los puntos y v > 1 + guarda solo en el borde", () => {
    forAll(
      "R4-borde-uv",
      (r) => ({ doc: genSavable(r), metrics: genMetrics(r), limited: r.bool(0.4), a: r.int(0, 30), b: r.int(0, 50) }),
      ({ doc, metrics, limited, a, b }) => {
        for (const part of doc.parts) {
          const profile = profileOf(part, metrics);
          const ids = doc.yarns.map((y) => y.id);
          const mesh = buildPartMesh(part, ids, profile, limited ? { limit: { roundsDone: a, stitchesDone: b } } : {});
          const L = meshLayoutOf(mesh);
          for (let v = 0; v < mesh.vertexCount; v++) {
            const vv = mesh.uvs[v * 2 + 1]!;
            if (v < L.stitchVertexCount) assert.ok(vv >= 0 && vv <= 1, `punto ${v}: ${vv}`);
            else assert.ok(vv > 1 + RIM_UV_GUARD && vv < 1 + RIM_UV_GUARD + RIM_UV_SPAN, `borde ${v}: ${vv}`);
          }
        }
      },
      120,
    );
  });
});

describe("R4: destellos de lurex", () => {
  it("deterministas: la misma semilla y la misma celda dan la misma chispa; sin metalizado, ninguna", () => {
    forAll(
      "R4-destellos",
      (r) => ({ seed: r.int(0, 255), iu: r.int(0, SPARKLE_CELLS_U - 1), iv: r.int(0, SPARKLE_CELLS_V - 1), m: r.next() }),
      ({ seed, iu, iv, m }) => {
        const a = sparkleCell(seed, iu, iv, m);
        assert.deepEqual(sparkleCell(seed, iu, iv, m), a);
        assert.equal(sparkleCell(seed, iu, iv, 0), null);
        if (a) {
          for (const c of [a.cx, a.cy]) assert.ok(c >= 0.2 && c <= 0.8);
          for (const t of [a.tx, a.ty]) assert.ok(Math.abs(t) <= SPARKLE_TILT);
          // Más metalizado no apaga una chispa que ya estaba (la puerta es "hash < densidad").
          assert.notEqual(sparkleCell(seed, iu, iv, Math.min(1, m + 0.2)), null);
        }
      },
    );
  });

  it("la fracción de celdas con chispa sigue a min(1, metalizado × densidad)", () => {
    for (const m of [0.05, 0.15, 0.25, 1]) {
      let on = 0;
      let total = 0;
      for (let seed = 0; seed < 256; seed++)
        for (let iu = 0; iu < SPARKLE_CELLS_U; iu++)
          for (let iv = 0; iv < SPARKLE_CELLS_V; iv++) {
            total++;
            if (sparkleCell(seed, iu, iv, m)) on++;
          }
      const expected = sparkleDensity(m);
      assert.equal(expected, Math.min(1, m * SPARKLE_DENSITY));
      assert.ok(Math.abs(on / total - expected) < 0.05, `metalizado ${m}: ${on / total} contra ${expected}`);
    }
  });

  it("el hash del sombreador es el mismo (constantes y sal), y la celda de (u, v) sale módulo 1", () => {
    assert.equal(sparkleHash(0), 0);
    assert.notEqual(sparkleHash(1), sparkleHash(2));
    assert.match(SPARKLE_GLSL, /0x7feb352du/);
    assert.match(SPARKLE_GLSL, /0x846ca68bu/);
    assert.ok(SPARKLE_GLSL.includes(`0x${SPARKLE_SALT.toString(16)}u`));
    assert.ok(SPARKLE_GLSL.includes(`iv * ${SPARKLE_CELLS_U} + iu`));
    assert.deepEqual(sparkleCellOf(0, 0), [0, 0]);
    assert.deepEqual(sparkleCellOf(1.999, 2.999), [SPARKLE_CELLS_U - 1, SPARKLE_CELLS_V - 1]);
  });
});

describe("QA R4: celdas del borde con la forma de las del punto", () => {
  it("en el borde, una vuelta de celdas mide un alto de punto alrededor del tubo (no 7,7)", () => {
    // Largo físico (en anchos) por unidad de v de celda: en el punto, h/w; en el borde, perímetro / (escala × tramo de v).
    const perRimV = RIM_PERIMETER_WIDTHS / (RIM_UV_SPAN * (1 - 2 * RIM_UV_EDGE));
    assert.ok(Math.abs(perRimV / RIM_CELL_V_SCALE - PB_ASPECT_H_OVER_W) < 1e-9);
    assert.ok(RIM_CELL_V_SCALE > 7 && RIM_CELL_V_SCALE < 8.5, `${RIM_CELL_V_SCALE}`);
    // En el punto no cambia; en el borde arranca en 0 (s = 0) y crece a la escala del punto.
    forAll(
      "QA-R4-celdas-borde",
      (r) => ({ v: r.next(), s: r.next(), ds: 0.001 + r.next() * 0.01 }),
      ({ v, s, ds }) => {
        assert.equal(cellV(v), v - Math.floor(v));
        const a = rimUvV(s);
        const b = rimUvV(Math.min(1, s + ds));
        assert.ok(a > RIM_CELL_V_THRESHOLD && cellV(a) >= 0 && cellV(a) < 1);
        // Avanzar ds del perímetro avanza (ds × perímetro) / (h/w) en altos de punto (módulo 1).
        const physical = ((Math.min(1, s + ds) - s) * RIM_PERIMETER_WIDTHS) / PB_ASPECT_H_OVER_W;
        const got = (cellV(b) - cellV(a) + 1) % 1;
        assert.ok(Math.abs(got - (physical % 1)) < 1e-6, `${got} contra ${physical}`);
      },
    );
    assert.ok(Math.abs(cellV(rimUvV(0))) < 1e-9);
  });

  it("el sombreador del material y el del pelaje usan la misma v de celdas", () => {
    assert.ok(CELL_V_GLSL.includes(`#define RIM_CELL_V_SCALE ${RIM_CELL_V_SCALE.toFixed(6)}`));
    const lib = THREE.ShaderLib.physical;
    const sh = () => ({ uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader }) as unknown as THREE.WebGLProgramParametersWithUniforms;
    const a = sh();
    createFiberMaterial(createYarnTable(), "relief", createStitchNormalMap(8), createStitchFieldMap(8)).onBeforeCompile(a, {} as THREE.WebGLRenderer);
    assert.ok(a.fragmentShader.includes("fiberCellV(vStitchV) * float(SPARKLE_CELLS_V)"));
    const b = sh();
    createFurMaterial(createYarnTable(), 0.1).onBeforeCompile(b, {} as THREE.WebGLRenderer);
    assert.ok(b.fragmentShader.includes("fiberCellV(vFurUv.y)"));
    assert.ok(b.fragmentShader.includes(CELL_V_GLSL));
  });
});

describe("R4: pelaje por capas", () => {
  it("capas según halo y calidad: 0 en estándar o bajo el halo mínimo; de MIN a MAX con calidad alta", () => {
    assert.equal(RENDER_QUALITY, "standard");
    forAll(
      "R4-pelaje-capas",
      (r) => r.next() * 1.4 - 0.2,
      (halo) => {
        assert.equal(furShellCount(halo, "standard"), 0);
        const n = furShellCount(halo, "high");
        if (halo < FUR_MIN_HALO) assert.equal(n, 0);
        else {
          assert.ok(n >= FUR_SHELLS_MIN && n <= FUR_SHELLS_MAX, `${halo} → ${n}`);
          assert.ok(furShellCount(Math.min(1, halo + 0.1), "high") >= n, "no baja con más halo");
        }
      },
    );
    assert.equal(furShellCount(FUR_MIN_HALO, "high"), FUR_SHELLS_MIN);
    assert.equal(furShellCount(1, "high"), FUR_SHELLS_MAX);
    assert.equal(furShellCount(0.3, "high"), 0, "70/30 lana y mohair: sin pelaje");
    assert.equal(furShellCount(Number.NaN, "high"), 0);
    assert.ok(FUR_SHELLS_MAX <= 8, "tope de capas");
  });

  it("el sombreador del pelaje usa la misma regla y el mismo programa para todas las partes", () => {
    const table = createYarnTable();
    const a = createFurMaterial(table, 0.2);
    const b = createFurMaterial(table, 0.4);
    assert.equal(a.customProgramCacheKey(), FUR_PROGRAM_CACHE_KEY);
    assert.equal(b.customProgramCacheKey(), FUR_PROGRAM_CACHE_KEY);
    const lib = THREE.ShaderLib.standard;
    const shader = { uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
    a.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    assert.match(shader.vertexShader, /#define FUR_MIN_HALO 0\.5000/);
    assert.match(shader.vertexShader, /floor\(FUR_SHELLS_MIN \+ \(FUR_SHELLS_MAX - FUR_SHELLS_MIN\) \* t \+ 0\.5\)/);
    assert.match(shader.vertexShader, /gl_InstanceID/);
    assert.match(shader.vertexShader, /if \(furLayer > furCount\) gl_Position/);
    assert.match(shader.fragmentShader, /discard/);
    assert.equal(shader.uniforms.uYarnLook, table.look, "la tabla es compartida");
  });

  it("ancho del punto de la malla (largo del pelo): el de la meseta del fixture A, sin contar el borde", () => {
    const part = fixtureAPart();
    const profile = profileOf(part);
    const mesh = buildPartMesh(part, YARNS, profile);
    const w = meshStitchWidthCm(mesh);
    // Meseta: 60 puntos en un anillo de radio r → 2πr / 60.
    assert.ok("rings" in profile);
    const r = Math.max(...profile.rings.map((g: { radiusCm: number }) => g.radiusCm));
    const expected = (2 * Math.PI * r) / 60;
    assert.ok(Math.abs(w - expected) / expected < 0.15, `${w} contra ${expected}`);
    assert.equal(meshStitchWidthCm({ ...mesh, indexCount: 0 }), 0);
    assert.ok(Math.abs(furLengthCm(w) - w * 0.26) < 1e-9 || furLengthCm(w) > 0);
    assert.equal(furLengthCm(Number.NaN), 0);
  });
});

describe("R4: renderer (calidad, pelaje y A/B físico)", () => {
  const mohair = { hex: "#BA222C", halo: 1, sheen: 0.5, definition: 0 };
  const cotton = { hex: "#BA222C", halo: 0, sheen: 0, definition: 1 };
  const mount = (o: { quality?: "standard" | "high" } = {}) => {
    const f = fakeGl();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 1000);
    camera.position.set(0, 2, 30);
    camera.lookAt(0, 2, 0);
    camera.updateMatrixWorld(true);
    const r = createThreeRenderer({ gl: f.gl, scene, camera, invalidate: () => {}, scheduleIdle: () => () => {}, ...o });
    return { f, scene, camera, r };
  };
  const head = () => readPart(roundPieceText("Cabeza", 6, 4, 3), "cabeza");
  const sceneOf = () => buildScene({ pattern: withYarns([head()]), metrics: () => METRICS });
  const fur = (scene: THREE.Scene) => {
    const out: THREE.InstancedMesh[] = [];
    scene.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh) out.push(o as THREE.InstancedMesh);
    });
    return out;
  };

  it("estándar (por omisión): dos programas del material al montar, sin pelaje aunque la lana tenga halo", () => {
    const { f, scene, r } = mount();
    const names = f.calls.filter((c) => c.name === "compile").flatMap((c) => c.materials!);
    assert.ok(!names.includes(FUR_PROGRAM_CACHE_KEY));
    r.setScene(sceneOf(), [mohair]);
    assert.equal(r.stats().quality, "standard");
    assert.equal(r.stats().furShells, 0);
    assert.equal(fur(scene).length, 0);
    r.dispose();
  });

  it("calidad alta: el pelaje se compila al montar y aparece solo con halo ≥ 0,5; cambiar la lana cambia las capas sin subir atributos", () => {
    const { f, scene, r } = mount({ quality: "high" });
    const compiles = f.calls.filter((c) => c.name === "compile");
    assert.equal(compiles.length, 2);
    assert.ok(compiles[0]!.materials!.includes(FUR_PROGRAM_CACHE_KEY), "pelaje compilado al montar");
    assert.ok(!compiles[1]!.materials!.includes(FUR_PROGRAM_CACHE_KEY), "una vez alcanza");
    r.setScene(sceneOf(), [cotton]);
    assert.equal(r.stats().furShells, 0);
    r.resetStats();
    r.setLooks([mohair]);
    assert.equal(r.stats().furShells, FUR_SHELLS_MAX);
    const meshes = fur(scene).filter((m) => m.visible);
    assert.equal(meshes.length, 1);
    assert.equal(meshes[0]!.count, FUR_SHELLS_MAX);
    assert.equal(r.stats().attributesMarked, 0, "cambiar la lana no sube atributos");
    // Vista previa de una lana sin halo: el pelaje se apaga y vuelve.
    r.setPreviewOverride({ yarn: 0, look: cotton });
    assert.equal(r.stats().furShells, 0);
    assert.equal(fur(scene).filter((m) => m.visible).length, 0);
    r.setPreviewOverride(null);
    assert.equal(r.stats().furShells, FUR_SHELLS_MAX);
    // Halo medio (alpaca): menos capas.
    r.setLooks([{ ...mohair, halo: 0.5 }]);
    assert.equal(r.stats().furShells, FUR_SHELLS_MIN);
    r.dispose();
  });

  it("calidad alta: el pelaje queda fuera de pick, bounds y la sombra de contacto, y sigue la geometría de la parte", () => {
    const std = mount();
    const high = mount({ quality: "high" });
    const s = sceneOf();
    std.r.setScene(s, [mohair]);
    high.r.setScene(s, [mohair]);
    assert.deepEqual(high.r.bounds(), std.r.bounds(), "bounds sin el pelaje");
    for (const [x, y] of [
      [0, 0],
      [0.05, 0.1],
    ] as const)
      assert.deepEqual(high.r.pick(x, y), std.r.pick(x, y));
    // El horneado de la sombra dibuja solo las mallas de las partes (sustitutas con su geometría).
    const contactScenes = high.f.calls.filter((c) => c.name === "render" && c.renderTarget?.texture.name.startsWith("loopita-contact"));
    for (const c of contactScenes) c.target!.traverse((o) => assert.ok(!(o as THREE.InstancedMesh).isInstancedMesh, "el pelaje no proyecta sombra de contacto"));
    const part = high.scene.getObjectByName("cabeza#0") as THREE.Mesh;
    const f = fur(high.scene)[0]!;
    assert.equal(f.geometry, part.geometry, "misma geometría que la parte");
    assert.deepEqual(f.matrix.elements, part.matrix.elements);
    std.r.dispose();
    high.r.dispose();
  });

  it("el pelaje solo se dibuja con el material del visor, en relief y en el modo completo", () => {
    const { scene, r } = mount({ quality: "high" });
    r.setScene(sceneOf(), [mohair]);
    assert.equal(r.stats().furShells, FUR_SHELLS_MAX);
    r.setMaterialVariant("base");
    assert.equal(r.stats().furShells, 0);
    assert.equal(fur(scene).filter((m) => m.visible).length, 0);
    r.setMaterialVariant("fiber");
    r.setLod("smooth");
    assert.equal(r.stats().furShells, 0);
    r.setLod("relief");
    assert.equal(r.stats().furShells, FUR_SHELLS_MAX);
    r.dispose();
  });

  it("recolorear con pelaje sigue subiendo solo el rango de `yarn`", () => {
    const { r } = mount({ quality: "high" });
    const part = head();
    const s1 = buildScene({ pattern: withYarns([part]), metrics: () => METRICS });
    r.setScene(s1, [mohair, cotton]);
    const recolored = structuredClone(part);
    recolored.rounds[1]!.items = [{ type: "color", yarn: "B" }, ...recolored.rounds[1]!.items];
    const s2 = buildScene({ pattern: withYarns([recolored]), metrics: () => METRICS, previous: s1.cache });
    assert.equal(s2.updates[0]?.kind, "recolored");
    r.resetStats();
    r.setScene(s2, [mohair, cotton]);
    assert.equal(r.stats().attributesMarked, 1, "solo `yarn`");
    r.dispose();
  });

  it("dispose libera el pelaje (materiales y búferes de instancias) y quita su grupo de la escena", () => {
    const { scene, r } = mount({ quality: "high" });
    r.setScene(sceneOf(), [mohair]);
    const meshes = fur(scene);
    assert.ok(meshes.length > 0);
    let freed = 0;
    for (const m of meshes) {
      (m.material as THREE.Material).addEventListener("dispose", () => freed++);
      m.addEventListener("dispose", () => freed++);
    }
    r.dispose();
    assert.equal(freed, 2 * meshes.length);
    assert.equal(fur(scene).length, 0);
    assert.equal(scene.getObjectByName("loopita-pelaje"), undefined);
  });

  it("variante física (A/B): `sheen` en lugar del borde de Fresnel, con sus programas propios fuera del montaje", () => {
    const { f, scene, r } = mount();
    const names = f.calls.filter((c) => c.name === "compile").flatMap((c) => c.materials!);
    assert.ok(!names.some((n) => n.startsWith("loopita-sheen")), "no se compila al montar");
    r.setScene(sceneOf(), [mohair]);
    r.setMaterialVariant("sheen");
    const m = (scene.getObjectByName("cabeza#0") as THREE.Mesh).material as THREE.MeshPhysicalMaterial;
    assert.ok(m.isMeshPhysicalMaterial);
    assert.equal(m.name, SHEEN_PROGRAM_CACHE_KEYS.relief);
    assert.ok(m.sheen > 0);
    const lib = THREE.ShaderLib.physical;
    const shader = { uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
    createSheenMaterial(createYarnTable(), "relief", createStitchNormalMap(8), createStitchFieldMap(8)).onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    assert.doesNotMatch(shader.fragmentShader, /fiberFresnel/);
    assert.match(shader.fragmentShader, /material\.sheenColor = PHYSICAL_SHEEN_HALO \* vYarnLook\.x/);
    r.setMaterialVariant("fiber");
    assert.equal(((scene.getObjectByName("cabeza#0") as THREE.Mesh).material as THREE.Material).name, PROGRAM_CACHE_KEYS.relief);
    r.dispose();
  });

  it("material extendido: brillo de la hebra y destellos solo en relief, por la presencia de fibra; la tabla es vec4", () => {
    for (const lod of ["relief", "smooth"] as const) {
      const m = createFiberMaterial(createYarnTable(), lod, createStitchNormalMap(8), createStitchFieldMap(8));
      const lib = THREE.ShaderLib.physical;
      const shader = { uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
      m.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
      assert.match(shader.vertexShader, /uniform vec4 uYarnLook\[32\];/);
      assert.match(shader.vertexShader, /max\(max\(vYarnLook\.x, vYarnLook\.y\), max\(vYarnLook\.z, vYarnLook\.w\)\)/);
      const f = shader.fragmentShader;
      // El brillo de la hebra usa el brillo sin la parte metalizada (el lurex brilla en puntos, revisión de experto-tejido).
      assert.equal(f.includes("FIBER_STRAND_SPECULAR * max(0.0, vYarnLook.y - vYarnLook.w) * vFiberPresence"), lod === "relief");
      assert.equal(f.includes("min(1.0, vYarnLook.w * SPARKLE_DENSITY) * vFiberPresence"), lod === "relief");
      // Las chispas, solo sobre la hebra (peso del campo) y solo de cerca (se apagan con fwidth de la celda).
      assert.equal(f.includes("fiberAct * fiberW * fiberNear"), lod === "relief");
      assert.equal(f.includes("smoothstep(SPARKLE_FADE_NEAR, SPARKLE_FADE_FAR, fiberAa)"), lod === "relief");
      assert.match(f, /fiberFresnel/);
      // Halo de frente: aclarado del color y cavidad llena por la pelusa, los dos por el halo (con halo 0 no cambian nada).
      assert.ok(f.includes("diffuseColor.rgb += FIBER_HALO_BASE_LIGHTEN * vYarnLook.x * (vec3(1.0) - diffuseColor.rgb);"));
      const resolved = f.replace(/#include <(\w+)>/g, (_, n: string) => (THREE.ShaderChunk as Record<string, string>)[n] ?? "");
      // (en "smooth" el texto está pero no se compila: sin `aoMap` no hay USE_AOMAP)
      assert.ok(resolved.includes("(aoMapIntensity * (1.0 - FIBER_HALO_CAVITY_FILL * vYarnLook.x))"), "cavidad por el halo");
    }
  });
});

describe("R4: constantes con su marca (regla de oro 6)", () => {
  it("cada cifra nueva de R4 es un valor inicial por validar con fotos (referencia-pb-3d §5)", () => {
    const src = readFileSync(new URL("../src/three/constants.ts", import.meta.url), "utf8");
    const r4 = src.slice(src.indexOf("Material y halo (R4)"), src.indexOf("Claves de caché de programa"));
    const docs = r4.match(/\/\*\*[\s\S]*?\*\/\s*export const \w+/g) ?? [];
    assert.ok(docs.length >= 20, `${docs.length} constantes`);
    for (const raw of docs) {
      const d = raw.replace(/\s*\n\s*\*\s*/g, " ");
      const name = d.match(/export const (\w+)$/)![1]!;
      if (name === "RENDER_QUALITY" || name === "FIBER_HIGHLIGHTS_ENABLED") assert.match(d, /Medición en el README/, name);
      else assert.match(d, /Valor inicial; validar con fotos \(referencia-pb-3d §5/, name);
    }
  });

  it("colorizePartMesh no toca la uv del borde (la marca del borde no depende de la lana)", () => {
    const part = readPart(roundPieceText("Oreja", 6, 3, 2), "oreja");
    const profile = profileOf(part);
    const mesh: PartMesh = buildPartMesh(part, YARNS, profile, { limit: { roundsDone: 4, stitchesDone: 10 } });
    const uvs = mesh.uvs.slice();
    const recolored = structuredClone(part);
    recolored.rounds[0]!.items = [{ type: "color", yarn: "B" }, ...recolored.rounds[0]!.items];
    colorizePartMesh(mesh, recolored, YARNS);
    assert.deepEqual(mesh.uvs, uvs);
  });
});
