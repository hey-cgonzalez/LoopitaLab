/**
 * Guardia de rendimiento en Node (CA4-P6, ADR 0010, sección 6c; R4-19): `partProfile` y
 * `buildPartMesh` del cuerpo (fixture A, 39 vueltas, 1.800 puntos) y `buildScene` del escenario
 * de referencia (cuerpo más 9 partes, con 2 copias en orejas, brazos y piernas; 3 lanas).
 *
 * - Estimador (enmienda G-E6): el **mínimo** de hasta 8 lotes de 25 muestras (tras calentar), con `gc()`
 *   entre lotes si hay `--expose-gc`. El ruido de la máquina solo suma tiempo; una regresión sostenida sube
 *   todas las muestras y el mínimo con ellas. Se detiene en cuanto una muestra baja del tope. Se informan
 *   mínimo y mediana con `t.diagnostic`. (Antes: mediana de 15 corridas, que falló en CI y con `node --test`
 *   en paralelo por un solo lote perturbado.) Las referencias y el factor no cambian: las medianas
 *   registradas abajo quedan por encima del mínimo, así que el margen real es algo mayor.
 * - Falla si el mínimo supera `FACTOR` veces la referencia registrada.
 * - Sensibilidad medida (2026-11-28): con el trabajo de cada llamada multiplicado, la guardia falla desde
 *   ×8 con factor 3 (pasa con ×6); los topes son 2 × lo medido × `FACTOR`, así que un ×2 sostenido no la
 *   dispara: para eso habría que bajar las referencias, no el método.
 * - Referencia (R4-19): medida el 2026-11-14 en el equipo de desarrollo (Apple M1, 8 núcleos,
 *   8 GB, Node 24.16), medianas de 3 corridas de esta prueba: partProfile 0,045 ms,
 *   buildPartMesh 0,72 a 0,94 ms (7.254 vértices, 3.654 triángulos), buildScene completa del
 *   escenario 1,6 a 1,75 ms (14 instancias, 4.036 puntos) y buildScene con una parte editada
 *   0,41 a 0,50 ms. Se registra el doble, como en `stitch-render`, para un equipo de gama media
 *   o un runner de CI.
 * - Con R2 (borde con volumen y remate; `docs/enmiendas/adr-0010-r2.md`, R2-10 y R2-11), medido el
 *   2026-11-28 en otro equipo, alternando procesos con `main` (5 corridas de este método):
 *   buildPartMesh del fixture A sin cambio (0,90 a 1,04 ms frente a 0,87 a 0,90; 7.394 vértices,
 *   3.810 triángulos); buildScene completa 2,65 a 3,02 ms frente a 2,01 a 2,41 ms; con una parte
 *   editada 0,69 a 0,71 ms frente a 0,37 a 0,69 ms. En régimen (1.000 llamadas ya calentadas) la
 *   diferencia es menor: completa 1,70 frente a 1,53 ms (+11 %), con una edición 0,30 frente a
 *   0,27 ms; lo demás es calentamiento del JIT en esta prueba corta.
 * - Lo que queda holgado y lo que no: la malla (10 ms) y la escena con una edición (3 ms, sección
 *   6 del ADR) siguen holgadas aun al triple de lo medido. La escena **completa** ya no lo está: su
 *   mediana en esta prueba llega a 3 ms. No tiene presupuesto propio en el ADR (se arma al abrir o
 *   al cambiar la muestra, no por edición); R2-11 propone dejarlo escrito. La guardia la compara
 *   con `REFERENCE_MS.scene` (3,5 ms) por `FACTOR`, y pasa.
 * - Para ajustar la tolerancia en un equipo lento sin tocar la referencia:
 *   `VIEWER_3D_PERF_FACTOR=5 node --test test/perf.test.ts`. En CI (variable `CI`), 6.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { partProfile, type WrittenPattern } from "@loopitalab/pattern-core";
import { buildPartMesh, buildScene } from "../src/index.ts";
import { revolutionGeometry } from "../src/geometry.ts";
import { inflateRings } from "../src/inflate.ts";
import { METRICS, fixtureAPart, readPart, referenceScene, roundPieceText } from "./support/fixtures.ts";

export const REFERENCE_MS = { profile: 0.1, mesh: 1.8, scene: 3.5, sceneEdit: 1, inflateA: 0.3, inflate100: 1, sceneAuto: 3.5, sceneEditAuto: 2 } as const;
const FACTOR = Number(process.env.VIEWER_3D_PERF_FACTOR ?? (process.env.CI ? 6 : 3));

interface Measure {
  /** Mínimo de las muestras: el estimador del costo intrínseco (el ruido solo suma tiempo). */
  min: number;
  median: number;
  samples: number;
}

/**
 * Mide `fn` y devuelve el mínimo de las muestras, no la mediana. El ruido de la máquina (otro proceso en el
 * mismo núcleo, un runner de CI compartido, el GC) solo suma tiempo: nunca hace una llamada más rápida que su
 * costo real. Una regresión sostenida, en cambio, sube **todas** las muestras y por lo tanto también el mínimo.
 * Toma lotes de `BATCH` muestras (con `gc()` entre lotes si el proceso corre con `--expose-gc`) y se detiene en
 * cuanto una muestra baja del `limit` (ya no puede fallar); si ninguna baja tras `MAX_BATCHES` lotes, falla.
 */
const BATCH = 25;
const MAX_BATCHES = 8;
function measure(fn: () => void, limit: number, warmup = 8): Measure {
  for (let i = 0; i < warmup; i++) fn();
  const ts: number[] = [];
  let min = Infinity;
  for (let b = 0; b < MAX_BATCHES && min > limit; b++) {
    (globalThis as { gc?: () => void }).gc?.();
    for (let i = 0; i < BATCH; i++) {
      const t = performance.now();
      fn();
      const d = performance.now() - t;
      ts.push(d);
      if (d < min) min = d;
    }
  }
  ts.sort((x, y) => x - y);
  return { min, median: ts[ts.length >> 1] as number, samples: ts.length };
}

const fmt = (m: Measure): string => `mín ${m.min.toFixed(3)} ms (mediana ${m.median.toFixed(3)}, ${m.samples} muestras)`;

test(`CA4-P6: partProfile y buildPartMesh del fixture A (1.800 puntos) no superan ${FACTOR} × la referencia`, (t) => {
  const part = fixtureAPart();
  const profile = partProfile(part, METRICS);
  const limit = (k: keyof typeof REFERENCE_MS): number => REFERENCE_MS[k] * FACTOR;
  const profileM = measure(() => partProfile(part, METRICS), limit("profile"));
  const meshM = measure(() => buildPartMesh(part, ["A", "B", "C"], profile), limit("mesh"));
  const mesh = buildPartMesh(part, ["A", "B", "C"], profile);
  t.diagnostic(`partProfile ${fmt(profileM)} (referencia ${REFERENCE_MS.profile}) · buildPartMesh ${fmt(meshM)} (referencia ${REFERENCE_MS.mesh}) · ${mesh.vertexCount} vértices, ${mesh.indexCount / 3} triángulos`);
  assert.equal(mesh.roundStart.at(-1), 1800);
  assert.ok(profileM.min <= limit("profile"), `partProfile tardó ${fmt(profileM)}`);
  assert.ok(meshM.min <= limit("mesh"), `buildPartMesh tardó ${fmt(meshM)}`);
});

test(`CA4-P6: buildScene del escenario de referencia y con una parte editada (1 malla reconstruida) no superan ${FACTOR} × la referencia`, (t) => {
  const pattern = referenceScene();
  const metrics = () => METRICS;
  const first = buildScene({ pattern, metrics });
  const limit = (k: keyof typeof REFERENCE_MS): number => REFERENCE_MS[k] * FACTOR;
  const sceneM = measure(() => buildScene({ pattern, metrics }), limit("scene"));
  // Edición: cambiar el conteo de la V33 del cuerpo, con la caché anterior (mismas referencias en las demás partes).
  const edit = (k: number): WrittenPattern => {
    const body = { ...pattern.parts[0]! };
    body.rounds = body.rounds.map((r) => (r.number === 33 ? { ...r, items: [{ type: "stitch", stitch: "sc", count: 40 + (k % 5) }] } : r));
    return { ...pattern, parts: [body, ...pattern.parts.slice(1)] };
  };
  let cache = first.cache;
  let k = 0;
  let rebuilt = 0;
  const editM = measure(() => {
    const s = buildScene({ pattern: edit(k++), metrics, previous: cache });
    cache = s.cache;
    rebuilt = s.updates.filter((u) => u.kind === "built").length;
  }, limit("sceneEdit"));
  t.diagnostic(`buildScene completa ${fmt(sceneM)} (referencia ${REFERENCE_MS.scene}; ${first.instances.length} instancias, ${first.stitchCount} puntos) · con una parte editada ${fmt(editM)} (referencia ${REFERENCE_MS.sceneEdit})`);
  assert.equal(rebuilt, 1, "una edición reconstruye exactamente una malla");
  assert.ok(sceneM.min <= limit("scene"), `buildScene tardó ${fmt(sceneM)}`);
  assert.ok(editM.min <= limit("sceneEdit"), `buildScene con una edición tardó ${fmt(editM)}`);
});

/*
 * R5 (ADR 0015, R5-P1 y R5-P2): relleno estimado. `inflateRings` del fixture A (40 anillos) y de una pieza de 100 vueltas
 * (101 anillos); `buildScene` del escenario de referencia con `stuffing: { mode: "auto" }` (todas sus partes se inflan) y
 * con una parte inflada editada (sin `reuse`: la malla del cuerpo se rearma entera). Referencias registradas con el doble
 * de lo medido o con la cifra del ADR si es mayor (ver el README, "Relleno").
 */
test(`R5-P1: inflateRings del fixture A y de 100 vueltas no superan ${FACTOR} × la referencia`, (t) => {
  const limit = (k: keyof typeof REFERENCE_MS): number => REFERENCE_MS[k] * FACTOR;
  const ga = revolutionGeometry(partProfile(fixtureAPart(), METRICS) as Extract<ReturnType<typeof partProfile>, { kind: "revolution" }>);
  const big = readPart(roundPieceText("grande", 6, 10, 81), "grande");
  const gb = revolutionGeometry(partProfile(big, METRICS) as Extract<ReturnType<typeof partProfile>, { kind: "revolution" }>);
  assert.equal(gb.count, 101);
  const w = METRICS.stitchWidthCm;
  const a = measure(() => inflateRings(ga, { stitchWidthCm: w, hinge: new Uint8Array(ga.count) }), limit("inflateA"));
  const b = measure(() => inflateRings(gb, { stitchWidthCm: w, hinge: new Uint8Array(gb.count) }), limit("inflate100"));
  assert.ok(inflateRings(gb, { stitchWidthCm: w, hinge: new Uint8Array(gb.count) }), "la pieza de 100 vueltas se infla");
  t.diagnostic(`inflateRings fixture A (40 anillos) ${fmt(a)} (referencia ${REFERENCE_MS.inflateA}) · 101 anillos ${fmt(b)} (referencia ${REFERENCE_MS.inflate100})`);
  assert.ok(a.min <= limit("inflateA"), `inflateRings A tardó ${fmt(a)}`);
  assert.ok(b.min <= limit("inflate100"), `inflateRings 100 tardó ${fmt(b)}`);
});

test(`R5-P2: buildScene con relleno ("auto") completa y con una parte inflada editada no superan ${FACTOR} × la referencia`, (t) => {
  const pattern = referenceScene();
  const metrics = () => METRICS;
  const stuffing = { mode: "auto" as const };
  const limit = (k: keyof typeof REFERENCE_MS): number => REFERENCE_MS[k] * FACTOR;
  const first = buildScene({ pattern, metrics, stuffing });
  assert.ok(first.stuffing.every((s) => s.state === "inflated"));
  const sceneM = measure(() => buildScene({ pattern, metrics, stuffing }), limit("sceneAuto"));
  const edit = (k: number): WrittenPattern => {
    const body = { ...pattern.parts[0]! };
    // Misma cantidad de puntos (la pieza sigue cerrada e inflada): la V33 alterna "[pb 6, dism] x6" y "[dism, pb 6] x6"
    // (cambia la firma de forma, así que se rearma; con relleno, entera).
    body.rounds = body.rounds.map((r) => (r.number === 33 ? { ...r, items: r.items.map((it) => (it.type === "group" && k % 2 ? { ...it, items: [...it.items].reverse() } : it)) } : r));
    return { ...pattern, parts: [body, ...pattern.parts.slice(1)] };
  };
  let cache = first.cache;
  let k = 0;
  let rebuilt = 0;
  let state = "";
  const editM = measure(() => {
    const s = buildScene({ pattern: edit(k++), metrics, previous: cache, stuffing });
    cache = s.cache;
    rebuilt = s.updates.filter((u) => u.kind === "built").length;
    state = s.stuffing[0]!.state;
  }, limit("sceneEditAuto"));
  t.diagnostic(`buildScene "auto" completa ${fmt(sceneM)} (referencia ${REFERENCE_MS.sceneAuto}) · con una parte inflada editada ${fmt(editM)} (referencia ${REFERENCE_MS.sceneEditAuto})`);
  assert.equal(rebuilt, 1);
  assert.equal(state, "inflated");
  assert.ok(sceneM.min <= limit("sceneAuto"), `buildScene "auto" tardó ${fmt(sceneM)}`);
  assert.ok(editM.min <= limit("sceneEditAuto"), `buildScene "auto" con una edición tardó ${fmt(editM)}`);
});
