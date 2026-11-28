/**
 * Material del visor (ADR 0010, sección 6b; enmienda V-2): `MeshStandardMaterial` extendido con
 * `onBeforeCompile`, que conserva las luces y el espacio de color de `three`.
 *
 * - **Tabla por lana en uniformes**: `uYarnColor[32]` (color lineal) y `uYarnLook[32]` (halo, brillo,
 *   definición). El atributo `yarn` la indexa en el sombreador de **vértices**; el color y el aspecto pasan al
 *   de fragmentos con *varyings* `flat` (el color de un punto no se mezcla con el del vecino). Sin textura de datos.
 * - Las constantes de fibra son `#define` fijos: cambiar aspectos solo cambia uniformes, nunca el programa.
 * - **Dos programas** en total (`relief` con mapa de normales y `smooth` sin él), con `customProgramCacheKey`
 *   explícito. Los materiales resaltados usan la misma clave y los mismos parámetros: comparten el programa y
 *   solo cambian sus uniformes (`uHighlight`).
 * - **Aspecto neutro = material base**: con halo, brillo y definición en 0, sin hebra suelta y sin resaltado,
 *   cada término suma 0 o multiplica por 1 (prueba de captura en el E2E).
 * - **R3**: la cavidad del campo de alturas entra como `aoMap` (solo luz del entorno, difusa y su reflejo; no la directa) **en los dos materiales**, el
 *   extendido y el base. La variación por punto (atributo `seed`: tono, rugosidad y fase del relieve) y el parallax
 *   (solo `"relief"`) escalan con la presencia de fibra, `smoothstep(0, FIBER_PRESENCE_RAMP, max(halo, brillo,
 *   definición))`: con el aspecto neutro valen 0, así que "neutro = base" se mantiene sin redefinir.
 */
import * as THREE from "three";
import type { Lod, SurfaceLook } from "../types.ts";
import {
  CAVITY_OCCLUSION_INTENSITY,
  FIBER_DEFINITION_RELIEF,
  FIBER_PRESENCE_RAMP,
  FIBER_HALO_FRESNEL_POWER,
  FIBER_HALO_RIM,
  FIBER_HALO_SOFTEN,
  FIBER_SHEEN_ROUGHNESS,
  FIBER_SHEEN_SPECULAR,
  HIGHLIGHT_EMISSIVE,
  LOOP_EDGE_SHADE,
  LOOP_EDGE_WIDTH,
  MAX_YARNS,
  PARALLAX_DEPTH_SCALE,
  PARALLAX_ENABLED,
  PARALLAX_MAX_OFFSET,
  PARALLAX_STEPS,
  PB_FLOOR_H,
  PB_YARN_TO_STITCH_RATIO,
  PROGRAM_CACHE_KEYS,
  RELIEF_NORMAL_SCALE,
  ROUGHNESS_BASE,
  STITCH_SEED_PHASE,
  STITCH_SEED_ROUGHNESS,
  STITCH_SEED_TONE,
} from "./constants.ts";
import { STITCH_FIELD_MAX_H } from "./stitch-field.ts";

/** Gris medio para las entradas de la tabla sin lana (mismo valor que `SILHOUETTE_FALLBACK_HEX`). */
const EMPTY_HEX = "#8C8C8C";

export interface YarnTable {
  color: { value: Float32Array };
  look: { value: Float32Array };
}

export function createYarnTable(): YarnTable {
  return { color: { value: new Float32Array(MAX_YARNS * 3) }, look: { value: new Float32Array(MAX_YARNS * 3) } };
}

const clamp01 = (x: number): number => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);
const tmp = new THREE.Color();

/**
 * Escribe la tabla: solo uniformes (ni atributos ni programa). `override` reemplaza una entrada (vista previa al
 * pasar el cursor). Devuelve cuántas entradas cambiaron, para el contador del modo de medición.
 */
export function writeLooks(table: YarnTable, looks: readonly SurfaceLook[], override: { yarn: number; look: SurfaceLook } | null = null): number {
  const c = table.color.value;
  const l = table.look.value;
  let changed = 0;
  for (let i = 0; i < MAX_YARNS; i++) {
    const look = override && override.yarn === i ? override.look : looks[i];
    const hex = typeof look?.hex === "string" && /^#[0-9a-fA-F]{6}$/.test(look.hex) ? look.hex : EMPTY_HEX;
    tmp.set(hex); // sRGB → lineal (ColorManagement activo), igual que `color` de MeshStandardMaterial
    const next = [tmp.r, tmp.g, tmp.b, clamp01(look?.halo ?? 0), clamp01(look?.sheen ?? 0), clamp01(look?.definition ?? 0)];
    const k = i * 3;
    if (c[k] !== Math.fround(next[0]!) || c[k + 1] !== Math.fround(next[1]!) || c[k + 2] !== Math.fround(next[2]!) || l[k] !== Math.fround(next[3]!) || l[k + 1] !== Math.fround(next[4]!) || l[k + 2] !== Math.fround(next[5]!)) changed++;
    c[k] = next[0]!;
    c[k + 1] = next[1]!;
    c[k + 2] = next[2]!;
    l[k] = next[3]!;
    l[k + 1] = next[4]!;
    l[k + 2] = next[5]!;
  }
  return changed;
}

const f = (x: number): string => x.toFixed(4);

/**
 * Profundidad del parallax en anchos de punto: (cresta más alta − fondo) × d / ancho, por `PARALLAX_DEPTH_SCALE`.
 * La textura guarda la altura normalizada de fondo (0) a cresta (1).
 */
export const PARALLAX_DEPTH = PARALLAX_DEPTH_SCALE * (STITCH_FIELD_MAX_H - PB_FLOOR_H) * PB_YARN_TO_STITCH_RATIO;


const FIBER_DEFINES = `
#define FIBER_SHEEN_ROUGHNESS ${f(FIBER_SHEEN_ROUGHNESS)}
#define FIBER_SHEEN_SPECULAR ${f(FIBER_SHEEN_SPECULAR)}
#define FIBER_HALO_RIM ${f(FIBER_HALO_RIM)}
#define FIBER_HALO_SOFTEN ${f(FIBER_HALO_SOFTEN)}
#define FIBER_DEFINITION_RELIEF ${f(FIBER_DEFINITION_RELIEF)}
#define FIBER_HALO_FRESNEL_POWER ${f(FIBER_HALO_FRESNEL_POWER)}
#define LOOP_EDGE_SHADE ${f(LOOP_EDGE_SHADE)}
#define LOOP_EDGE_WIDTH ${f(LOOP_EDGE_WIDTH)}
#define HIGHLIGHT_EMISSIVE vec3(${HIGHLIGHT_EMISSIVE.map(f).join(", ")})
#define STITCH_SEED_TONE ${f(STITCH_SEED_TONE)}
#define STITCH_SEED_ROUGHNESS ${f(STITCH_SEED_ROUGHNESS)}
#define STITCH_SEED_PHASE ${f(STITCH_SEED_PHASE)}
#define PARALLAX_ENABLED ${PARALLAX_ENABLED ? 1 : 0}
#define PARALLAX_STEPS ${Math.max(1, Math.floor(PARALLAX_STEPS))}
#define PARALLAX_DEPTH ${f(PARALLAX_DEPTH)}
#define PARALLAX_MAX_OFFSET ${f(PARALLAX_MAX_OFFSET)}
`;

/**
 * Corrimiento de las uv del relieve en `"relief"` (R3): fase por punto (`seed`) y parallax con oclusión de pocos pasos,
 * sobre la altura del canal G del campo (`aoMap`). Se calcula después de `normal_fragment_begin` (usa `tbn`, el marco
 * de las derivadas de `three`, y la normal ya volteada en la cara de atrás). Todo el corrimiento se multiplica por la
 * presencia de fibra: con el aspecto neutro es 0 y las uv son exactamente las de `three`.
 */
const PARALLAX_CHUNK = `vec2 fiberUvOffset = vec2(0.0);
#if defined( USE_AOMAP ) && defined( USE_NORMALMAP_TANGENTSPACE )
{
  vec2 fiberUv0 = vNormalMapUv + vec2(STITCH_SEED_PHASE * vSeed, 0.0);
  vec2 fiberUvP = fiberUv0;
#if PARALLAX_ENABLED
  vec3 fiberV = normalize(vViewPosition);
  float fiberTl = max(length(tbn[0]), 1e-6);
  float fiberBl = max(length(tbn[1]), 1e-6);
  float fiberVz = max(dot(fiberV, normal), 0.2);
  // Δu = (V·û)/Vn × profundidad; Δv lleva además ancho/alto del punto, que es |∇v|/|∇u| = |B|/|T|.
  vec2 fiberP = vec2(dot(fiberV, tbn[0]) / fiberTl, dot(fiberV, tbn[1]) / fiberBl * clamp(fiberBl / fiberTl, 0.25, 4.0)) / fiberVz * PARALLAX_DEPTH;
  fiberP *= min(1.0, PARALLAX_MAX_OFFSET / max(length(fiberP), 1e-6));
  vec2 fiberDx = dFdx(fiberUv0);
  vec2 fiberDy = dFdy(fiberUv0);
  float fiberStep = 1.0 / float(PARALLAX_STEPS);
  vec2 fiberPa = fiberUv0;
  float fiberDa = 0.0;
  float fiberSa = 1.0 - textureGrad(aoMap, fiberUv0, fiberDx, fiberDy).g;
  float fiberHit = step(fiberSa, 0.0);
  for (int i = 1; i <= PARALLAX_STEPS; i++) {
    float fiberDb = float(i) * fiberStep;
    vec2 fiberPb = fiberUv0 - fiberP * fiberDb;
    float fiberSb = 1.0 - textureGrad(aoMap, fiberPb, fiberDx, fiberDy).g;
    float fiberC = (1.0 - fiberHit) * step(fiberSb, fiberDb);
    float fiberA = fiberSa - fiberDa;
    float fiberB = fiberDb - fiberSb;
    float fiberT = clamp(fiberA / max(fiberA + fiberB, 1e-4), 0.0, 1.0);
    fiberUvP = mix(fiberUvP, mix(fiberPa, fiberPb, fiberT), fiberC);
    fiberHit = max(fiberHit, fiberC);
    fiberPa = fiberPb;
    fiberDa = fiberDb;
    fiberSa = fiberSb;
  }
  fiberUvP = mix(fiberUv0 - fiberP, fiberUvP, fiberHit);
#endif
  fiberUvOffset = vFiberPresence * (fiberUvP - vNormalMapUv);
}
#endif`;

/** Uniformes propios de un material (el resaltado); la tabla es compartida. */
export interface FiberUniforms {
  /** x, y: rango de vértices `[from, to)` resaltado (por `gl_VertexID`); z: 1 encendido, 0 apagado. */
  uHighlight: { value: THREE.Vector3 };
}

function patchShader(shader: THREE.WebGLProgramParametersWithUniforms, table: YarnTable, own: FiberUniforms, lod: Lod): void {
  shader.uniforms.uYarnColor = table.color;
  shader.uniforms.uYarnLook = table.look;
  shader.uniforms.uHighlight = own.uHighlight;
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      `#include <common>
attribute float yarn;
attribute float loop;
attribute float seed;
uniform vec3 uYarnColor[${MAX_YARNS}];
uniform vec3 uYarnLook[${MAX_YARNS}];
uniform vec3 uHighlight;
flat varying vec3 vYarnColor;
flat varying vec3 vYarnLook;
flat varying float vLoop;
flat varying float vHighlight;
flat varying float vSeed;
flat varying float vFiberPresence;
varying float vStitchV;`,
    )
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
int yarnIndex = clamp(int(yarn + 0.5), 0, ${MAX_YARNS - 1});
vYarnColor = uYarnColor[yarnIndex];
vYarnLook = uYarnLook[yarnIndex];
vLoop = loop;
float vertexId = float(gl_VertexID);
vHighlight = (vertexId >= uHighlight.x && vertexId < uHighlight.y) ? uHighlight.z : 0.0;
vStitchV = uv.y;
vSeed = seed / 127.5 - 1.0;
vFiberPresence = smoothstep(0.0, ${f(FIBER_PRESENCE_RAMP)}, max(vYarnLook.x, max(vYarnLook.y, vYarnLook.z)));`,
    );
  const normalMaps = THREE.ShaderChunk.normal_fragment_maps
    .replace("mapN.xy *= normalScale;", "mapN.xy *= normalScale * fiberRelief;")
    .replaceAll("vNormalMapUv", "(vNormalMapUv + fiberUvOffset)");
  const aoMap = THREE.ShaderChunk.aomap_fragment.replaceAll("vAoMapUv", "(vAoMapUv + fiberUvOffset)");
  // En "smooth" no hay mapa de normales: la definición y el suavizado del halo no tienen dónde actuar (sección 6b).
  const loopEdge =
    lod === "relief"
      ? `float loopEdge = vLoop > 0.5 ? (1.0 - smoothstep(0.0, LOOP_EDGE_WIDTH, vStitchV)) : 0.0;
diffuseColor.rgb *= 1.0 - LOOP_EDGE_SHADE * loopEdge;`
      : "";
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
${FIBER_DEFINES}
flat varying vec3 vYarnColor;
flat varying vec3 vYarnLook;
flat varying float vLoop;
flat varying float vHighlight;
flat varying float vSeed;
flat varying float vFiberPresence;
varying float vStitchV;`,
    )
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
diffuseColor.rgb *= vYarnColor;
diffuseColor.rgb *= 1.0 + STITCH_SEED_TONE * vSeed * vFiberPresence;
${loopEdge}`,
    )
    .replace(
      "#include <roughnessmap_fragment>",
      `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor - FIBER_SHEEN_ROUGHNESS * vYarnLook.y + STITCH_SEED_ROUGHNESS * vSeed * vFiberPresence, 0.05, 1.0);`,
    )
    .replace(
      "#include <normal_fragment_maps>",
      `float fiberRelief = (1.0 - FIBER_HALO_SOFTEN * vYarnLook.x) * (1.0 + FIBER_DEFINITION_RELIEF * vYarnLook.z);
${PARALLAX_CHUNK}
${normalMaps}
float fiberFresnel = pow(1.0 - saturate(abs(dot(normal, normalize(vViewPosition)))), FIBER_HALO_FRESNEL_POWER);
diffuseColor.rgb += FIBER_HALO_RIM * vYarnLook.x * fiberFresnel * (vec3(1.0) - diffuseColor.rgb);`,
    )
    .replace("#include <aomap_fragment>", aoMap)
    .replace(
      "#include <emissivemap_fragment>",
      `#include <emissivemap_fragment>
totalEmissiveRadiance += HIGHLIGHT_EMISSIVE * vHighlight;`,
    )
    .replace(
      "#include <lights_fragment_end>",
      `#include <lights_fragment_end>
reflectedLight.directSpecular *= 1.0 + FIBER_SHEEN_SPECULAR * vYarnLook.y;`,
    );
}

/**
 * Parámetros comunes del material base y del extendido (los mismos: es lo que hace valer "neutro = base"). En
 * `"relief"`, el mapa de normales y, si hay campo (R3), la cavidad como `aoMap`.
 */
function baseParameters(lod: Lod, normalMap: THREE.Texture, fieldMap: THREE.Texture | null): THREE.MeshStandardMaterialParameters {
  return {
    color: 0xffffff,
    roughness: ROUGHNESS_BASE,
    metalness: 0,
    side: THREE.DoubleSide, // la última vuelta queda abierta: se ve el interior
    ...(lod === "relief" ? { normalMap, normalScale: new THREE.Vector2(RELIEF_NORMAL_SCALE, RELIEF_NORMAL_SCALE) } : {}),
    ...(lod === "relief" && fieldMap ? { aoMap: fieldMap, aoMapIntensity: CAVITY_OCCLUSION_INTENSITY } : {}),
  };
}

export interface FiberMaterial extends THREE.MeshStandardMaterial {
  userData: { lod: Lod; fiber: FiberUniforms };
}

/**
 * Material extendido de un nivel de detalle. Todos los de un mismo nivel comparten el programa. `fieldMap` es el campo
 * del punto (R3: cavidad y altura); sin él no hay cavidad ni parallax.
 */
export function createFiberMaterial(table: YarnTable, lod: Lod, normalMap: THREE.Texture, fieldMap: THREE.Texture | null = null): FiberMaterial {
  const m = new THREE.MeshStandardMaterial(baseParameters(lod, normalMap, fieldMap)) as FiberMaterial;
  const own: FiberUniforms = { uHighlight: { value: new THREE.Vector3(0, 0, 0) } };
  m.userData = { lod, fiber: own };
  m.onBeforeCompile = (shader) => patchShader(shader, table, own, lod);
  m.customProgramCacheKey = () => PROGRAM_CACHE_KEYS[lod];
  m.name = PROGRAM_CACHE_KEYS[lod];
  return m;
}

/**
 * `MeshStandardMaterial` **sin extender**, con un solo color: solo para el A/B del costo de la extensión (R4-19)
 * y la prueba "neutro = base". No lee la tabla por lana ni el atributo `yarn`.
 */
export function createBaseMaterial(lod: Lod, normalMap: THREE.Texture, hex: string, fieldMap: THREE.Texture | null = null): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ ...baseParameters(lod, normalMap, fieldMap), color: new THREE.Color(hex) });
  m.name = `loopita-base-${lod}`;
  return m;
}
