/**
 * Backend `three` sin GPU (ADR 0010, secciones 5, 6, 6b, 6c y 9): política de nivel de detalle y modo,
 * capacidad reservada, atributos actualizados en el lugar, tabla por lana en uniformes, parche del material
 * (todas las inserciones aplicadas, *varyings* `flat`, clave de programa explícita), relieve procedural y
 * límites entre paquetes. `three` es dependencia de desarrollo de este paquete.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { describe, it } from "node:test";
import * as THREE from "three";
import { buildPartMesh, buildScene, colorizePartMesh } from "../src/index.ts";
import {
  CONTACT_SHADOW_FLOOR_OFFSET,
  CONTACT_SHADOW_IDLE_TIMEOUT_MS,
  CONTACT_SHADOW_SETTLE_MS,
  ContactShadow,
  CONTACT_SHADOW_REACH,
  CONTACT_SHADOW_RESOLUTION,
  CONTACT_SHADOW_SPREAD,
  ENVIRONMENT_INTENSITY,
  KEY_LIGHT_DIRECTION,
  FILL_LIGHT_DIRECTION,
  SCENERY_PROGRAM_NAMES,
  SHADOW_MAP_ENABLED,
  TONE_MAPPING,
  contactShadowLayout,
  createThreeRenderer,
  LOD_STITCH_BUDGET,
  MAX_YARNS,
  PROGRAM_CACHE_KEYS,
  RECOMMENDED_SCENE_STITCHES,
  RESERVE_GROWTH,
  SCENE_HARD_STITCH_CAP,
  PartBuffers,
  createFiberMaterial,
  createStitchNormalMap,
  createYarnTable,
  grownCapacity,
  stitchHeightField,
  stitchLocation,
  vertexRangeOfStitches,
  viewerMode,
  viewerPolicy,
  writeLooks,
} from "../src/three/index.ts";
import { fakeGl } from "./support/fake-gl.ts";
import { METRICS, fixtureAPart, forAll, genSavable, profileOf, readPart, roundPieceText, withYarns } from "./support/fixtures.ts";

const yarnIds = ["A", "B", "C"];

describe("política (secciones 6 y 6c)", () => {
  it("constantes iniciales de las enmiendas V-1 y V-4", () => {
    assert.equal(LOD_STITCH_BUDGET, 20_000);
    assert.equal(SCENE_HARD_STITCH_CAP, 200_000);
    assert.equal(RECOMMENDED_SCENE_STITCHES, 40_000);
    assert.equal(RESERVE_GROWTH, 1.5);
    assert.equal(MAX_YARNS, 32);
  });

  it("modo por puntos de la escena", () => {
    assert.equal(viewerMode(0), "full");
    assert.equal(viewerMode(40_000), "full");
    assert.equal(viewerMode(40_001), "degraded");
    assert.equal(viewerMode(200_000), "degraded");
    assert.equal(viewerMode(200_001), "silhouettes");
    assert.equal(viewerMode(Number.NaN), "full");
  });

  it("relief solo si se pide, dentro del presupuesto y con un contexto completo", () => {
    assert.deepEqual(viewerPolicy(1_800, "relief"), { mode: "full", lod: "relief", lodForced: false, maxPixelRatio: null });
    assert.deepEqual(viewerPolicy(20_001, "relief"), { mode: "full", lod: "smooth", lodForced: true, maxPixelRatio: null });
    assert.deepEqual(viewerPolicy(50_000, "relief"), { mode: "degraded", lod: "smooth", lodForced: true, maxPixelRatio: 1 });
    assert.deepEqual(viewerPolicy(1_800, "smooth"), { mode: "full", lod: "smooth", lodForced: false, maxPixelRatio: null });
    assert.equal(viewerPolicy(1_800, "relief", { limitedContext: true }).lod, "smooth");
    assert.equal(viewerPolicy(300_000, "relief").mode, "silhouettes");
  });

  it("la capacidad crece por 1,5 solo cuando no alcanza", () => {
    assert.equal(grownCapacity(100, 80), 100);
    assert.equal(grownCapacity(100, 100), 100);
    assert.equal(grownCapacity(100, 101), 152);
    assert.equal(grownCapacity(0, 0), 0);
    forAll("capacidad", (r) => ({ cur: r.int(0, 10_000), need: r.int(0, 20_000) }), ({ cur, need }) => {
      const c = grownCapacity(cur, need);
      assert.ok(c >= need && c >= cur);
      if (need > cur) assert.ok(c <= Math.ceil(need * 1.5));
    });
  });
});

describe("atributos reservados (sección 5)", () => {
  const meshA = () => buildPartMesh(fixtureAPart(), yarnIds, profileOf(fixtureAPart()));

  it("copia la malla, marca solo el rango usado y fija el rango de dibujo", () => {
    const mesh = meshA();
    const b = new PartBuffers(mesh);
    const g = b.geometry;
    assert.ok(b.vertexCapacity >= Math.ceil(mesh.vertexCount * 1.5) - 1);
    assert.deepEqual((g.getAttribute("position").array as Float32Array).subarray(0, mesh.vertexCount * 3), mesh.positions);
    assert.deepEqual((g.getAttribute("yarn").array as Uint8Array).subarray(0, mesh.vertexCount), mesh.yarn);
    assert.deepEqual((g.getAttribute("loop").array as Uint8Array).subarray(0, mesh.vertexCount), mesh.loop);
    assert.deepEqual((g.getAttribute("seed").array as Uint8Array).subarray(0, mesh.vertexCount), mesh.seed);
    assert.deepEqual((g.getIndex()!.array as Uint32Array).subarray(0, mesh.indexCount), mesh.indices);
    assert.deepEqual(g.drawRange, { start: 0, count: mesh.indexCount });
    const pos = g.getAttribute("position") as THREE.BufferAttribute;
    assert.deepEqual(pos.updateRanges, [{ start: 0, count: mesh.vertexCount * 3 }]);
    assert.equal(b.lastUpload.attributes, 7, "posición, normal, uv, yarn, loop, seed (R3) e índice");
    assert.ok(g.boundingSphere && g.boundingSphere.radius > 0);
  });

  it("una malla más chica reutiliza los búferes (misma geometría, sin crecer)", () => {
    const b = new PartBuffers(meshA());
    const geometry = b.geometry;
    const small = buildPartMesh(fixtureAPart(20), yarnIds, profileOf(fixtureAPart(20)));
    const st = b.write(small);
    assert.equal(st.grew, false);
    assert.equal(b.geometry, geometry);
    assert.equal(b.geometry.drawRange.count, small.indexCount);
    assert.equal(b.growths, 0);
  });

  it("una malla que no cabe crece por 1,5 con geometría nueva y la anterior se libera", () => {
    const small = buildPartMesh(fixtureAPart(11), yarnIds, profileOf(fixtureAPart(11)));
    const big = buildPartMesh(fixtureAPart(60), yarnIds, profileOf(fixtureAPart(60)));
    const b = new PartBuffers(small);
    const old = b.geometry;
    let disposed = false;
    old.addEventListener("dispose", () => (disposed = true));
    const st = b.write(big);
    assert.equal(st.grew, true);
    assert.notEqual(b.geometry, old);
    assert.ok(disposed);
    assert.equal(b.vertexCapacity, Math.ceil(big.vertexCount * 1.5));
    assert.deepEqual((b.geometry.getAttribute("normal").array as Float32Array).subarray(0, big.vertexCount * 3), big.normals);
  });

  it("recolorear sube solo el rango de `yarn` (G6 de punta a punta)", () => {
    const part = readPart(`${roundPieceText("Cabeza", 6, 4, 3)}`, "cabeza");
    const mesh = buildPartMesh(part, yarnIds, profileOf(part));
    const b = new PartBuffers(mesh);
    const before = b.versions();
    const recolored = structuredClone(part);
    const r = recolored.rounds[3]!;
    r.items = [{ type: "color", yarn: "B" }, ...r.items];
    const range = colorizePartMesh(mesh, recolored, yarnIds);
    assert.ok(range.to > range.from);
    const st = b.writeYarnRange(range.from, range.to);
    assert.equal(st.attributes, 1);
    assert.equal(b.versions() - before, 1, "solo `yarn` sube de versión");
    assert.deepEqual((b.geometry.getAttribute("yarn") as THREE.BufferAttribute).updateRanges, [{ start: range.from, count: range.to - range.from }]);
    assert.deepEqual((b.geometry.getAttribute("yarn").array as Uint8Array).subarray(0, mesh.vertexCount), mesh.yarn);
    assert.deepEqual(b.writeYarnRange(5, 5), { attributes: 0, bytes: 0, grew: false });
  });

  it("documentos savable al azar: los atributos reservados son la malla (prefijo exacto)", () => {
    forAll(
      "atributos",
      (r) => genSavable(r),
      (doc) => {
        const ids = doc.yarns.map((y) => y.id);
        for (const part of doc.parts) {
          const mesh = buildPartMesh(part, ids, profileOf(part, METRICS));
          const b = new PartBuffers(mesh);
          assert.ok(b.vertexCapacity >= mesh.vertexCount && b.indexCapacity >= mesh.indexCount);
          assert.deepEqual((b.geometry.getAttribute("uv").array as Float32Array).subarray(0, mesh.vertexCount * 2), mesh.uvs);
          assert.deepEqual((b.geometry.getIndex()!.array as Uint32Array).subarray(0, mesh.indexCount), mesh.indices);
          b.dispose();
        }
      },
      60,
    );
  });
});

describe("selección y resaltado sin GPU", () => {
  const part = fixtureAPart();
  const mesh = buildPartMesh(part, yarnIds, profileOf(part));

  it("stitchLocation da la vuelta concreta y el punto dentro de ella", () => {
    assert.deepEqual(stitchLocation(mesh, 0), { roundIndex: 0, stitchInRound: 0 });
    assert.deepEqual(stitchLocation(mesh, 6), { roundIndex: 1, stitchInRound: 0 });
    assert.deepEqual(stitchLocation(mesh, 1_799), { roundIndex: 38, stitchInRound: 5 });
    assert.equal(stitchLocation(mesh, 1_800), null);
    assert.equal(stitchLocation(mesh, -1), null);
  });

  it("el rango de vértices de una vuelta contiene exactamente los triángulos de sus puntos", () => {
    for (const r of [0, 5, 20, 38]) {
      const s0 = mesh.roundStart[r]!;
      const s1 = mesh.roundStart[r + 1]!;
      const { from, to } = vertexRangeOfStitches(mesh, s0, s1);
      assert.ok(to > from);
      for (let t = 0; t < mesh.indexCount / 3; t++) {
        const inside = [0, 1, 2].every((k) => mesh.indices[t * 3 + k]! >= from && mesh.indices[t * 3 + k]! < to);
        const own = mesh.faceStitch[t]! >= s0 && mesh.faceStitch[t]! < s1;
        assert.equal(inside, own, `vuelta ${r}, triángulo ${t}`);
      }
    }
  });
});

describe("tabla por lana en uniformes (sección 6b)", () => {
  it("escribe color lineal y aspecto, acota y avisa cuántas entradas cambiaron", () => {
    const t = createYarnTable();
    assert.equal(t.color.value.length, 32 * 3);
    const n1 = writeLooks(t, [{ hex: "#FFFFFF", halo: 1, sheen: 0.5, definition: 2 }]);
    assert.ok(n1 >= 1);
    assert.deepEqual(Array.from(t.color.value.subarray(0, 3)), [1, 1, 1]);
    // R4: 4 valores por lana; el metalizado omitido vale 0.
    assert.equal(t.look.value.length, 32 * 4);
    assert.deepEqual(Array.from(t.look.value.subarray(0, 4)), [1, 0.5, 1, 0]);
    assert.equal(writeLooks(t, [{ hex: "#FFFFFF", halo: 1, sheen: 0.5, definition: 2 }]), 0, "lo mismo no cambia nada");
    const c = new THREE.Color("#BA222C");
    assert.equal(writeLooks(t, [{ hex: "#FFFFFF", halo: 1, sheen: 0.5, definition: 1 }], { yarn: 0, look: { hex: "#BA222C", halo: 0, sheen: 0, definition: 0 } }), 1);
    assert.ok(Math.abs(t.color.value[0]! - c.r) < 1e-6);
    assert.deepEqual(Array.from(t.look.value.subarray(0, 4)), [0, 0, 0, 0]);
    assert.equal(writeLooks(t, [{ hex: "#FFFFFF", halo: 1, sheen: 0.5, definition: 1, metallic: 0.15 }]), 1, "el metalizado cuenta como cambio");
    assert.ok(Math.abs(t.look.value[3]! - 0.15) < 1e-6);
  });
});

describe("material (sección 6b; enmienda V-2)", () => {
  const compile = (lod: "relief" | "smooth") => {
    const table = createYarnTable();
    const m = createFiberMaterial(table, lod, createStitchNormalMap(8));
    const lib = THREE.ShaderLib.physical;
    const shader = { uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
    const v0 = shader.vertexShader;
    const f0 = shader.fragmentShader;
    m.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    return { m, shader, v0, f0, table };
  };

  for (const lod of ["relief", "smooth"] as const) {
    it(`${lod}: todas las inserciones se aplican, con varyings flat y la tabla en el sombreador de vértices`, () => {
      const { m, shader, table } = compile(lod);
      assert.equal(m.customProgramCacheKey(), PROGRAM_CACHE_KEYS[lod]);
      const v = shader.vertexShader;
      const f = shader.fragmentShader;
      assert.match(v, /uniform vec3 uYarnColor\[32\];/);
      assert.match(v, /vYarnColor = uYarnColor\[yarnIndex\];/);
      assert.match(v, /flat varying vec3 vYarnColor;/);
      assert.match(f, /flat varying vec3 vYarnColor;/);
      assert.doesNotMatch(f, /uniform vec3 uYarnColor/, "la tabla no se lee en el de fragmentos");
      assert.doesNotMatch(f + v, /sampler2D uYarn|DataTexture/, "sin textura de datos");
      for (const s of ["diffuseColor.rgb *= vYarnColor;", "FIBER_SHEEN_ROUGHNESS * vYarnLook.y", "fiberFresnel", "HIGHLIGHT_EMISSIVE * vHighlight", "FIBER_SHEEN_SPECULAR * vYarnLook.y", "normalScale * fiberRelief"]) {
        assert.ok(f.includes(s), `falta «${s}»`);
      }
      assert.equal(f.includes("LOOP_EDGE_SHADE * loopEdge"), lod === "relief");
      assert.equal(shader.uniforms.uYarnColor, table.color, "la tabla es compartida, no se copia");
      assert.equal(m.normalMap !== null, lod === "relief");
    });
  }

  it("las constantes de fibra son #define fijos: el texto del programa no depende de las lanas", () => {
    const a = compile("relief");
    writeLooks(a.table, [{ hex: "#123456", halo: 1, sheen: 1, definition: 1 }]);
    const b = compile("relief");
    assert.equal(a.shader.fragmentShader, b.shader.fragmentShader);
    assert.equal(a.shader.vertexShader, b.shader.vertexShader);
  });

  it("el relieve es procedural (sin archivos de imagen) y simétrico entre las dos patas de la V (sin cabos: R3)", () => {
    const n = 16;
    const h = stitchHeightField(n, { plies: 0 });
    assert.ok(h.every(Number.isFinite));
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) assert.ok(Math.abs(h[y * n + x]! - h[y * n + (n - 1 - x)]!) < 1e-6);
    const tex = createStitchNormalMap(n);
    assert.ok(tex instanceof THREE.DataTexture);
    assert.equal(tex.image.width, n);
  });
});

describe("escena completa en los búferes", () => {
  it("las copias comparten la geometría: una sola subida por parte", () => {
    const head = readPart(roundPieceText("Cabeza", 6, 6, 4), "cabeza");
    const ear = { ...readPart(roundPieceText("Oreja", 6, 2, 2), "oreja"), copies: 2 };
    const s = buildScene({ pattern: withYarns([head, ear]), metrics: () => METRICS });
    const ears = s.instances.filter((i) => i.partId === "oreja");
    assert.equal(ears.length, 2);
    assert.equal(ears[0]!.mesh, ears[1]!.mesh);
  });
});

describe("límites entre paquetes (CA4-V8, ADR 0010 sección 9)", () => {
  const src = new URL("../src/", import.meta.url);
  const files = (dir: URL): URL[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(new URL(`${e.name}/`, dir)) : e.name.endsWith(".ts") ? [new URL(e.name, dir)] : []));
  const imports = (u: URL) => [...readFileSync(u, "utf8").matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]!);

  it("viewer-3d no importa stitch-render, yarn-catalog, React ni r3f", () => {
    for (const f of files(src)) for (const i of imports(f)) assert.ok(!/stitch-render|yarn-catalog|^react|@react-three/.test(i), `${f.pathname} importa ${i}`);
  });

  it("solo src/three importa three; la parte pura no", () => {
    for (const f of files(src)) {
      const usesThree = imports(f).some((i) => i === "three" || i.startsWith("three/"));
      if (usesThree) assert.match(f.pathname, /\/src\/three\//, f.pathname);
    }
  });

  it("ninguna textura viene de un archivo de imagen", () => {
    for (const f of files(src)) assert.doesNotMatch(readFileSync(f, "utf8"), /TextureLoader|ImageLoader|\.(png|jpe?g|webp|ktx2)["']/i, f.pathname);
  });
});

/*
 * Escena e iluminación (R1; plan de realismo 3D, sección 4) con un `WebGLRenderer` falso (sin GPU): entorno puesto
 * antes de compilar, luces fijas, sombra de contacto horneada solo cuando cambia la geometría, fuera de `pick` y de
 * `bounds`, liberada en `dispose`, y sombras propias y tone mapping detrás de sus constantes.
 */
describe("escena e iluminación (R1)", () => {
  const looks = [{ hex: "#BA222C", halo: 0, sheen: 0, definition: 0 }];
  const headText = roundPieceText("Cabeza", 6, 6, 4);
  const sceneOf = (texts: string[], previous?: ReturnType<typeof buildScene>["cache"]) =>
    buildScene({ pattern: withYarns(texts.map((t, i) => readPart(t, `p${i}`))), metrics: () => METRICS, ...(previous ? { previous } : {}) });
  /** Programador manual del horneado diferido (R1-15): `run()` corre lo pendiente, como si el hilo quedara libre. */
  const manualIdle = () => {
    let queue: Array<() => void> = [];
    return {
      schedule: (fn: () => void) => {
        queue.push(fn);
        return () => void (queue = queue.filter((x) => x !== fn));
      },
      run: () => {
        const q = queue;
        queue = [];
        for (const fn of q) fn();
      },
      get size() {
        return queue.length;
      },
    };
  };
  const mount = (o: { shadowMap?: boolean; toneMapping?: "canvas" | "aces" | "agx" } = {}) => {
    const f = fakeGl();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 1000);
    const idle = manualIdle();
    let frames = 0;
    const r = createThreeRenderer({ gl: f.gl, scene, camera, invalidate: () => void frames++, scheduleIdle: idle.schedule, ...o });
    return { f, scene, camera, r, idle, frames: () => frames };
  };
  const contactRenders = (calls: ReturnType<typeof fakeGl>["calls"]) => calls.filter((c) => (c.name === "render" || c.name === "setRenderTarget") && c.renderTarget?.texture.name.startsWith("loopita-contact"));
  const byName = (scene: THREE.Scene, name: string) => scene.getObjectByName(name) as THREE.Mesh | THREE.DirectionalLight | undefined;

  it("constantes nuevas: valores iniciales (por validar con fotos), sombras propias apagadas y tone mapping sin tocar", () => {
    assert.equal(SHADOW_MAP_ENABLED, false);
    assert.equal(TONE_MAPPING, "canvas");
    assert.ok(CONTACT_SHADOW_RESOLUTION <= 256);
    assert.ok(ENVIRONMENT_INTENSITY > 0 && ENVIRONMENT_INTENSITY <= 1);
    assert.deepEqual([...SCENERY_PROGRAM_NAMES], ["loopita-contact-depth", "loopita-contact-blur-h", "loopita-contact-blur-v", "loopita-contact-plane"]);
    const src = readFileSync(new URL("../src/three/constants.ts", import.meta.url), "utf8");
    const r1 = src.slice(src.indexOf("Escena e iluminación (R1)"));
    const docs = (r1.match(/\/\*\*[\s\S]*?\*\/\s*export const \w+/g) ?? []).filter((d) => !d.endsWith("SCENERY_PROGRAM_NAMES"));
    assert.ok(docs.length >= 12);
    // R4 revisó las "calibrar en R4" (enmienda RR4-12): sin fotos, quedan como "validar con fotos".
    for (const raw of docs) {
      const d = raw.replace(/\s*\n\s*\*\s*/g, " ");
      assert.match(d, /[Vv]alor inicial; validar con fotos \(referencia-pb-3d §5/, d);
      assert.doesNotMatch(d, /calibrar en R4/, d);
    }
  });

  it("contactShadowLayout: plano cuadrado bajo la huella, debajo del punto más bajo; nulo sin caja", () => {
    const l = contactShadowLayout([-1, 0, -2], [3, 4, 2])!;
    const radius = 0.5 * Math.hypot(4, 4, 4);
    assert.deepEqual(l.center, [1, -CONTACT_SHADOW_FLOOR_OFFSET * radius, 0]);
    assert.equal(l.size, 4 * CONTACT_SHADOW_SPREAD);
    assert.equal(l.reach, CONTACT_SHADOW_REACH * radius);
    assert.equal(contactShadowLayout([0, 0, 0], [0, 0, 0]), null);
    assert.equal(contactShadowLayout([0, 0, 0], [Number.NaN, 1, 1]), null);
    assert.equal(contactShadowLayout([1, 1, 1], [0, 2, 2]), null);
    forAll(
      "sombra de contacto",
      (r) => {
        const min = [r.int(-50, 50), r.int(-50, 50), r.int(-50, 50)];
        return { min, max: min.map((x) => x + r.int(0, 30) + r.int(0, 9) / 10) };
      },
      ({ min, max }) => {
        const out = contactShadowLayout(min, max);
        if (max.every((x, i) => x === min[i])) return assert.equal(out, null);
        assert.ok(out);
        assert.ok(out.size >= Math.max(max[0]! - min[0]!, max[2]! - min[2]!), "cubre la huella");
        assert.ok(out.center[1] < min[1]!, "bajo el punto más bajo");
        assert.ok(out.reach > 0 && out.size > 0 && out.center.every(Number.isFinite));
      },
    );
  });

  it("la profundidad de three todavía tiene la línea que reemplaza la sombra (aviso al subir three)", () => {
    assert.ok(THREE.ShaderLib.depth.fragmentShader.includes("gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );"));
  });

  it("al montar: entorno puesto antes de compilar, dos programas del material más el plano, y un horneado de sonda", () => {
    const { f, scene, r } = mount();
    const compiles = f.calls.filter((c) => c.name === "compile");
    assert.equal(compiles.length, 2);
    assert.deepEqual(compiles.map((c) => c.materials!.filter((n) => n.startsWith("loopita-fiber"))), [["loopita-fiber-relief"], ["loopita-fiber-smooth"]]);
    for (const c of compiles) {
      assert.ok(c.environment, "scene.environment ya está puesto en gl.compile");
      assert.equal(c.environment, scene.environment);
      assert.ok(c.materials!.includes("loopita-contact-plane"), "el plano también se compila");
    }
    assert.equal(scene.environmentIntensity, ENVIRONMENT_INTENSITY);
    // El horneado de sonda (profundidad y desenfoque) va después de compilar y deja el destino en la pantalla.
    const firstCompile = f.calls.indexOf(compiles[0]!);
    const probe = contactRenders(f.calls);
    assert.equal(probe.filter((c) => c.name === "render").length, 3, "profundidad + dos pasadas");
    assert.ok(f.calls.indexOf(probe[0]!) > firstCompile);
    assert.equal(f.calls.at(-1)?.name, "setRenderTarget");
    assert.equal(f.calls.at(-1)?.renderTarget, null);
    const st = r.stats();
    assert.equal(st.contactShadowBakes, 0, "la sonda no cuenta");
    assert.equal(st.environment, true);
    assert.equal(st.contactShadow, false, "sin piezas no hay sombra visible");
  });

  it("espera a la GPU del entorno una vez, en el primer setScene con piezas: no al montar ni en siluetas (R1-13)", () => {
    const { f, r } = mount();
    const waits = () => f.calls.filter((c) => c.name === "readPixels").length;
    assert.equal(waits(), 0, "al montar no se bloquea");
    const s = sceneOf([headText]);
    r.setScene({ instances: s.instances, stitchCount: SCENE_HARD_STITCH_CAP + 1 }, looks);
    r.setScene({ instances: [] }, looks);
    assert.equal(waits(), 0, "en siluetas y sin piezas tampoco");
    r.setScene(s, looks);
    assert.equal(waits(), 1);
    const i = f.calls.findIndex((c) => c.name === "readPixels");
    assert.equal(f.calls[i]!.renderTarget, null);
    assert.ok(contactRenders(f.calls.slice(i)).length > 0, "la espera va antes del horneado");
    r.setScene(sceneOf([roundPieceText("Cabeza", 6, 7, 4)]), looks);
    r.setLooks(looks);
    assert.equal(waits(), 1, "una sola vez");
  });

  it("luces fijas en el mundo (no siguen a la cámara) con relleno del lado opuesto", () => {
    const { scene, camera, r } = mount();
    r.setScene(sceneOf([headText]), looks);
    const key = byName(scene, "loopita-luz-principal") as THREE.DirectionalLight;
    const fill = byName(scene, "loopita-luz-relleno") as THREE.DirectionalLight;
    assert.ok(key?.isDirectionalLight && fill?.isDirectionalLight);
    assert.equal(camera.children.length, 0, "nada pegado a la cámara");
    const dir = (l: THREE.DirectionalLight) => l.getWorldPosition(new THREE.Vector3()).sub(l.target.getWorldPosition(new THREE.Vector3())).normalize();
    const k0 = dir(key);
    assert.ok(k0.distanceTo(new THREE.Vector3(...KEY_LIGHT_DIRECTION).normalize()) < 1e-9);
    assert.ok(dir(fill).distanceTo(new THREE.Vector3(...FILL_LIGHT_DIRECTION).normalize()) < 1e-9);
    assert.ok(dir(fill).dot(k0) < 0, "el relleno llega del lado opuesto");
    camera.position.set(40, -10, -30);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    scene.updateMatrixWorld(true);
    assert.ok(dir(key).distanceTo(k0) < 1e-9, "mover la cámara no mueve la luz");
    // La luz apunta al centro de la escena.
    const b = r.bounds()!;
    assert.ok(key.target.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3(...b.center)) < 1e-9);
  });

  it("la sombra se hornea al cambiar la geometría y no con aspectos, vista previa, resaltado, A/B, nivel de detalle ni recoloreo", () => {
    const { f, scene, r, idle } = mount();
    const pattern = withYarns([readPart(headText, "p0")]);
    const s1 = buildScene({ pattern, metrics: () => METRICS });
    r.setScene(s1, looks);
    assert.equal(r.stats().contactShadowBakes, 1);
    assert.equal(r.stats().contactShadow, true);
    const plane = byName(scene, "loopita-contact-shadow") as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    const texture = plane.material.map;
    f.mark();
    r.setLooks([{ hex: "#123456", halo: 1, sheen: 1, definition: 1 }]);
    r.setPreviewOverride({ yarn: 0, look: { hex: "#25A8A6", halo: 0, sheen: 0, definition: 0 } });
    r.setPreviewOverride(null);
    r.setHighlight({ partId: "p0", roundIndex: 2 });
    r.setHighlight(null);
    r.setMaterialVariant("base");
    assert.equal(byName(scene, "loopita-contact-shadow"), plane, "mismo plano en las dos variantes");
    assert.equal(plane.material.map, texture);
    assert.equal(plane.visible, true);
    r.setMaterialVariant("fiber");
    r.setLod("smooth");
    r.setLod("relief");
    // La misma escena otra vez (`kept`) y una recoloreada (`recolored`: misma forma).
    const s2 = buildScene({ pattern, metrics: () => METRICS, previous: s1.cache });
    assert.ok(s2.updates.every((u) => u.kind === "kept"));
    r.setScene(s2, looks);
    const recolored = withYarns([readPart(headText, "p0")]);
    recolored.parts[0]!.rounds[3]!.items = [{ type: "color", yarn: "B" }, ...recolored.parts[0]!.rounds[3]!.items];
    const s3 = buildScene({ pattern: recolored, metrics: () => METRICS, previous: s2.cache });
    assert.deepEqual(s3.updates.map((u) => u.kind), ["recolored"]);
    r.setScene(s3, looks);
    assert.equal(r.stats().contactShadowBakes, 1, "sin horneados nuevos");
    assert.deepEqual(contactRenders(f.since()), [], "ni un dibujo a la textura de la sombra");
    // Cambiar la forma sí la hornea, una vez, cuando el hilo queda libre (R1-15).
    r.setScene(sceneOf([roundPieceText("Cabeza", 6, 7, 4)], s3.cache), looks);
    assert.equal(r.stats().contactShadowBakes, 1, "no dentro de la edición");
    assert.equal(r.stats().contactShadowPending, true);
    idle.run();
    assert.equal(r.stats().contactShadowBakes, 2);
    assert.equal(r.stats().contactShadowPending, false);
    // Una oreja más (otra parte) también, y al momento: es otra escena.
    r.setScene(sceneOf([roundPieceText("Cabeza", 6, 7, 4), roundPieceText("Oreja", 6, 2, 2)]), looks);
    assert.equal(r.stats().contactShadowBakes, 3);
  });

  it("con el contexto perdido el horneado diferido no corre ni cuenta (QA R1-15)", () => {
    const { f, r, idle } = mount();
    const s1 = sceneOf([headText]);
    r.setScene(s1, looks);
    const bakes = r.stats().contactShadowBakes;
    r.setScene(sceneOf([roundPieceText("Cabeza", 6, 7, 4)], s1.cache), looks);
    assert.equal(r.stats().contactShadowPending, true);
    f.setContextLost(true);
    f.mark();
    idle.run();
    assert.equal(r.stats().contactShadowBakes, bakes, "sin horneado con el contexto perdido");
    assert.deepEqual(contactRenders(f.since()), [], "ni un dibujo a la textura de la sombra");
    f.setContextLost(false);
    r.dispose();
  });

  it("después de una edición la sombra se hornea fuera de la edición, y varias ediciones seguidas se juntan (R1-15)", () => {
    const { f, r, idle, frames } = mount();
    r.setScene(sceneOf([headText]), looks);
    assert.equal(r.stats().contactShadowBakes, 1, "la primera escena se hornea al momento");
    f.mark();
    for (const plateau of [5, 6, 7, 8]) r.setScene(sceneOf([roundPieceText("Cabeza", 6, plateau, 4)]), looks);
    assert.deepEqual(contactRenders(f.since()), [], "ningún dibujo de la sombra dentro de las ediciones");
    assert.equal(idle.size, 1, "un solo horneado programado");
    const before = frames();
    idle.run();
    assert.equal(r.stats().contactShadowBakes, 2, "las cuatro ediciones, un horneado");
    assert.equal(contactRenders(f.since()).filter((c) => c.name === "render").length, 3);
    assert.equal(frames(), before + 1, "pide un frame para mostrar la sombra nueva");
    // Pasar a siluetas o liberar cancela lo pendiente.
    r.setScene(sceneOf([roundPieceText("Cabeza", 6, 9, 4)]), looks);
    assert.equal(idle.size, 1);
    r.setScene({ instances: sceneOf([headText]).instances, stitchCount: SCENE_HARD_STITCH_CAP + 1 }, looks);
    assert.equal(idle.size, 0);
    assert.equal(r.stats().contactShadowPending, false);
    r.setScene(sceneOf([headText]), looks);
    r.setScene(sceneOf([roundPieceText("Cabeza", 6, 9, 4)]), looks);
    assert.equal(idle.size, 1);
    r.dispose();
    assert.equal(idle.size, 0);
  });

  it("modo siluetas: no hornea ni dibuja nada y oculta la sombra; al volver, la hornea otra vez", () => {
    const { f, r } = mount();
    const s = sceneOf([headText]);
    r.setScene(s, looks);
    f.mark();
    r.setScene({ instances: s.instances, stitchCount: SCENE_HARD_STITCH_CAP + 1 }, looks);
    assert.equal(r.policy.mode, "silhouettes");
    assert.deepEqual(f.since().filter((c) => c.name === "render" || c.name === "setRenderTarget"), []);
    assert.equal(r.stats().contactShadow, false);
    assert.equal(r.stats().contactShadowBakes, 1);
    r.setScene(sceneOf([headText]), looks);
    assert.equal(r.stats().contactShadow, true);
    assert.equal(r.stats().contactShadowBakes, 2);
    // Sin partes: se oculta sin dibujar.
    f.mark();
    r.setScene({ instances: [] }, looks);
    assert.equal(r.stats().contactShadow, false);
    assert.deepEqual(contactRenders(f.since()), []);
  });

  it("la sombra queda fuera de `bounds` y de `pick`", () => {
    const { scene, camera, r } = mount();
    r.setScene(sceneOf([headText]), looks);
    const b = r.bounds()!;
    const root = scene.getObjectByName("loopita-amigurumi")!;
    const box = new THREE.Box3();
    root.updateMatrixWorld(true);
    for (const m of root.children as THREE.Mesh[]) box.union(m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld));
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    assert.ok(Math.abs(b.radius - sphere.radius) < 1e-9, "el radio es el de las piezas");
    const plane = byName(scene, "loopita-contact-shadow") as THREE.Mesh;
    assert.ok(plane.scale.x > 2 * b.radius * 0.9, "el plano es más ancho que la pieza");

    camera.position.set(b.center[0], b.center[1] + b.radius, b.center[2] + 4 * b.radius);
    camera.lookAt(...b.center);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();
    assert.equal(r.pick(0, 0)?.partId, "p0", "el centro toca la pieza");
    // Un punto del plano fuera de la pieza: el rayo no toca la caja de la pieza, solo el plano.
    const half = plane.scale.x / 2;
    const p = plane.position.clone().add(new THREE.Vector3(0.9 * half, 0, 0.9 * half));
    const ray = new THREE.Ray(camera.position.clone(), p.clone().sub(camera.position).normalize());
    assert.equal(ray.intersectsBox(box), false);
    const ndc = p.clone().project(camera);
    assert.ok(Math.abs(ndc.x) < 1 && Math.abs(ndc.y) < 1, "el punto se ve");
    assert.equal(r.pick(ndc.x, ndc.y), null);
  });

  it("dispose restaura el entorno previo, quita luces y sombra y libera sus texturas", () => {
    const f = fakeGl();
    const scene = new THREE.Scene();
    const previous = new THREE.Texture();
    scene.environment = previous;
    scene.environmentIntensity = 0.3;
    const r = createThreeRenderer({ gl: f.gl, scene, camera: new THREE.PerspectiveCamera(), invalidate: () => {} });
    r.setScene(sceneOf([headText]), looks);
    const env = scene.environment!;
    assert.notEqual(env, previous);
    const plane = byName(scene, "loopita-contact-shadow") as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
    const freed: string[] = [];
    (env as unknown as { renderTarget: THREE.WebGLRenderTarget }).renderTarget.addEventListener("dispose", () => freed.push("entorno")); // el destino del PMREM, no solo su textura
    plane.material.addEventListener("dispose", () => freed.push("plano"));
    const original = THREE.WebGLRenderTarget.prototype.dispose;
    THREE.WebGLRenderTarget.prototype.dispose = function (this: THREE.WebGLRenderTarget) {
      if (this.texture.name.startsWith("loopita-contact")) freed.push(this.texture.name);
      return original.call(this);
    };
    try {
      r.dispose();
    } finally {
      THREE.WebGLRenderTarget.prototype.dispose = original;
    }
    assert.equal(scene.environment, previous);
    assert.equal(scene.environmentIntensity, 0.3);
    assert.deepEqual(freed.sort(), ["entorno", "loopita-contact-shadow", "loopita-contact-shadow-blur", "plano"]);
    assert.equal(scene.getObjectByName("loopita-escena"), undefined);
    assert.equal(scene.getObjectByName("loopita-amigurumi"), undefined);
    assert.equal(scene.children.length, 0);
  });

  it("el destino del PMREM del entorno se libera en dispose y antes de rehacerlo al restaurar el contexto", () => {
    const original = THREE.WebGLRenderTarget.prototype.dispose;
    const freed: THREE.WebGLRenderTarget[] = [];
    THREE.WebGLRenderTarget.prototype.dispose = function (this: THREE.WebGLRenderTarget) {
      if (this.texture.name === "loopita-entorno") freed.push(this);
      return original.call(this);
    };
    try {
      const { f, scene, r } = mount();
      r.setScene(sceneOf([headText]), looks);
      const first = scene.environment!;
      // El destino que contiene la textura del entorno (el de `fromScene`) escucha su propio evento `dispose`.
      const events: string[] = [];
      const targetOf = (t: THREE.Texture) => (t as unknown as { renderTarget: THREE.WebGLRenderTarget | null }).renderTarget;
      const t1 = targetOf(first);
      assert.ok(t1, "la textura del entorno pertenece a un WebGLRenderTarget");
      t1.addEventListener("dispose", () => events.push("primero"));
      f.canvas.dispatchEvent(new Event("webglcontextrestored"));
      assert.deepEqual(events, ["primero"], "restaurar el contexto libera el destino anterior");
      const t2 = targetOf(scene.environment!);
      assert.ok(t2 && t2 !== t1);
      t2.addEventListener("dispose", () => events.push("segundo"));
      r.dispose();
      assert.deepEqual(events, ["primero", "segundo"], "dispose libera el destino actual");
      assert.deepEqual(freed, [t1, t2]);
    } finally {
      THREE.WebGLRenderTarget.prototype.dispose = original;
    }
  });

  it("contexto restaurado: rehace el entorno y la sombra una vez", () => {
    const { f, scene, r } = mount();
    r.setScene(sceneOf([headText]), looks);
    const env = scene.environment!;
    let freed = false;
    (env as unknown as { renderTarget: THREE.WebGLRenderTarget }).renderTarget.addEventListener("dispose", () => (freed = true));
    f.canvas.dispatchEvent(new Event("webglcontextrestored"));
    assert.ok(freed);
    assert.notEqual(scene.environment, env);
    assert.equal(r.stats().environment, true);
    assert.equal(r.stats().contactShadowBakes, 2);
    r.dispose();
    f.canvas.dispatchEvent(new Event("webglcontextrestored")); // después de liberar no hace nada
    assert.equal(r.stats().contactShadowBakes, 2);
  });

  it("sombras propias detrás de su opción: proyectan y reciben, el mapa se rehace solo con la geometría, dispose restaura", () => {
    const { f, scene, r } = mount({ shadowMap: true });
    assert.equal(f.gl.shadowMap.enabled, true);
    assert.equal(f.gl.shadowMap.autoUpdate, false);
    r.setScene(sceneOf([headText]), looks);
    assert.equal(f.gl.shadowMap.needsUpdate, true);
    assert.equal((byName(scene, "loopita-luz-principal") as THREE.DirectionalLight).castShadow, true);
    const meshes = scene.getObjectByName("loopita-amigurumi")!.children as THREE.Mesh[];
    assert.ok(meshes.length > 0 && meshes.every((m) => m.castShadow && m.receiveShadow));
    f.gl.shadowMap.needsUpdate = false;
    r.setLooks(looks);
    r.setHighlight({ partId: "p0" });
    assert.equal(f.gl.shadowMap.needsUpdate, false, "aspectos y resaltado no rehacen el mapa");
    r.dispose();
    assert.equal(f.gl.shadowMap.enabled, false);
    assert.equal(f.gl.shadowMap.autoUpdate, true);

    const off = mount();
    off.r.setScene(sceneOf([headText]), looks);
    assert.equal(off.f.gl.shadowMap.enabled, false);
    assert.equal((byName(off.scene, "loopita-luz-principal") as THREE.DirectionalLight).castShadow, false);
  });

  it("tone mapping: `canvas` no lo toca; `agx` y `aces` lo fijan antes de compilar y dispose lo restaura", () => {
    const canvas = mount();
    assert.ok(canvas.f.calls.filter((c) => c.name === "compile").every((c) => c.toneMapping === THREE.ACESFilmicToneMapping));
    for (const [mode, expected] of [
      ["agx", THREE.AgXToneMapping],
      ["aces", THREE.ACESFilmicToneMapping],
    ] as const) {
      const f = fakeGl();
      f.gl.toneMapping = THREE.NeutralToneMapping;
      const r = createThreeRenderer({ gl: f.gl, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), invalidate: () => {}, toneMapping: mode });
      assert.ok(f.calls.filter((c) => c.name === "compile").every((c) => c.toneMapping === expected), mode);
      r.dispose();
      assert.equal(f.gl.toneMapping, THREE.NeutralToneMapping);
    }
  });
});

/*
 * QA de R1-15 (horneado diferido de la sombra): el programador por omisión (`setTimeout` y `requestIdleCallback`, o
 * solo `setTimeout` donde no existe, como en Safari), la cancelación en `dispose`, en una escena nueva y al restaurar
 * el contexto, que lo pendiente no se adelante con aspectos, resaltado, A/B ni nivel de detalle, y que un horneado
 * viejo que llegue tarde nunca use una geometría ya liberada.
 */
describe("QA R1-15: horneado diferido de la sombra", () => {
  const looks = [{ hex: "#BA222C", halo: 0, sheen: 0, definition: 0 }];
  const sceneOf = (texts: string[]) => buildScene({ pattern: withYarns(texts.map((t, i) => readPart(t, `p${i}`))), metrics: () => METRICS });
  const head = (plateau: number) => roundPieceText("Cabeza", 6, plateau, 4);
  const plain = (scheduleIdle?: (fn: () => void) => () => void) => {
    const f = fakeGl();
    const r = createThreeRenderer({ gl: f.gl, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), invalidate: () => {}, ...(scheduleIdle ? { scheduleIdle } : {}) });
    return { f, r };
  };
  type IdleGlobal = { requestIdleCallback?: unknown; cancelIdleCallback?: unknown };
  const withIdleGlobals = (ric: IdleGlobal["requestIdleCallback"], cic: IdleGlobal["cancelIdleCallback"], body: () => void) => {
    const g = globalThis as IdleGlobal;
    const prev = { ric: g.requestIdleCallback, cic: g.cancelIdleCallback };
    if (ric === undefined) delete g.requestIdleCallback;
    else g.requestIdleCallback = ric;
    if (cic === undefined) delete g.cancelIdleCallback;
    else g.cancelIdleCallback = cic;
    try {
      body();
    } finally {
      if (prev.ric === undefined) delete g.requestIdleCallback;
      else g.requestIdleCallback = prev.ric;
      if (prev.cic === undefined) delete g.cancelIdleCallback;
      else g.cancelIdleCallback = prev.cic;
    }
  };

  it("sin requestIdleCallback (Safari): hornea a los CONTACT_SHADOW_SETTLE_MS de la última edición; cada edición reinicia la espera", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    withIdleGlobals(undefined, undefined, () => {
      const { r } = plain();
      r.setScene(sceneOf([head(5)]), looks);
      assert.equal(r.stats().contactShadowBakes, 1);
      r.setScene(sceneOf([head(6)]), looks);
      t.mock.timers.tick(CONTACT_SHADOW_SETTLE_MS - 1);
      r.setScene(sceneOf([head(7)]), looks); // reinicia la espera
      t.mock.timers.tick(CONTACT_SHADOW_SETTLE_MS - 1);
      assert.equal(r.stats().contactShadowBakes, 1, "todavía no: la geometría no se asentó");
      assert.equal(r.stats().contactShadowPending, true);
      t.mock.timers.tick(1);
      assert.equal(r.stats().contactShadowBakes, 2, "un horneado para la ráfaga");
      assert.equal(r.stats().contactShadowPending, false);
      // Liberar con algo pendiente: el temporizador se cancela y no hornea después.
      r.setScene(sceneOf([head(8)]), looks);
      r.dispose();
      t.mock.timers.tick(10 * CONTACT_SHADOW_SETTLE_MS);
      assert.equal(r.stats().contactShadowBakes, 2, "nada después de dispose");
    });
  });

  it("con requestIdleCallback: lo pide con el tope CONTACT_SHADOW_IDLE_TIMEOUT_MS y dispose lo cancela", (t) => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const queued = new Map<number, () => void>();
    const timeouts: number[] = [];
    let next = 1;
    const ric = (cb: () => void, o?: { timeout: number }) => {
      timeouts.push(o?.timeout ?? -1);
      queued.set(next, cb);
      return next++;
    };
    const cic = (id: number) => void queued.delete(id);
    withIdleGlobals(ric, cic, () => {
      const { r } = plain();
      r.setScene(sceneOf([head(5)]), looks);
      r.setScene(sceneOf([head(6)]), looks);
      t.mock.timers.tick(CONTACT_SHADOW_SETTLE_MS);
      assert.deepEqual(timeouts, [CONTACT_SHADOW_IDLE_TIMEOUT_MS]);
      assert.equal(queued.size, 1);
      assert.equal(r.stats().contactShadowBakes, 1, "espera a que el hilo quede libre");
      for (const [id, cb] of [...queued]) {
        queued.delete(id);
        cb();
      }
      assert.equal(r.stats().contactShadowBakes, 2);
      // Otra edición; ya pedido el idle, dispose lo cancela.
      r.setScene(sceneOf([head(7)]), looks);
      t.mock.timers.tick(CONTACT_SHADOW_SETTLE_MS);
      assert.equal(queued.size, 1);
      r.dispose();
      assert.equal(queued.size, 0, "cancelIdleCallback en dispose");
    });
  });

  it("lo pendiente no se adelanta ni se reprograma con aspectos, vista previa, resaltado, A/B ni nivel de detalle", () => {
    const calls: Array<() => void> = [];
    let cancels = 0;
    const { f, r } = plain((fn) => {
      calls.push(fn);
      return () => void cancels++;
    });
    r.setScene(sceneOf([head(5)]), looks);
    r.setScene(sceneOf([head(6)]), looks);
    assert.equal(calls.length, 1);
    f.mark();
    r.setLooks([{ hex: "#123456", halo: 1, sheen: 1, definition: 1 }]);
    r.setPreviewOverride({ yarn: 0, look: { hex: "#25A8A6", halo: 0, sheen: 0, definition: 0 } });
    r.setPreviewOverride(null);
    r.setHighlight({ partId: "p0", roundIndex: 1 });
    r.setHighlight(null);
    r.setMaterialVariant("base");
    r.setMaterialVariant("fiber");
    r.setLod("smooth");
    r.setLod("relief");
    assert.equal(calls.length, 1, "nada se reprograma");
    assert.equal(cancels, 0, "nada se cancela");
    assert.equal(r.stats().contactShadowBakes, 1, "nada se hornea");
    assert.equal(r.stats().contactShadowPending, true);
    assert.deepEqual(f.since().filter((c) => c.renderTarget?.texture.name.startsWith("loopita-contact")), []);
    r.dispose();
  });

  it("una escena nueva y la restauración del contexto hornean al momento y cancelan lo pendiente", () => {
    let cancels = 0;
    const pending: Array<() => void> = [];
    const { f, r } = plain((fn) => {
      pending.push(fn);
      return () => void cancels++;
    });
    r.setScene(sceneOf([head(5)]), looks);
    r.setScene(sceneOf([head(6)]), looks);
    assert.equal(r.stats().contactShadowPending, true);
    r.setScene(sceneOf([head(6), roundPieceText("Oreja", 6, 2, 2)]), looks); // una parte más: otra escena
    assert.equal(r.stats().contactShadowBakes, 2, "al momento");
    assert.equal(r.stats().contactShadowPending, false);
    assert.equal(cancels, 1);
    r.setScene(sceneOf([head(7), roundPieceText("Oreja", 6, 2, 2)]), looks);
    assert.equal(r.stats().contactShadowPending, true);
    f.canvas.dispatchEvent(new Event("webglcontextrestored"));
    assert.equal(r.stats().contactShadowBakes, 3, "restaurar hornea al momento");
    assert.equal(r.stats().contactShadowPending, false);
    assert.equal(cancels, 2);
    r.dispose();
  });

  it("un horneado viejo que llega tarde (programador que no cancela) no usa geometrías liberadas ni hornea después de dispose", () => {
    const late: Array<() => void> = [];
    const { r } = plain((fn) => {
      late.push(fn);
      return () => {}; // no cancela: el peor caso
    });
    const freed = new Set<THREE.BufferGeometry>();
    const seen: THREE.BufferGeometry[] = [];
    const origDispose = THREE.BufferGeometry.prototype.dispose;
    const origBake = ContactShadow.prototype.bake;
    THREE.BufferGeometry.prototype.dispose = function (this: THREE.BufferGeometry) {
      freed.add(this);
      return origDispose.call(this);
    };
    ContactShadow.prototype.bake = function (this: ContactShadow, gl, meshes, layout) {
      for (const m of meshes) seen.push(m.geometry);
      return origBake.call(this, gl, meshes, layout);
    };
    try {
      r.setScene(sceneOf([head(5)]), looks);
      r.setScene(sceneOf([head(6)]), looks); // programa el horneado viejo
      r.setScene(sceneOf([head(7)]), looks); // otra edición de p0: diferido
      r.setScene(sceneOf([head(6), roundPieceText("Oreja", 6, 3, 2)]), looks); // otra escena: al momento
      r.setScene({ instances: [] }, looks); // todo liberado
      r.setScene(sceneOf([head(9), roundPieceText("Oreja", 6, 3, 2)]), looks);
      seen.length = 0;
      for (const fn of late) fn();
      for (const g of seen) assert.ok(!freed.has(g), "el horneado tardío usa una geometría liberada");
      const bakes = r.stats().contactShadowBakes;
      r.setScene(sceneOf([head(10), roundPieceText("Oreja", 6, 3, 2)]), looks);
      r.dispose();
      for (const fn of late) fn();
      assert.equal(r.stats().contactShadowBakes, bakes, "nada después de dispose");
    } finally {
      THREE.BufferGeometry.prototype.dispose = origDispose;
      ContactShadow.prototype.bake = origBake;
    }
  });
});
