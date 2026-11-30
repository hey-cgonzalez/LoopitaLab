/**
 * Renderer imperativo de la escena amigurumi sobre `three` (ADR 0010, secciones 5, 6, 6b y 6c).
 *
 * Recibe el `WebGLRenderer`, la escena y la cámara del lienzo (en la aplicación, los de r3f) y dibuja bajo
 * demanda (`invalidate`). No depende de React ni de r3f; los controles de cámara y los avisos son del
 * componente. Nunca recalcula conteos: dibuja las mallas de `buildScene`.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { Lod, PartMesh, SceneInstance, SceneUpdate, SurfaceLook } from "../types.ts";
import {
  ENVIRONMENT_BLUR_SIGMA,
  ENVIRONMENT_INTENSITY,
  ENVIRONMENT_SIZE,
  FILL_LIGHT_DIRECTION,
  FILL_LIGHT_INTENSITY,
  KEY_LIGHT_DIRECTION,
  KEY_LIGHT_INTENSITY,
  CONTACT_SHADOW_IDLE_TIMEOUT_MS,
  CONTACT_SHADOW_SETTLE_MS,
  FUR_SHELLS_MAX,
  MAX_YARNS,
  RENDER_QUALITY,
  SPIRAL_LEAN_STITCHES_PER_ROUND,
  SHADOW_MAP_ENABLED,
  SHADOW_MAP_SIZE,
  TONE_MAPPING,
} from "./constants.ts";
import { ContactShadow } from "./contact-shadow.ts";
import { createBaseMaterial, createFiberMaterial, createFurMaterial, createSheenMaterial, createYarnTable, furLengthCm, writeLooks, type FiberMaterial, type FurMaterial } from "./material.ts";
import { createStitchFieldMap, createStitchNormalMap, spiralLean, stitchFieldData, type Handedness } from "./normal-map.ts";
import { PartBuffers } from "./part-buffers.ts";
import { contactShadowLayout, furShellCount, meshStitches, meshStitchWidthCm, stitchLocation, vertexRangeOfStitches, viewerPolicy, type RenderQuality, type ViewerPolicy } from "./policy.ts";

/** Lo que el renderer necesita de `buildScene` (`SceneResult` cumple esta forma). */
export interface RendererScene {
  instances: readonly SceneInstance[];
  /** Puntos de la escena; si falta, se suman las mallas de las instancias. */
  stitchCount?: number;
  /** Qué pasó con cada parte: con `kept` no se sube nada; con `recolored`, solo el rango de `yarn`. */
  updates?: readonly SceneUpdate[];
}

export interface PickResult {
  partId: string;
  copy: number;
  /** Punto global de la parte (0 … puntos − 1). */
  stitch: number;
  /** Vuelta concreta 0-based (índice de `roundStart` y de `concreteRounds`). */
  roundIndex: number;
  /** Punto dentro de la vuelta, 0-based. */
  stitchInRound: number;
  /** Punto tocado, en cm, en coordenadas del mundo. */
  point: [number, number, number];
}

export interface HighlightTarget {
  partId: string;
  /** Omitido = todas las copias. */
  copy?: number;
  /** Vuelta concreta 0-based; omitida = toda la parte. */
  roundIndex?: number;
}

/**
 * `"fiber"`: el material del visor. `"base"`: `MeshStandardMaterial` sin extender, solo para el A/B (R4-19) y "neutro =
 * base". `"sheen"`: el extendido sobre `MeshPhysicalMaterial` con `sheen` en lugar del borde de Fresnel (A/B de la fase
 * R4 del plan de realismo; sus programas se compilan al elegirla, no al montar).
 */
export type MaterialVariant = "fiber" | "base" | "sheen";

/** Contadores del modo de medición (`?perf=1`; sección 6b, "Guardia de rendimiento"). Acumulados desde `resetStats`. */
export interface RendererStats {
  setSceneCalls: number;
  setLooksCalls: number;
  previewCalls: number;
  /** Partes subidas completas, recoloreadas (rango de `yarn`) y sin tocar. */
  partsUploaded: number;
  partsRecolored: number;
  partsKept: number;
  /** Atributos marcados con `needsUpdate` y bytes de esos rangos. */
  attributesMarked: number;
  bytesMarked: number;
  /** Entradas de la tabla por lana que cambiaron. */
  lookEntriesChanged: number;
  capacityGrowths: number;
  /** Horneados de la sombra de contacto (solo cuando cambia la geometría o los `bounds`; R1). */
  contactShadowBakes: number;
  // Estado actual (no acumulado):
  programs: number;
  programNames: string[];
  parts: number;
  meshes: number;
  stitches: number;
  vertices: number;
  lod: Lod;
  mode: ViewerPolicy["mode"];
  variant: MaterialVariant;
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  /** Entorno puesto (`scene.environment` del visor) y sombra de contacto visible. */
  environment: boolean;
  contactShadow: boolean;
  /** Tiempo de CPU con que se generaron las texturas del relieve del punto (R3; 0 si venían de la memoria). */
  stitchFieldMs: number;
  /** Tiempo de CPU del último horneado de la sombra (ms, sin esperar a la GPU); 0 si no hubo. */
  lastContactShadowMs: number;
  /** Hay un horneado de la sombra programado para cuando el hilo esté libre (después de una edición). */
  contactShadowPending: boolean;
  /** Calidad con que se montó el visor (R4) y capas de pelaje que se dibujan ahora (0 sin pelaje). */
  quality: RenderQuality;
  furShells: number;
  /** Mallas de pelaje visibles (una por copia de cada parte; cada una dibuja `furShells` capas). */
  furMeshes: number;
}

export interface AmigurumiRenderer {
  /** Escena completa con sus aspectos. Devuelve la política aplicada (modo, nivel de detalle, razón de píxeles). */
  setScene(scene: RendererScene, looks: readonly SurfaceLook[]): ViewerPolicy;
  /** Cambia color o aspecto de las lanas sin tocar geometría ni atributos: solo la tabla por lana. */
  setLooks(looks: readonly SurfaceLook[]): void;
  /** Vista previa de una lana (al pasar el cursor), sin tocar el documento ni los atributos. */
  setPreviewOverride(o: { yarn: number; look: SurfaceLook } | null): void;
  /** Nivel de detalle pedido por la usuaria; la política puede forzar `"smooth"`. */
  setLod(lod: Lod): void;
  readonly policy: ViewerPolicy;
  pick(ndcX: number, ndcY: number): PickResult | null;
  setHighlight(target: HighlightTarget | null): void;
  /** Esfera que envuelve la escena, en coordenadas del mundo (para encuadrar la cámara); `null` si está vacía. */
  bounds(): { center: [number, number, number]; radius: number } | null;
  snapshot(opts: { width: number; height: number; footer?: string }): Promise<Blob>;
  setMaterialVariant(variant: MaterialVariant): void;
  stats(): RendererStats;
  resetStats(): void;
  /** Dibuja ya (sin esperar al próximo frame) y espera a la GPU: para medir. Devuelve ms. */
  renderNow(sync?: boolean): number;
  dispose(): void;
}

export interface ThreeRendererOptions {
  gl: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Pide un frame (r3f `invalidate`). */
  invalidate: () => void;
  /** Aplica la razón de píxeles máxima de la política (`null` = la del lienzo). Por omisión, `gl.setPixelRatio`. */
  setPixelRatio?: (max: number | null) => void;
  /** Contexto limitado (por ejemplo, sin `OES_texture_float_linear` o pocos uniformes): `"smooth"` siempre. */
  limitedContext?: boolean;
  /** Color de fondo #RRGGBB. */
  background?: string;
  /** Sombras propias (`shadowMap`). Por omisión, `SHADOW_MAP_ENABLED` (apagadas). */
  shadowMap?: boolean;
  /** Tone mapping. Por omisión, `TONE_MAPPING` (`"canvas"`: no se toca el del lienzo). */
  toneMapping?: "canvas" | "aces" | "agx";
  /**
   * Programa trabajo para cuando la edición se asiente y devuelve cómo cancelarlo. Lo usa el horneado de la sombra
   * después de una edición (enmienda R1-15). Por omisión, `CONTACT_SHADOW_SETTLE_MS` sin ediciones nuevas y después
   * `requestIdleCallback` (con `CONTACT_SHADOW_IDLE_TIMEOUT_MS`). Las pruebas pasan uno manual. La función devuelta
   * debe cancelar de verdad: un programador que no cancela deja un horneado viejo sin forma de cancelarse.
   */
  scheduleIdle?: (fn: () => void) => () => void;
  /**
   * Mano con que se teje (R3; referencia-pb-3d §2): la zurda dibuja la deriva de la espiral en espejo. Por omisión,
   * `"right"`. Hoy no cambia nada: `SPIRAL_LEAN_STITCHES_PER_ROUND` vale 0 hasta tener la foto del signo.
   */
  handedness?: Handedness;
  /**
   * Calidad de render (R4). `"high"` agrega el pelaje por capas en las lanas con halo ≥ `FUR_MIN_HALO`, solo en
   * `"relief"` dentro de los límites recomendados y con el material del visor (no en el A/B). Por omisión
   * `RENDER_QUALITY` (`"standard"`): la aplicación no la pide hasta R7. Con `"high"` el programa del pelaje se compila
   * al montar (3 programas del material en vez de 2).
   */
  quality?: RenderQuality;
}

interface PartEntry {
  buffers: PartBuffers;
  meshes: THREE.Mesh[];
  /** Pelaje (R4, calidad alta): material propio (largo del pelo de la parte) y una malla de capas por copia. */
  fur: { material: FurMaterial; meshes: THREE.InstancedMesh[]; source: PartMesh | null } | null;
}

const ROOT_NAME = "loopita-amigurumi";
const FUR_NAME = "loopita-pelaje";
const SCENERY_NAME = "loopita-escena";

const unit = (v: readonly [number, number, number]) => new THREE.Vector3(...v).normalize();

/**
 * Espera a que la GPU termine lo encolado (lectura de un píxel). Con WebGL por software (la CI), el PMREM del entorno
 * (sobre todo compilar sus sombreadores) deja del orden de 1 s de trabajo que la GPU hace recién al presentar un
 * frame: sin esperar, lo pagaba una de las primeras ediciones (enmienda R1-13). Con GPU real cuesta milisegundos.
 */
function waitForGpu(gl: THREE.WebGLRenderer): void {
  const ctx = gl.getContext?.();
  if (!ctx || typeof ctx.readPixels !== "function") return;
  try {
    ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, new Uint8Array(4));
  } catch {
    // sin lectura posible (contexto perdido): no se espera
  }
}

/**
 * Espera a que la geometría se asiente (`CONTACT_SHADOW_SETTLE_MS` sin ediciones nuevas: cada edición cancela y vuelve
 * a programar) y después a que el hilo quede libre (`requestIdleCallback` con `CONTACT_SHADOW_IDLE_TIMEOUT_MS`, o
 * `setTimeout` donde no existe).
 */
function defaultScheduleIdle(fn: () => void): () => void {
  const g = globalThis as unknown as {
    requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  let idle: number | null = null;
  const settle = setTimeout(() => {
    if (typeof g.requestIdleCallback === "function") idle = g.requestIdleCallback(fn, { timeout: CONTACT_SHADOW_IDLE_TIMEOUT_MS });
    else fn();
  }, CONTACT_SHADOW_SETTLE_MS);
  return () => {
    clearTimeout(settle);
    if (idle !== null) g.cancelIdleCallback?.(idle);
  };
}

/**
 * `RoomEnvironment` filtrado por `PMREMGenerator` (sin red ni archivos). Libera la sala y el generador. Devuelve el
 * destino completo: liberar solo su textura deja vivo el framebuffer (hay que llamar `dispose()` del destino).
 */
function createEnvironment(gl: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(gl);
  const room = new RoomEnvironment();
  try {
    const target = pmrem.fromScene(room, ENVIRONMENT_BLUR_SIGMA, 0.1, 100, { size: ENVIRONMENT_SIZE });
    target.texture.name = "loopita-entorno";
    return target;
  } finally {
    room.dispose();
    pmrem.dispose();
  }
}

export function createThreeRenderer(opts: ThreeRendererOptions): AmigurumiRenderer {
  const { gl, scene, camera, invalidate } = opts;
  const table = createYarnTable();
  // Relieve del pb (R3): normales y campo (cavidad y altura). Los datos se generan una vez por proceso (caché por tamaño y deriva).
  const lean = spiralLean(SPIRAL_LEAN_STITCHES_PER_ROUND, { handedness: opts.handedness === "left" ? "left" : "right" });
  const stitchFieldMs = stitchFieldData(undefined, lean).ms;
  const normalMap = createStitchNormalMap(undefined, lean);
  const fieldMap = createStitchFieldMap(undefined, lean);
  const fiber: Record<Lod, FiberMaterial> = { relief: createFiberMaterial(table, "relief", normalMap, fieldMap), smooth: createFiberMaterial(table, "smooth", normalMap, fieldMap) };
  // Resaltado: mismos parámetros y misma clave de programa que `fiber` (comparten programa), otros uniformes.
  const highlighted: Record<Lod, FiberMaterial> = { relief: createFiberMaterial(table, "relief", normalMap, fieldMap), smooth: createFiberMaterial(table, "smooth", normalMap, fieldMap) };
  let base: Record<Lod, THREE.MeshStandardMaterial> | null = null;
  let sheen: Record<Lod, FiberMaterial> | null = null;
  const quality: RenderQuality = (opts.quality ?? RENDER_QUALITY) === "high" ? "high" : "standard";
  /** Capas de pelaje que se dibujan ahora (R4). */
  let furShells = 0;
  /** Material de la sonda del pelaje: retiene su programa compilado al montar (calidad alta). */
  let furKeepAlive: FurMaterial | null = null;

  const root = new THREE.Group();
  root.name = ROOT_NAME;
  root.rotation.x = -Math.PI / 2; // la pieza crece hacia +z; se muestra de pie (+y)
  // Pelaje (R4): grupo aparte, con el mismo giro que la raíz, fuera de `pick`, `bounds` y la sombra de contacto.
  const furRoot = new THREE.Group();
  furRoot.name = FUR_NAME;
  furRoot.rotation.x = root.rotation.x;

  // Escena (R1). Todo lo que cambia los programas (tone mapping, sombras propias, entorno y luces) se fija antes de
  // `precompile`: los dos programas del material quedan compilados con la escena real.
  const shadowMapOn = opts.shadowMap ?? SHADOW_MAP_ENABLED;
  const toneMappingMode = opts.toneMapping ?? TONE_MAPPING;
  const previousToneMapping = gl.toneMapping;
  if (toneMappingMode === "aces") gl.toneMapping = THREE.ACESFilmicToneMapping;
  else if (toneMappingMode === "agx") gl.toneMapping = THREE.AgXToneMapping;
  const previousShadowMap = { enabled: gl.shadowMap.enabled, type: gl.shadowMap.type, autoUpdate: gl.shadowMap.autoUpdate };
  if (shadowMapOn) {
    gl.shadowMap.enabled = true;
    gl.shadowMap.type = THREE.PCFSoftShadowMap;
    gl.shadowMap.autoUpdate = false; // la luz es fija: el mapa se rehace solo cuando cambia la geometría
  }

  // Luz principal y relleno **fijas en el mundo** (no siguen a la cámara): la pieza se ve como sobre una mesa, la
  // sombra de contacto y las sombras propias (si se encienden) quedan coherentes con la luz sin trabajo por frame, y
  // el sombreado no cambia con el zoom. El relleno (del lado opuesto) y el entorno impiden que el lado de atrás quede
  // negro (prueba E2E "de espaldas").
  const scenery = new THREE.Group();
  scenery.name = SCENERY_NAME;
  const keyDirection = unit(KEY_LIGHT_DIRECTION);
  const fillDirection = unit(FILL_LIGHT_DIRECTION);
  const key = new THREE.DirectionalLight(0xffffff, KEY_LIGHT_INTENSITY);
  key.name = "loopita-luz-principal";
  const fill = new THREE.DirectionalLight(0xffffff, FILL_LIGHT_INTENSITY);
  fill.name = "loopita-luz-relleno";
  if (shadowMapOn) {
    key.castShadow = true;
    key.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
  }
  const contact = new ContactShadow();
  scenery.add(key, key.target, fill, fill.target, contact.plane);
  /** Ubica las luces alrededor de la esfera de la escena: su dirección no cambia; la posición solo importa a la sombra. */
  const placeLights = (center: THREE.Vector3, radius: number) => {
    const r = radius > 0 && Number.isFinite(radius) ? radius : 1;
    key.target.position.copy(center);
    key.position.copy(center).addScaledVector(keyDirection, 2 * r);
    fill.target.position.copy(center);
    fill.position.copy(center).addScaledVector(fillDirection, 2 * r);
    if (shadowMapOn) {
      const c = key.shadow.camera;
      c.left = -1.2 * r;
      c.right = 1.2 * r;
      c.top = 1.2 * r;
      c.bottom = -1.2 * r;
      c.near = 0.05 * r;
      c.far = 4 * r;
      c.updateProjectionMatrix();
      gl.shadowMap.needsUpdate = true;
    }
    scenery.updateMatrixWorld(true);
  };
  placeLights(new THREE.Vector3(), 1);
  scene.add(scenery, root, furRoot);

  const previousBackground = scene.background;
  scene.background = new THREE.Color(opts.background ?? "#F3EFE9");
  const previousEnvironment = scene.environment;
  const previousEnvironmentIntensity = scene.environmentIntensity;
  let environmentTarget = createEnvironment(gl);
  let environment = environmentTarget.texture;
  scene.environment = environment;
  scene.environmentIntensity = ENVIRONMENT_INTENSITY;

  const parts = new Map<string, PartEntry>();
  let looks: readonly SurfaceLook[] = [];
  let override: { yarn: number; look: SurfaceLook } | null = null;
  let requestedLod: Lod = "relief";
  let variant: MaterialVariant = "fiber";
  let lastStitches = 0;
  let policy: ViewerPolicy = viewerPolicy(0, requestedLod, { limitedContext: opts.limitedContext === true });
  let appliedPixelRatio: number | null | undefined;
  let highlight: HighlightTarget | null = null;
  let disposed = false;
  /** El trabajo de GPU del entorno ya terminó (se espera una vez, en el primer `setScene` que dibuja piezas). */
  let environmentSettled = false;
  let lastContactShadowMs = 0;
  const counters = { setSceneCalls: 0, setLooksCalls: 0, previewCalls: 0, partsUploaded: 0, partsRecolored: 0, partsKept: 0, attributesMarked: 0, bytesMarked: 0, lookEntriesChanged: 0, capacityGrowths: 0, contactShadowBakes: 0 };

  const applyPixelRatio = (max: number | null) => {
    if (appliedPixelRatio === max) return;
    appliedPixelRatio = max;
    if (opts.setPixelRatio) return opts.setPixelRatio(max);
    const device = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    gl.setPixelRatio(max === null ? Math.min(device, 2) : Math.min(device, max));
  };

  const materialFor = (partId: string, copy: number): THREE.Material => {
    const lod = policy.lod;
    if (variant === "base") {
      base ??= { relief: createBaseMaterial("relief", normalMap, looks[0]?.hex ?? "#8C8C8C", fieldMap), smooth: createBaseMaterial("smooth", normalMap, looks[0]?.hex ?? "#8C8C8C", fieldMap) };
      return base[lod];
    }
    if (variant === "sheen") {
      sheen ??= { relief: createSheenMaterial(table, "relief", normalMap, fieldMap), smooth: createSheenMaterial(table, "smooth", normalMap, fieldMap) };
      return sheen[lod];
    }
    if (highlight && highlight.partId === partId && (highlight.copy === undefined || highlight.copy === copy)) return highlighted[lod];
    return fiber[lod];
  };

  const refreshMaterials = () => {
    for (const [partId, entry] of parts) entry.meshes.forEach((m, copy) => (m.material = materialFor(partId, copy)));
  };

  const refreshHighlightRange = () => {
    const u = [highlighted.relief.userData.fiber.uHighlight.value, highlighted.smooth.userData.fiber.uHighlight.value];
    const entry = highlight ? parts.get(highlight.partId) : undefined;
    let range = { from: 0, to: 0 };
    if (entry && highlight) {
      const mesh = entry.buffers.source;
      if (highlight.roundIndex === undefined) range = { from: 0, to: mesh.vertexCount };
      else {
        const r = Math.floor(highlight.roundIndex);
        const s0 = mesh.roundStart[r];
        const s1 = mesh.roundStart[r + 1];
        if (s0 !== undefined && s1 !== undefined) range = vertexRangeOfStitches(mesh, s0, s1);
      }
    }
    for (const v of u) v.set(range.from, range.to, range.to > range.from ? 1 : 0);
  };

  /** Quita y libera el pelaje de una parte (sus mallas de capas y su material). */
  const disposeFur = (entry: PartEntry) => {
    if (!entry.fur) return;
    for (const m of entry.fur.meshes) {
      furRoot.remove(m);
      m.dispose();
    }
    entry.fur.material.dispose();
    entry.fur = null;
  };

  /**
   * Pelaje por capas (R4): capas = el máximo de `furShellCount` entre las lanas (con la vista previa), solo con
   * calidad alta, el material del visor, `"relief"` y el modo completo. Cada copia de cada parte tiene una
   * `InstancedMesh` con la geometría de la parte y `furShells` instancias (una por capa); el sombreador descarta las capas
   * que la lana de cada vértice no tiene. No sube atributos ni compila: cambiar aspectos solo cambia la cantidad.
   */
  const syncFur = () => {
    let n = 0;
    if (quality === "high" && variant === "fiber" && policy.mode === "full" && policy.lod === "relief") {
      for (let i = 0; i < MAX_YARNS; i++) {
        const look = override && override.yarn === i ? override.look : looks[i];
        if (look) n = Math.max(n, furShellCount(look.halo, quality));
      }
    }
    furShells = Math.min(n, FUR_SHELLS_MAX);
    for (const entry of parts.values()) {
      if (furShells === 0) {
        if (entry.fur) for (const m of entry.fur.meshes) m.visible = false;
        continue;
      }
      if (!entry.fur) entry.fur = { material: createFurMaterial(table), meshes: [], source: null };
      const fur = entry.fur;
      if (fur.source !== entry.buffers.source) {
        fur.source = entry.buffers.source;
        fur.material.userData.fur.uFurLength.value = furLengthCm(meshStitchWidthCm(entry.buffers.source));
      }
      while (fur.meshes.length > entry.meshes.length) {
        const m = fur.meshes.pop()!;
        furRoot.remove(m);
        m.dispose();
      }
      entry.meshes.forEach((part, k) => {
        let m = fur.meshes[k];
        if (!m) {
          m = new THREE.InstancedMesh(entry.buffers.geometry, fur.material, FUR_SHELLS_MAX);
          m.name = `${part.name}:pelaje`;
          m.matrixAutoUpdate = false;
          m.frustumCulled = false; // la caja de una InstancedMesh se calcula una vez; la geometría cambia con cada edición
          fur.meshes.push(m);
          furRoot.add(m);
        }
        m.geometry = entry.buffers.geometry;
        m.matrix.copy(part.matrix);
        m.matrixWorldNeedsUpdate = true;
        m.count = furShells;
        m.visible = true;
      });
    }
  };

  const clearParts = () => {
    for (const entry of parts.values()) {
      for (const m of entry.meshes) root.remove(m);
      disposeFur(entry);
      entry.buffers.dispose();
    }
    parts.clear();
    cancelPendingScenery();
    contact.hide();
  };

  // Horneado diferido (enmienda R1-15): después de una edición, la sombra se rehace cuando la geometría se asienta y
  // el hilo queda libre, nunca dentro de la edición. Una ráfaga de ediciones se junta en un solo horneado.
  const scheduleIdle = opts.scheduleIdle ?? defaultScheduleIdle;
  let cancelScenery: (() => void) | null = null;
  const cancelPendingScenery = () => {
    cancelScenery?.();
    cancelScenery = null;
  };
  const scheduleScenery = () => {
    cancelPendingScenery();
    cancelScenery = scheduleIdle(() => {
      cancelScenery = null;
      // Con el contexto perdido no se hornea: el dibujo no haría nada y el contador mentiría. Al restaurarse, la escena
      // se hornea al momento (QA R1-15).
      if (disposed || parts.size === 0 || gl.getContext()?.isContextLost?.() === true) return;
      refreshScenery();
      invalidate();
    });
  };
  /** Si hay un horneado pendiente, lo hace ya (antes de una captura). */
  const flushScenery = () => {
    if (cancelScenery && parts.size > 0) refreshScenery();
  };

  const allMeshes = (): THREE.Mesh[] => {
    const out: THREE.Mesh[] = [];
    for (const e of parts.values()) out.push(...e.meshes);
    return out;
  };

  /** Caja de las partes en coordenadas del mundo (sin la sombra ni las luces); vacía si no hay partes. */
  const worldBox = (): THREE.Box3 => {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    for (const e of parts.values()) {
      const local = e.buffers.geometry.boundingBox;
      if (!local) continue;
      for (const m of e.meshes) box.union(local.clone().applyMatrix4(m.matrixWorld));
    }
    return box;
  };

  /** Sombra de contacto y luces según la geometría actual. Solo la llama `setScene` cuando cambió la geometría. */
  const refreshScenery = () => {
    cancelPendingScenery();
    const box = worldBox();
    const layout = box.isEmpty() ? null : contactShadowLayout(box.min.toArray(), box.max.toArray());
    const meshes = allMeshes();
    const t0 = performance.now();
    contact.bake(gl, meshes, layout);
    lastContactShadowMs = performance.now() - t0;
    if (layout && meshes.length > 0) {
      counters.contactShadowBakes++;
      const sphere = box.getBoundingSphere(new THREE.Sphere());
      placeLights(sphere.center, sphere.radius);
    }
  };

  const syncLooks = () => {
    counters.lookEntriesChanged += writeLooks(table, looks, override);
    syncFur();
  };

  // Los dos programas (relief y smooth) se compilan al montar (sección 6b), con las luces reales de la escena.
  const precompile = () => {
    const probeMesh: PartMesh = {
      positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      uvs: new Float32Array([0, 0, 1, 0, 0, 1]),
      yarn: new Uint8Array(3),
      loop: new Uint8Array(3),
      seed: new Uint8Array(3),
      indices: new Uint32Array([0, 1, 2]),
      faceStitch: new Uint32Array(1),
      roundStart: new Uint32Array([0, 1]),
      ringPhase: new Float64Array(2),
      shape: null,
      vertexCount: 3,
      indexCount: 3,
      bounds: { min: [0, 0, 0], max: [1, 1, 0] },
    };
    const probe = new PartBuffers(probeMesh);
    const mesh = new THREE.Mesh(probe.geometry, fiber.relief);
    mesh.castShadow = mesh.receiveShadow = shadowMapOn;
    root.add(mesh);
    // Con calidad alta, el programa del pelaje también se compila al montar (cambiar a una lana con halo no recompila).
    // Su material de sonda vive hasta `dispose`: liberarlo soltaría el programa (three lo cuenta por material).
    if (quality === "high") furKeepAlive ??= createFurMaterial(table);
    const furProbe = furKeepAlive ? new THREE.InstancedMesh(probe.geometry, furKeepAlive, 1) : null;
    if (furProbe) root.add(furProbe);
    contact.plane.visible = true; // su programa también se compila al montar
    try {
      for (const lod of ["relief", "smooth"] as const) {
        mesh.material = fiber[lod];
        gl.compile(scene, camera);
        if (furProbe) furProbe.visible = false; // una vez alcanza
      }
      // Horneado de sonda: compila los programas de profundidad y desenfoque con el destino real.
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(mesh);
      contact.bake(gl, [mesh], contactShadowLayout(box.min.toArray(), box.max.toArray()));
    } finally {
      root.remove(mesh);
      if (furProbe) {
        root.remove(furProbe);
        furProbe.dispose();
      }
      contact.hide();
      contact.bakes = 0;
      probe.dispose();
    }
  };

  syncLooks();
  precompile();

  // Con el contexto restaurado, `three` vuelve a crear los destinos vacíos: el entorno y la sombra horneada se pierden.
  // Se rehacen una vez (no es una edición).
  const onContextRestored = () => {
    if (disposed) return;
    environmentTarget.dispose(); // destino y textura
    environmentTarget = createEnvironment(gl);
    environment = environmentTarget.texture;
    scene.environment = environment;
    environmentSettled = parts.size > 0;
    if (parts.size > 0) {
      waitForGpu(gl);
      refreshScenery();
    }
    invalidate();
  };
  gl.domElement?.addEventListener?.("webglcontextrestored", onContextRestored);

  const renderer: AmigurumiRenderer = {
    get policy() {
      return policy;
    },

    setScene(input, nextLooks) {
      counters.setSceneCalls++;
      const instances = Array.isArray(input?.instances) ? input.instances : [];
      const stitches = Number.isFinite(input?.stitchCount) ? (input.stitchCount as number) : instances.reduce((s, i) => s + meshStitches(i.mesh), 0);
      lastStitches = stitches;
      policy = viewerPolicy(stitches, requestedLod, { limitedContext: opts.limitedContext === true });
      looks = nextLooks;
      syncLooks();
      if (policy.mode === "silhouettes") {
        // Sobre SCENE_HARD_STITCH_CAP no se arma ni se sube nada (tampoco se hornea la sombra): la aplicación
        // muestra las siluetas.
        clearParts();
        applyPixelRatio(policy.maxPixelRatio);
        invalidate();
        return policy;
      }
      // Antes de la primera escena con piezas (en la carga), se espera a que la GPU termine el entorno: así ese
      // costo nunca cae sobre una edición. En `silhouettes` no se espera: no se dibuja nada (CA4-P9).
      if (!environmentSettled && instances.length > 0) {
        environmentSettled = true;
        waitForGpu(gl);
      }
      const updates = new Map<string, SceneUpdate>();
      for (const u of input.updates ?? []) updates.set(u.partId, u);
      const byPart = new Map<string, SceneInstance[]>();
      for (const inst of instances) {
        const list = byPart.get(inst.partId);
        if (list) list.push(inst);
        else byPart.set(inst.partId, [inst]);
      }
      // La sombra de contacto se hornea solo si cambió la geometría: partes nuevas, quitadas o rearmadas, copias
      // agregadas o quitadas, o matrices distintas. `recolored` y `kept` no la tocan.
      let geometryChanged = false;
      // Otra escena (partes nuevas o quitadas): la sombra se hornea ya. Una edición de piezas que ya estaban: se
      // difiere (R1-15).
      let partsChanged = false;
      for (const [partId, entry] of parts) {
        if (byPart.has(partId)) continue;
        for (const m of entry.meshes) root.remove(m);
        disposeFur(entry);
        entry.buffers.dispose();
        parts.delete(partId);
        geometryChanged = partsChanged = true;
      }
      for (const [partId, list] of byPart) {
        const mesh = list[0]!.mesh;
        let entry = parts.get(partId);
        if (!entry) {
          const buffers = new PartBuffers(mesh);
          entry = { buffers, meshes: [], fur: null };
          parts.set(partId, entry);
          geometryChanged = partsChanged = true;
          counters.partsUploaded++;
          counters.attributesMarked += buffers.lastUpload.attributes;
          counters.bytesMarked += buffers.lastUpload.bytes;
        } else if (entry.buffers.source !== mesh) {
          const st = entry.buffers.write(mesh);
          geometryChanged = true;
          counters.partsUploaded++;
          counters.attributesMarked += st.attributes;
          counters.bytesMarked += st.bytes;
          if (st.grew) {
            counters.capacityGrowths++;
            for (const m of entry.meshes) m.geometry = entry.buffers.geometry;
          }
        } else {
          const u = updates.get(partId);
          if (u?.kind === "recolored") {
            const st = entry.buffers.writeYarnRange(u.from, u.to);
            counters.partsRecolored++;
            counters.attributesMarked += st.attributes;
            counters.bytesMarked += st.bytes;
          } else if (u === undefined) {
            // Sin `updates` no se sabe si la malla se recoloreó en el lugar: se sube `yarn` entero (barato).
            const st = entry.buffers.writeYarnRange(0, mesh.vertexCount);
            counters.partsRecolored++;
            counters.attributesMarked += st.attributes;
            counters.bytesMarked += st.bytes;
          } else counters.partsKept++;
        }
        // Una malla de three por copia, todas con la misma geometría.
        while (entry.meshes.length > list.length) {
          root.remove(entry.meshes.pop()!);
          geometryChanged = true;
        }
        list.forEach((inst, k) => {
          let m = entry.meshes[k];
          if (!m) {
            m = new THREE.Mesh(entry.buffers.geometry, fiber[policy.lod]);
            m.matrixAutoUpdate = false;
            m.name = `${partId}#${inst.copy}`;
            m.castShadow = m.receiveShadow = shadowMapOn;
            entry.meshes.push(m);
            root.add(m);
            geometryChanged = true;
          }
          m.geometry = entry.buffers.geometry;
          m.userData = { partId, copy: inst.copy };
          const e = m.matrix.elements;
          if (inst.matrix.length !== 16 || inst.matrix.some((x, i) => x !== e[i])) geometryChanged = true;
          m.matrix.fromArray(inst.matrix);
          m.matrixWorldNeedsUpdate = true;
        });
      }
      if (geometryChanged) {
        if (partsChanged || !contact.plane.visible) refreshScenery();
        else scheduleScenery();
      }
      refreshHighlightRange();
      refreshMaterials();
      syncFur();
      applyPixelRatio(policy.maxPixelRatio);
      invalidate();
      return policy;
    },

    setLooks(next) {
      counters.setLooksCalls++;
      looks = next;
      syncLooks();
      invalidate();
    },

    setPreviewOverride(o) {
      counters.previewCalls++;
      override = o && Number.isInteger(o.yarn) && o.yarn >= 0 && o.yarn < MAX_YARNS ? o : null;
      syncLooks();
      invalidate();
    },

    setLod(lod) {
      requestedLod = lod;
      policy = viewerPolicy(lastStitches, requestedLod, { limitedContext: opts.limitedContext === true });
      refreshMaterials();
      syncFur();
      invalidate();
    },

    pick(ndcX, ndcY) {
      if (!Number.isFinite(ndcX) || !Number.isFinite(ndcY)) return null;
      root.updateMatrixWorld(true);
      const ray = new THREE.Raycaster();
      ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
      const targets: THREE.Mesh[] = [];
      for (const e of parts.values()) targets.push(...e.meshes);
      const hit = ray.intersectObjects(targets, false).find((h) => h.faceIndex !== undefined && h.faceIndex !== null);
      if (!hit) return null;
      const { partId, copy } = hit.object.userData as { partId: string; copy: number };
      const entry = parts.get(partId);
      if (!entry) return null;
      const stitch = entry.buffers.source.faceStitch[hit.faceIndex!];
      if (stitch === undefined) return null;
      const loc = stitchLocation(entry.buffers.source, stitch);
      if (!loc) return null;
      return { partId, copy, stitch, ...loc, point: [hit.point.x, hit.point.y, hit.point.z] };
    },

    setHighlight(target) {
      const next = target && typeof target.partId === "string" ? { ...target } : null;
      // El mismo resaltado no pide otro frame (T12): el estudio lo vuelve a fijar en cada edición y en cada
      // movimiento del cursor. `setScene` recalcula el rango si cambió la malla.
      if (next?.partId === highlight?.partId && next?.copy === highlight?.copy && next?.roundIndex === highlight?.roundIndex) return;
      highlight = next;
      refreshHighlightRange();
      refreshMaterials();
      invalidate();
    },

    bounds() {
      if (parts.size === 0) return null;
      const box = worldBox(); // solo las partes: ni la sombra de contacto ni las luces
      if (box.isEmpty()) return null;
      const s = box.getBoundingSphere(new THREE.Sphere());
      return { center: [s.center.x, s.center.y, s.center.z], radius: s.radius };
    },

    async snapshot({ width, height, footer }) {
      flushScenery(); // la captura lleva la sombra de la geometría actual
      gl.render(scene, camera);
      const src = gl.domElement;
      const out = document.createElement("canvas");
      out.width = Math.max(1, Math.round(width));
      out.height = Math.max(1, Math.round(height));
      const ctx = out.getContext("2d");
      if (!ctx) throw new Error("Sin contexto 2D para la captura.");
      const footerPx = footer ? Math.max(14, Math.round(out.height * 0.06)) : 0;
      const availH = out.height - footerPx * 1.6;
      const scale = Math.min(out.width / src.width, availH / src.height);
      const w = src.width * scale;
      const h = src.height * scale;
      ctx.fillStyle = opts.background ?? "#F3EFE9";
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(src, (out.width - w) / 2, (availH - h) / 2, w, h); // mismo turno que el render
      if (footer) {
        ctx.fillStyle = "#3A332D";
        ctx.font = `${footerPx}px system-ui, sans-serif`;
        ctx.textBaseline = "bottom";
        ctx.fillText(footer, footerPx * 0.5, out.height - footerPx * 0.3, out.width - footerPx);
      }
      return new Promise<Blob>((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error("No se pudo crear la captura."))), "image/png"));
    },

    setMaterialVariant(v) {
      variant = v;
      if (base && v === "base") {
        const hex = looks[0]?.hex ?? "#8C8C8C";
        base.relief.color.set(hex);
        base.smooth.color.set(hex);
      }
      refreshMaterials();
      syncFur();
      invalidate();
    },

    stats() {
      const programs = gl.info.programs ?? [];
      let vertices = 0;
      let meshes = 0;
      for (const e of parts.values()) {
        vertices += e.buffers.source.vertexCount * e.meshes.length;
        meshes += e.meshes.length;
      }
      return {
        ...counters,
        programs: programs.length,
        programNames: programs.map((p) => p.name),
        parts: parts.size,
        meshes,
        stitches: policy.mode === "silhouettes" ? 0 : lastStitches,
        vertices,
        lod: policy.lod,
        mode: policy.mode,
        variant,
        calls: gl.info.render.calls,
        triangles: gl.info.render.triangles,
        geometries: gl.info.memory.geometries,
        textures: gl.info.memory.textures,
        environment: scene.environment === environment,
        contactShadow: contact.plane.visible,
        stitchFieldMs,
        lastContactShadowMs,
        contactShadowPending: cancelScenery !== null,
        quality,
        furShells,
        furMeshes: [...parts.values()].reduce((k, e) => k + (e.fur ? e.fur.meshes.filter((m) => m.visible).length : 0), 0),
      };
    },

    resetStats() {
      for (const k of Object.keys(counters) as (keyof typeof counters)[]) counters[k] = 0;
    },

    renderNow(sync = true) {
      const t = performance.now();
      gl.render(scene, camera);
      if (sync) {
        const ctx = gl.getContext();
        ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, new Uint8Array(4)); // espera a la GPU
      }
      return performance.now() - t;
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      gl.domElement?.removeEventListener?.("webglcontextrestored", onContextRestored);
      cancelPendingScenery();
      clearParts();
      scene.remove(root, scenery, furRoot);
      scene.background = previousBackground;
      scene.environment = previousEnvironment;
      scene.environmentIntensity = previousEnvironmentIntensity;
      environmentTarget.dispose(); // destino y textura (liberar solo la textura dejaba vivo el framebuffer)
      contact.dispose();
      for (const m of [fiber.relief, fiber.smooth, highlighted.relief, highlighted.smooth, base?.relief, base?.smooth, sheen?.relief, sheen?.smooth, furKeepAlive]) m?.dispose();
      normalMap.dispose();
      fieldMap.dispose();
      key.dispose();
      fill.dispose();
      if (shadowMapOn) Object.assign(gl.shadowMap, previousShadowMap);
      gl.toneMapping = previousToneMapping;
    },
  };
  return renderer;
}
