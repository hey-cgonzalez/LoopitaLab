/**
 * QA de R4 ("Material y halo"): lo que `r4-material.test.ts` no cubría.
 *
 * - el campo del borde es simétrico en s ↔ 1 − s: por eso el giro de 180° del marco de `align` (R2-12), que invierte la
 *   v del tubo desde ese punto del tramo, no cambia el relieve ni deja costura;
 * - el atlas no mezcla el punto con el borde en los mipmaps que se usan de cerca (límites múltiplos de 32 filas), y la
 *   guarda cubre el corrimiento máximo del parallax;
 * - "neutro = base" en la tabla: un aspecto sin `metallic` escribe 0 en el cuarto valor y no cuenta como cambio;
 * - el sombreador del pelaje aplica todos sus reemplazos;
 * - el pelaje con copias, partes quitadas, `setScene` repetido, crecimiento de la capacidad, siluetas, resaltado y
 *   aspectos: no rehace la sombra, no sube atributos, sigue la geometría y no deja mallas colgando.
 *
 *   SEED=7 node --test test/qa-r4.test.ts
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as THREE from "three";
import type { Part } from "@loopitalab/pattern-core";
import { buildScene } from "../src/index.ts";
import {
  FUR_SHELLS_MAX,
  PARALLAX_MAX_OFFSET,
  SCENE_HARD_STITCH_CAP,
  STITCH_NORMAL_MAP_SIZE,
  createFurMaterial,
  createThreeRenderer,
  createYarnTable,
  rimSampleAt,
  stitchAtlasLayout,
  writeLooks,
} from "../src/three/index.ts";
import { fakeGl } from "./support/fake-gl.ts";
import { METRICS, forAll, readPart, roundPieceText, withYarns } from "./support/fixtures.ts";

describe("QA R4: borde, atlas y tabla", () => {
  it("propiedad: sin cabos, el campo del borde es simétrico en s ↔ 1 − s (el giro de `align`, R2-12, no cambia la V)", () => {
    forAll(
      "QA-R4-borde-simetrico",
      (r) => ({ u: r.next(), s: r.next() }),
      ({ u, s }) => {
        const a = rimSampleAt(u, s, { plies: 0 });
        const b = rimSampleAt(u, 1 - s, { plies: 0 });
        assert.ok(Math.abs(a.h - b.h) < 1e-9, `h(${u}, ${s}) = ${a.h} contra h(${u}, ${1 - s}) = ${b.h}`);
        assert.ok(Math.abs(a.w - b.w) < 1e-9, "mismo peso de la hebra");
        // La hebra espejada: el eje cambia el signo de su componente alrededor del tubo (el marco de three la sigue).
        if (a.w > 0) {
          assert.ok(Math.abs(Math.abs(a.dx) - Math.abs(b.dx)) < 1e-9 && Math.abs(Math.abs(a.dy) - Math.abs(b.dy)) < 1e-9, "eje espejado");
          assert.ok(a.dx * b.dx * a.dy * b.dy <= 1e-12, "la componente en s cambia de signo");
        }
      },
      400,
    );
  });

  it("con cabos, la torsión es quiral: en un tramo invertido por `align` cambia de sentido (diferencia acotada, hallazgo QA R4)", () => {
    // Las estrías de los cabos cruzan la hebra en diagonal: el espejo s ↔ 1 − s invierte la torsión. Solo pasa desde la
    // sección en que `align` gira el marco (perfiles que se doblan sobre sí mismos, borradores). Se acota la diferencia
    // para que un cambio del campo que la agrande no pase sin verse.
    let max = 0;
    forAll(
      "QA-R4-borde-quiral",
      (r) => ({ u: r.next(), s: r.next() }),
      ({ u, s }) => {
        max = Math.max(max, Math.abs(rimSampleAt(u, s).h - rimSampleAt(u, 1 - s).h));
      },
      400,
    );
    assert.ok(max > 0, "con cabos no es simétrico");
    assert.ok(max < 0.06, `diferencia máxima de H ${max.toFixed(4)}`);
  });

  it("atlas: los límites del punto, las guardas y el borde caen en múltiplos de 32 filas (mipmaps 0 a 5 sin mezcla) y la guarda cubre el parallax también en el mip 2", () => {
    const L = stitchAtlasLayout(STITCH_NORMAL_MAP_SIZE);
    assert.deepEqual(L, { size: 256, guard: 64, rim: 64, rows: 448 });
    for (const b of [L.size, L.size + L.guard, L.size + L.guard + L.rim, L.rows]) assert.equal(b % 32, 0, `límite en la fila ${b}`);
    // El corrimiento máximo del parallax (en altos del punto) más la huella del filtro en el mip 2 (un texel del mip 2
    // son 4 filas; el bilineal toca el texel vecino: 2 texeles, 8 filas) cabe en la guarda sin tocar el borde.
    const reach = PARALLAX_MAX_OFFSET * L.size;
    for (const mip of [0, 1, 2]) {
      const footprint = 2 * 2 ** mip;
      assert.ok(reach + footprint <= L.guard, `mip ${mip}: parallax ${reach.toFixed(1)} + ${footprint} filas contra ${L.guard}`);
    }
  });

  it("'neutro = base' en la tabla: sin `metallic` se escribe 0 y no cuenta como cambio; con `metallic` solo cambia el cuarto valor", () => {
    const t = createYarnTable();
    const neutral = { hex: "#BA222C", halo: 0, sheen: 0, definition: 0 };
    writeLooks(t, [neutral]);
    const before = t.look.value.slice();
    assert.equal(writeLooks(t, [{ ...neutral, metallic: 0 }]), 0, "metallic 0 = sin metallic");
    assert.deepEqual(t.look.value, before);
    assert.equal(writeLooks(t, [{ ...neutral, metallic: 0.15 }]), 1);
    assert.deepEqual([...t.look.value.slice(0, 3)], [...before.slice(0, 3)]);
    assert.ok(Math.abs(t.look.value[3]! - 0.15) < 1e-6);
    // Valores fuera de rango o no finitos: 0 a 1.
    writeLooks(t, [{ ...neutral, metallic: Number.NaN }]);
    assert.equal(t.look.value[3], 0);
    writeLooks(t, [{ ...neutral, metallic: 7 }]);
    assert.equal(t.look.value[3], 1);
  });

  it("el sombreador del pelaje aplica todos sus reemplazos (capas por gl_InstanceID, recorte, pelos y semilla)", () => {
    const m = createFurMaterial(createYarnTable(), 0.1);
    const lib = THREE.ShaderLib.standard;
    const shader = { uniforms: THREE.UniformsUtils.clone(lib.uniforms), vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
    m.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    const v = shader.vertexShader;
    const f = shader.fragmentShader;
    assert.match(v, /uniform vec4 uYarnLook\[32\];/);
    assert.match(v, /float furLayer = float\(gl_InstanceID\) \+ 1\.0;/);
    assert.match(v, /transformed \+= objectNormal \* uFurLength \* vFurT;/);
    assert.match(v, /if \(furLayer > furCount\) gl_Position = vec4\(2\.0, 2\.0, 2\.0, 1\.0\);/);
    assert.match(f, /#define SPARKLE_TILT 0\.0[\s\S]*uint fiberHash/, "SPARKLE_TILT definido antes del hash");
    assert.match(f, /discard;/);
    assert.equal(shader.uniforms.uFurLength?.value, 0.1);
    // Los reemplazos de `#include` no quedan sin aplicar (los tres anclajes existen en el sombreador estándar).
    for (const anchor of ["#include <begin_vertex>", "#include <project_vertex>"]) assert.ok(v.includes(anchor), anchor);
    assert.ok(f.includes("#include <color_fragment>"));
    m.dispose();
  });
});

describe("QA R4: pelaje en el renderer", () => {
  const mohair = { hex: "#BA222C", halo: 1, sheen: 0.5, definition: 0 };
  const cotton = { hex: "#BA222C", halo: 0, sheen: 0, definition: 1 };
  const mount = (quality: "standard" | "high" = "high") => {
    const f = fakeGl();
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 1000);
    camera.position.set(0, 2, 30);
    camera.lookAt(0, 2, 0);
    camera.updateMatrixWorld(true);
    const r = createThreeRenderer({ gl: f.gl, scene, camera, invalidate: () => {}, scheduleIdle: () => () => {}, quality });
    return { f, scene, r };
  };
  const fur = (scene: THREE.Scene) => {
    const out: THREE.InstancedMesh[] = [];
    scene.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh) out.push(o as THREE.InstancedMesh);
    });
    return out;
  };
  const head = (): Part => readPart(roundPieceText("Cabeza", 6, 4, 3), "cabeza");
  const ear = (copies: number): Part => ({ ...readPart(roundPieceText("Oreja", 6, 2, 2), "oreja"), copies });

  it("copias: una malla de pelaje por copia; al quitar copias o partes, las que sobran se liberan", () => {
    const { scene, r } = mount();
    const s1 = buildScene({ pattern: withYarns([head(), ear(2)]), metrics: () => METRICS });
    r.setScene(s1, [mohair]);
    assert.equal(r.stats().furMeshes, 3, "cabeza + 2 orejas");
    assert.equal(fur(scene).length, 3);
    // Mismas matrices que las mallas de las partes.
    for (const m of fur(scene)) {
      const part = scene.getObjectByName(m.name.replace(/:pelaje$/, "")) as THREE.Mesh;
      assert.ok(part, m.name);
      assert.deepEqual(m.matrix.elements, part.matrix.elements, m.name);
      assert.equal(m.geometry, part.geometry, m.name);
    }
    let freed = 0;
    for (const m of fur(scene)) m.addEventListener("dispose", () => freed++);
    const s2 = buildScene({ pattern: withYarns([head(), ear(1)]), metrics: () => METRICS, previous: s1.cache });
    r.setScene(s2, [mohair]);
    assert.equal(r.stats().furMeshes, 2);
    assert.equal(fur(scene).length, 2);
    assert.equal(freed, 1, "la copia que sobra se libera");
    const s3 = buildScene({ pattern: withYarns([head()]), metrics: () => METRICS, previous: s2.cache });
    r.setScene(s3, [mohair]);
    assert.equal(fur(scene).length, 1);
    assert.equal(freed, 2, "la parte quitada libera su pelaje");
    r.dispose();
  });

  it("setScene repetido con la misma escena no agrega mallas de pelaje ni sube atributos", () => {
    const { scene, r } = mount();
    const s = buildScene({ pattern: withYarns([head(), ear(2)]), metrics: () => METRICS });
    r.setScene(s, [mohair]);
    const first = fur(scene);
    const again = buildScene({ pattern: withYarns([head(), ear(2)]), metrics: () => METRICS, previous: s.cache });
    r.resetStats();
    for (let i = 0; i < 5; i++) r.setScene(again, [mohair]);
    assert.equal(fur(scene).length, first.length);
    assert.deepEqual(fur(scene), first, "las mismas mallas");
    assert.equal(r.stats().attributesMarked, 0);
    r.dispose();
  });

  it("el pelaje sigue la geometría nueva cuando la parte crece más allá de su capacidad", () => {
    const { scene, r } = mount();
    const small = readPart(roundPieceText("Cabeza", 6, 2, 1), "cabeza");
    const s1 = buildScene({ pattern: withYarns([small]), metrics: () => METRICS });
    r.setScene(s1, [mohair]);
    const big = readPart(roundPieceText("Cabeza", 6, 12, 30), "cabeza");
    const s2 = buildScene({ pattern: withYarns([big]), metrics: () => METRICS, previous: s1.cache });
    r.resetStats();
    r.setScene(s2, [mohair]);
    assert.ok(r.stats().capacityGrowths >= 1, "la parte creció");
    const part = scene.getObjectByName("cabeza#0") as THREE.Mesh;
    const [m] = fur(scene);
    assert.equal(m!.geometry, part.geometry, "misma geometría después de crecer");
    r.dispose();
  });

  it("siluetas: el pelaje se libera con las partes; al volver al modo completo se rearma", () => {
    const { scene, r } = mount();
    const s = buildScene({ pattern: withYarns([head()]), metrics: () => METRICS });
    r.setScene(s, [mohair]);
    assert.equal(fur(scene).length, 1);
    r.setScene({ instances: s.instances, stitchCount: SCENE_HARD_STITCH_CAP + 1 }, [mohair]);
    assert.equal(r.policy.mode, "silhouettes");
    assert.equal(fur(scene).length, 0);
    assert.equal(r.stats().furMeshes, 0);
    r.setScene(s, [mohair]);
    assert.equal(fur(scene).length, 1);
    assert.equal(r.stats().furShells, FUR_SHELLS_MAX);
    r.dispose();
  });

  it("aspectos, vista previa y resaltado con pelaje: no rehacen la sombra ni suben atributos; el resaltado no toca el pelaje", () => {
    const { scene, r } = mount();
    const s = buildScene({ pattern: withYarns([head(), ear(2)]), metrics: () => METRICS });
    r.setScene(s, [mohair]);
    const furMaterials = fur(scene).map((m) => m.material);
    r.resetStats();
    r.setLooks([cotton]);
    r.setLooks([mohair]);
    r.setPreviewOverride({ yarn: 0, look: cotton });
    r.setPreviewOverride(null);
    r.setHighlight({ partId: "oreja", copy: 1 });
    r.setHighlight(null);
    const st = r.stats();
    assert.equal(st.contactShadowBakes, 0, "la sombra no se rehace");
    assert.equal(st.contactShadowPending, false);
    assert.equal(st.attributesMarked, 0);
    assert.equal(st.furShells, FUR_SHELLS_MAX);
    assert.deepEqual(
      fur(scene).map((m) => m.material),
      furMaterials,
      "mismos materiales del pelaje",
    );
    r.dispose();
  });

  it("calidad estándar: ningún objeto de pelaje en la escena aunque cambien lanas, partes y variantes", () => {
    const { scene, r } = mount("standard");
    const s = buildScene({ pattern: withYarns([head(), ear(2)]), metrics: () => METRICS });
    r.setScene(s, [mohair]);
    r.setMaterialVariant("sheen");
    r.setMaterialVariant("fiber");
    r.setLooks([{ ...mohair, metallic: 1 }]);
    assert.equal(fur(scene).length, 0);
    assert.equal(r.stats().furMeshes, 0);
    r.dispose();
  });
});
