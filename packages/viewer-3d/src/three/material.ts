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
 * - **R4**: las texturas son un atlas (punto, guardas y el campo propio del borde; `stitchAtlasLayout`) con
 *   `repeat.y`, igual en los dos materiales. Solo en el extendido, y por la presencia de fibra: brillo anisotrópico a lo
 *   largo de la hebra (canales B y A del campo, por `brillo`) y destellos de lurex (por `metallic`, cuarto valor de la
 *   tabla). La variante `"sheen"` (`MeshPhysicalMaterial` con `sheen` en lugar del borde de Fresnel) es solo para el A/B.
 *   El pelaje por capas (calidad alta) tiene su propio material (`createFurMaterial`).
 */
import * as THREE from "three";
import type { Lod, SurfaceLook } from "../types.ts";
import {
  CAVITY_OCCLUSION_INTENSITY,
  FIBER_HALO_BASE_LIGHTEN,
  FIBER_HALO_CAVITY_FILL,
  FIBER_HIGHLIGHTS_ENABLED,
  SPARKLE_FADE_FAR,
  SPARKLE_FADE_NEAR,
  FIBER_STRAND_EXPONENT,
  FIBER_STRAND_SPECULAR,
  FUR_LENGTH_STITCHES,
  FUR_MIN_HALO,
  FUR_SHELLS_MAX,
  FUR_SHELLS_MIN,
  FUR_STRAND_RADIUS,
  FUR_STRANDS_PER_STITCH,
  FUR_TIP_LIGHTEN,
  PB_ASPECT_H_OVER_W,
  PHYSICAL_SHEEN_HALO,
  PHYSICAL_SHEEN_ROUGHNESS,
  SPARKLE_CELLS_U,
  SPARKLE_CELLS_V,
  SPARKLE_DENSITY,
  SPARKLE_INTENSITY,
  SPARKLE_RADIUS,
  SPARKLE_SHARPNESS,
  SPARKLE_TILT,
  STITCH_NORMAL_MAP_SIZE,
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
import { RIM_UV_GUARD } from "../rim.ts";
import { CELL_V_GLSL, SPARKLE_GLSL } from "./sparkle.ts";
import { STITCH_FIELD_MAX_H, stitchAtlasLayout } from "./stitch-field.ts";

/** Gris medio para las entradas de la tabla sin lana (mismo valor que `SILHOUETTE_FALLBACK_HEX`). */
const EMPTY_HEX = "#8C8C8C";

export interface YarnTable {
  color: { value: Float32Array };
  look: { value: Float32Array };
}

/** Valores por lana en `look`: halo, brillo, definición y metalizado (R4). */
export const LOOK_STRIDE = 4;

export function createYarnTable(): YarnTable {
  return { color: { value: new Float32Array(MAX_YARNS * 3) }, look: { value: new Float32Array(MAX_YARNS * LOOK_STRIDE) } };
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
    const next = [tmp.r, tmp.g, tmp.b, clamp01(look?.halo ?? 0), clamp01(look?.sheen ?? 0), clamp01(look?.definition ?? 0), clamp01(look?.metallic ?? 0)];
    const k = i * 3;
    const q = i * LOOK_STRIDE;
    if (
      c[k] !== Math.fround(next[0]!) ||
      c[k + 1] !== Math.fround(next[1]!) ||
      c[k + 2] !== Math.fround(next[2]!) ||
      l[q] !== Math.fround(next[3]!) ||
      l[q + 1] !== Math.fround(next[4]!) ||
      l[q + 2] !== Math.fround(next[5]!) ||
      l[q + 3] !== Math.fround(next[6]!)
    )
      changed++;
    c[k] = next[0]!;
    c[k + 1] = next[1]!;
    c[k + 2] = next[2]!;
    l[q] = next[3]!;
    l[q + 1] = next[4]!;
    l[q + 2] = next[5]!;
    l[q + 3] = next[6]!;
  }
  return changed;
}

const f = (x: number): string => x.toFixed(4);

/**
 * Profundidad del parallax en anchos de punto: (cresta más alta − fondo) × d / ancho, por `PARALLAX_DEPTH_SCALE`.
 * La textura guarda la altura normalizada de fondo (0) a cresta (1).
 */
export const PARALLAX_DEPTH = PARALLAX_DEPTH_SCALE * (STITCH_FIELD_MAX_H - PB_FLOOR_H) * PB_YARN_TO_STITCH_RATIO;

/** `repeat.y` del atlas a `STITCH_NORMAL_MAP_SIZE` (R4): v de la malla → v de la textura. */
export const ATLAS_V_SCALE = (() => {
  const L = stitchAtlasLayout(STITCH_NORMAL_MAP_SIZE);
  return L.size / L.rows;
})();

/** Variante del material extendido: el de siempre (borde de Fresnel para el halo) o el físico con `sheen` (A/B de R4). */
export type FiberMode = "standard" | "sheen";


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
#define FIBER_ATLAS_V_SCALE ${ATLAS_V_SCALE.toFixed(6)}
#define FIBER_RIM_V ${f(1 + RIM_UV_GUARD / 2)}
#define FIBER_STRAND_SPECULAR ${f(FIBER_STRAND_SPECULAR)}
#define FIBER_STRAND_EXPONENT ${f(FIBER_STRAND_EXPONENT)}
#define SPARKLE_CELLS_U ${Math.max(1, Math.floor(SPARKLE_CELLS_U))}
#define SPARKLE_CELLS_V ${Math.max(1, Math.floor(SPARKLE_CELLS_V))}
#define SPARKLE_DENSITY ${f(SPARKLE_DENSITY)}
#define SPARKLE_RADIUS ${f(SPARKLE_RADIUS)}
#define SPARKLE_TILT ${f(SPARKLE_TILT)}
#define SPARKLE_SHARPNESS ${f(SPARKLE_SHARPNESS)}
#define SPARKLE_INTENSITY ${f(SPARKLE_INTENSITY)}
#define SPARKLE_CELL_ASPECT ${f((PB_ASPECT_H_OVER_W * SPARKLE_CELLS_U) / SPARKLE_CELLS_V)}
#define PHYSICAL_SHEEN_HALO ${f(PHYSICAL_SHEEN_HALO)}
#define SPARKLE_FADE_NEAR ${f(SPARKLE_FADE_NEAR)}
#define SPARKLE_FADE_FAR ${f(SPARKLE_FADE_FAR)}
#define FIBER_HALO_CAVITY_FILL ${f(FIBER_HALO_CAVITY_FILL)}
#define FIBER_HALO_BASE_LIGHTEN ${f(FIBER_HALO_BASE_LIGHTEN)}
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
  // Las uv son las del atlas (R4: v × FIBER_ATLAS_V_SCALE); la cota de la proporción y del corrimiento se aplican en
  // las del punto, como antes del atlas. En el borde (v > 1) no hay parallax: su campo no tiene guarda.
  vec2 fiberP = vec2(dot(fiberV, tbn[0]) / fiberTl, dot(fiberV, tbn[1]) / fiberBl * clamp(fiberBl / fiberTl, 0.25 * FIBER_ATLAS_V_SCALE, 4.0 * FIBER_ATLAS_V_SCALE)) / fiberVz * PARALLAX_DEPTH;
  vec2 fiberPr = vec2(fiberP.x, fiberP.y / FIBER_ATLAS_V_SCALE);
  fiberP *= min(1.0, PARALLAX_MAX_OFFSET / max(length(fiberPr), 1e-6)) * (1.0 - step(FIBER_RIM_V, vStitchV));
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

/**
 * Brillo a lo largo de la hebra y destellos (R4), después de sumar las luces directas: solo en `"relief"` (hace falta el
 * marco `tbn` y el campo), solo con la presencia de fibra, y solo si la lana tiene brillo o metalizado (rama por
 * primitiva: `vYarnLook` es `flat`). Lee la dirección de la hebra de los canales B y A del campo (ángulo doble), la lleva
 * al plano de la superficie con el marco de las derivadas y suma un lóbulo de Kajiya y Kay con la luz principal. Los
 * destellos usan el hash de `sparkle.ts` con la semilla del punto y la celda. Con WebGL por software las ramas se
 * ejecutan enmascaradas (se paga el bloque aunque la lana no lo use): por eso solo la luz principal, el medio ángulo en
 * vez de `atan`, `cos` y `sin`, y 4 hashes por chispa (README, "Material y halo").
 */
const STRAND_CHUNK = `#if defined( USE_AOMAP ) && defined( USE_NORMALMAP_TANGENTSPACE ) && NUM_DIR_LIGHTS > 0
{
  vec2 fiberGx = dFdx(vAoMapUv);
  vec2 fiberGy = dFdy(vAoMapUv);
  // En el borde, la v va en altos de punto (fiberCellV): las celdas tienen la misma forma que en el punto.
  vec2 fiberCell = vec2(fract(vStitchU) * float(SPARKLE_CELLS_U), fiberCellV(vStitchV) * float(SPARKLE_CELLS_V));
  float fiberAa = max(fwidth(fiberCell.x), 1e-4);
  // Las chispas se apagan con la distancia: cuando una celda mide menos de unos 2 px no se promedian como brillo.
  float fiberNear = 1.0 - smoothstep(SPARKLE_FADE_NEAR, SPARKLE_FADE_FAR, fiberAa);
  // El brillo de la hebra usa el brillo sin la parte metalizada: el lurex brilla en puntos (destellos).
  float fiberStrandK = FIBER_STRAND_SPECULAR * max(0.0, vYarnLook.y - vYarnLook.w) * vFiberPresence;
  float fiberSparkleD = min(1.0, vYarnLook.w * SPARKLE_DENSITY) * vFiberPresence * step(0.0001, fiberNear);
  if (fiberStrandK > 0.0 || fiberSparkleD > 0.0) {
    // Solo la luz principal (la primera direccional): el relleno llega de atrás y su brillo de hebra casi no se ve.
    vec3 fiberL = directionalLights[0].direction;
    vec3 fiberH = normalize(fiberL + normalize(vViewPosition));
    vec3 fiberTt = normalize(tbn[0]);
    vec3 fiberBt = normalize(tbn[1]);
    vec3 fiberAdd = vec3(0.0);
    // Dirección de la hebra y su peso (canales B y A del campo, ángulo doble por peso): lo usan las dos ramas.
    vec2 fiberDd = textureGrad(aoMap, vAoMapUv + fiberUvOffset, fiberGx, fiberGy).ba * 2.0 - 1.0;
    float fiberW = min(1.0, length(fiberDd));
    if (fiberStrandK > 0.0) {
      // Ángulo doble (cos 2θ, sin 2θ) · peso → eje (cos θ, sin θ) por el medio ángulo, sin atan ni cos/sin.
      float fiberC2 = fiberDd.x / max(fiberW, 1e-4);
      vec2 fiberCs = vec2(sqrt(max(0.0, 0.5 + 0.5 * fiberC2)), (fiberDd.y < 0.0 ? -1.0 : 1.0) * sqrt(max(0.0, 0.5 - 0.5 * fiberC2)));
      vec3 fiberAxis = fiberTt * fiberCs.x + fiberBt * fiberCs.y;
      fiberAxis = normalize(fiberAxis - normal * dot(normal, fiberAxis) + 1e-6);
      float fiberT = dot(fiberAxis, fiberH);
      fiberAdd += fiberStrandK * fiberW * pow(max(0.0, 1.0 - fiberT * fiberT), 0.5 * FIBER_STRAND_EXPONENT) * saturate(dot(normal, fiberL));
    }
    if (fiberSparkleD > 0.0) {
      ivec2 fiberIc = ivec2(min(floor(fiberCell), vec2(float(SPARKLE_CELLS_U - 1), float(SPARKLE_CELLS_V - 1))));
      float fiberAct;
      vec4 fiberSp = fiberSparkle(uint(floor((vSeed + 1.0) * 127.5 + 0.5)), fiberIc.x, fiberIc.y, fiberSparkleD, fiberAct);
      vec2 fiberDc = vec2(fiberCell.x - float(fiberIc.x) - fiberSp.x, (fiberCell.y - float(fiberIc.y) - fiberSp.y) * SPARKLE_CELL_ASPECT);
      // Solo sobre la hebra (no en el fondo entre hebras) y solo de cerca.
      float fiberFall = fiberAct * fiberW * fiberNear * (1.0 - smoothstep(SPARKLE_RADIUS - fiberAa, SPARKLE_RADIUS + fiberAa, length(fiberDc)));
      vec3 fiberNf = normalize(normal + fiberTt * fiberSp.z + fiberBt * fiberSp.w);
      fiberAdd += fiberFall * pow(saturate(dot(fiberNf, fiberH)), SPARKLE_SHARPNESS) * SPARKLE_INTENSITY * saturate(dot(fiberNf, fiberL));
    }
    reflectedLight.directSpecular += directionalLights[0].color * fiberAdd;
  }
}
#endif`;

/** Uniformes propios de un material (el resaltado); la tabla es compartida. */
export interface FiberUniforms {
  /** x, y: rango de vértices `[from, to)` resaltado (por `gl_VertexID`); z: 1 encendido, 0 apagado. */
  uHighlight: { value: THREE.Vector3 };
}

function patchShader(shader: THREE.WebGLProgramParametersWithUniforms, table: YarnTable, own: FiberUniforms, lod: Lod, mode: FiberMode = "standard"): void {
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
uniform vec4 uYarnLook[${MAX_YARNS}];
uniform vec3 uHighlight;
flat varying vec3 vYarnColor;
flat varying vec4 vYarnLook;
flat varying float vLoop;
flat varying float vHighlight;
flat varying float vSeed;
flat varying float vFiberPresence;
varying float vStitchV;
varying float vStitchU;`,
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
vStitchU = uv.x;
vSeed = seed / 127.5 - 1.0;
vFiberPresence = smoothstep(0.0, ${f(FIBER_PRESENCE_RAMP)}, max(max(vYarnLook.x, vYarnLook.y), max(vYarnLook.z, vYarnLook.w)));`,
    );
  const normalMaps = THREE.ShaderChunk.normal_fragment_maps
    .replace("mapN.xy *= normalScale;", "mapN.xy *= normalScale * fiberRelief;")
    .replaceAll("vNormalMapUv", "(vNormalMapUv + fiberUvOffset)");
  // La pelusa llena la cavidad: la intensidad baja con el halo (con halo 0 multiplica por 1 exacto: "neutro = base").
  const aoMap = THREE.ShaderChunk.aomap_fragment
    .replaceAll("vAoMapUv", "(vAoMapUv + fiberUvOffset)")
    .replace("* aoMapIntensity + 1.0", "* (aoMapIntensity * (1.0 - FIBER_HALO_CAVITY_FILL * vYarnLook.x)) + 1.0");
  // En "smooth" no hay mapa de normales: la definición y el suavizado del halo no tienen dónde actuar (sección 6b).
  const loopEdge =
    lod === "relief"
      ? `float loopEdge = vLoop > 0.5 ? (1.0 - smoothstep(0.0, LOOP_EDGE_WIDTH, vStitchV)) : 0.0;
diffuseColor.rgb *= 1.0 - LOOP_EDGE_SHADE * loopEdge;`
      : "";
  // Halo: borde de Fresnel en el material de siempre; en la variante física, el `sheen` de three (A/B de R4).
  const halo =
    mode === "sheen"
      ? ""
      : `float fiberFresnel = pow(1.0 - saturate(abs(dot(normal, normalize(vViewPosition)))), FIBER_HALO_FRESNEL_POWER);
diffuseColor.rgb += FIBER_HALO_RIM * vYarnLook.x * fiberFresnel * (vec3(1.0) - diffuseColor.rgb);`;
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
${FIBER_DEFINES}
${SPARKLE_GLSL}
${CELL_V_GLSL}
flat varying vec3 vYarnColor;
flat varying vec4 vYarnLook;
flat varying float vLoop;
flat varying float vHighlight;
flat varying float vSeed;
flat varying float vFiberPresence;
varying float vStitchV;
varying float vStitchU;`,
    )
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
diffuseColor.rgb *= vYarnColor;
diffuseColor.rgb *= 1.0 + STITCH_SEED_TONE * vSeed * vFiberPresence;
// Halo de frente: la pelusa aclara y desatura el color sin depender del ángulo (con halo 0 suma 0).
diffuseColor.rgb += FIBER_HALO_BASE_LIGHTEN * vYarnLook.x * (vec3(1.0) - diffuseColor.rgb);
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
${halo}`,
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
reflectedLight.directSpecular *= 1.0 + FIBER_SHEEN_SPECULAR * vYarnLook.y;
${lod === "relief" && FIBER_HIGHLIGHTS_ENABLED ? STRAND_CHUNK : ""}`,
    );
  if (mode === "sheen")
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_physical_fragment>",
      `#include <lights_physical_fragment>
#ifdef USE_SHEEN
material.sheenColor = PHYSICAL_SHEEN_HALO * vYarnLook.x * mix(diffuseColor.rgb, vec3(1.0), 0.5);
#endif`,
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
  userData: { lod: Lod; fiber: FiberUniforms; mode?: FiberMode };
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

/** Claves de programa de la variante física con `sheen` (solo A/B; se compilan al elegirla, no al montar). */
export const SHEEN_PROGRAM_CACHE_KEYS = Object.freeze({ relief: "loopita-sheen-relief", smooth: "loopita-sheen-smooth" } as const);

/**
 * Variante física del material extendido (A/B de R4): `MeshPhysicalMaterial` con `sheen` (velvet de Charlie) cuyo color
 * escala con el halo de cada lana, **en lugar** del borde de Fresnel. Todo lo demás es igual al extendido. Con halo 0 el
 * `sheen` vale 0.
 */
export function createSheenMaterial(table: YarnTable, lod: Lod, normalMap: THREE.Texture, fieldMap: THREE.Texture | null = null): FiberMaterial {
  const m = new THREE.MeshPhysicalMaterial({ ...baseParameters(lod, normalMap, fieldMap), sheen: 1, sheenColor: 0xffffff, sheenRoughness: PHYSICAL_SHEEN_ROUGHNESS }) as unknown as FiberMaterial;
  const own: FiberUniforms = { uHighlight: { value: new THREE.Vector3(0, 0, 0) } };
  m.userData = { lod, fiber: own, mode: "sheen" };
  m.onBeforeCompile = (shader) => patchShader(shader, table, own, lod, "sheen");
  m.customProgramCacheKey = () => SHEEN_PROGRAM_CACHE_KEYS[lod];
  m.name = SHEEN_PROGRAM_CACHE_KEYS[lod];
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

// ---------------------------------------------------------------- Pelaje por capas (R4, calidad alta)

/** Clave del programa del pelaje (uno solo: lo comparten todas las partes, que cambian solo uniformes). */
export const FUR_PROGRAM_CACHE_KEY = "loopita-fur";

/** Uniformes propios del pelaje de una parte: largo del pelo en cm (de su ancho de punto). */
export interface FurUniforms {
  uFurLength: { value: number };
}

export interface FurMaterial extends THREE.MeshStandardMaterial {
  userData: { fur: FurUniforms };
}

const FUR_DEFINES = `
#define FUR_MIN_HALO ${f(FUR_MIN_HALO)}
#define FUR_SHELLS_MIN ${f(FUR_SHELLS_MIN)}
#define FUR_SHELLS_MAX ${f(FUR_SHELLS_MAX)}
`;

/**
 * Capas de pelaje de una lana en el sombreador: la misma regla que `furShellCount` de `policy.ts` con calidad alta
 * (0 bajo `FUR_MIN_HALO`; de `FUR_SHELLS_MIN` a `FUR_SHELLS_MAX`, redondeado).
 */
const FUR_COUNT_GLSL = `float furShellCount(float halo) {
  if (halo < FUR_MIN_HALO) return 0.0;
  float t = FUR_MIN_HALO < 1.0 ? (min(halo, 1.0) - FUR_MIN_HALO) / (1.0 - FUR_MIN_HALO) : 1.0;
  return floor(FUR_SHELLS_MIN + (FUR_SHELLS_MAX - FUR_SHELLS_MIN) * t + 0.5);
}`;

function patchFur(shader: THREE.WebGLProgramParametersWithUniforms, table: YarnTable, own: FurUniforms): void {
  shader.uniforms.uYarnColor = table.color;
  shader.uniforms.uYarnLook = table.look;
  shader.uniforms.uFurLength = own.uFurLength;
  shader.vertexShader = shader.vertexShader
    .replace(
      "#include <common>",
      `#include <common>
${FUR_DEFINES}
${FUR_COUNT_GLSL}
attribute float yarn;
attribute float seed;
uniform vec3 uYarnColor[${MAX_YARNS}];
uniform vec4 uYarnLook[${MAX_YARNS}];
uniform float uFurLength;
flat varying vec3 vYarnColor;
flat varying float vFurT;
flat varying float vSeed;
varying vec2 vFurUv;`,
    )
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
int yarnIndex = clamp(int(yarn + 0.5), 0, ${MAX_YARNS - 1});
vYarnColor = uYarnColor[yarnIndex];
float furCount = furShellCount(uYarnLook[yarnIndex].x);
float furLayer = float(gl_InstanceID) + 1.0;
vFurT = furLayer / max(furCount, 1.0);
vSeed = seed;
vFurUv = uv;
transformed += objectNormal * uFurLength * vFurT;`,
    )
    .replace(
      "#include <project_vertex>",
      `#include <project_vertex>
// Capa que esta lana no tiene (halo bajo o menos capas que el máximo de la escena): fuera del recorte, sin dibujar.
if (furLayer > furCount) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>
#define SPARKLE_TILT 0.0
${SPARKLE_GLSL}
${CELL_V_GLSL}
flat varying vec3 vYarnColor;
flat varying float vFurT;
flat varying float vSeed;
varying vec2 vFurUv;`,
    )
    .replace(
      "#include <color_fragment>",
      `#include <color_fragment>
{
  // Pelos: una celda por pelo (${FUR_STRANDS_PER_STITCH} por punto a lo ancho), con centro, grosor e inclinación
  // deterministas (semilla del punto y celda). Se afinan hacia afuera; lo que no es pelo no se dibuja.
  vec2 furG = vec2(fract(vFurUv.x) * ${f(FUR_STRANDS_PER_STITCH)}, fiberCellV(vFurUv.y) * ${f(FUR_STRANDS_PER_STITCH * PB_ASPECT_H_OVER_W)});
  ivec2 furC = ivec2(floor(furG));
  uint furH0 = fiberHash((uint(vSeed) << 20u) | (uint(furC.y & 1023) << 10u) | uint(furC.x & 1023));
  uint furH1 = fiberHash(furH0);
  uint furH2 = fiberHash(furH1);
  uint furH3 = fiberHash(furH2);
  vec2 furLean = (vec2(fiberUnit(furH2), fiberUnit(furH3)) - 0.5) * 0.8 * vFurT;
  vec2 furCtr = vec2(0.25 + 0.5 * fiberUnit(furH0), 0.25 + 0.5 * fiberUnit(furH1)) + furLean;
  float furR = ${f(FUR_STRAND_RADIUS)} * (1.0 - 0.8 * vFurT) * (0.6 + 0.8 * fiberUnit(furH3));
  if (length(fract(furG) - furCtr) > furR) discard;
  diffuseColor.rgb = vYarnColor * mix(1.0, 1.0 + ${f(FUR_TIP_LIGHTEN)} * 2.0, vFurT);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), ${f(FUR_TIP_LIGHTEN)} * vFurT * 0.5);
}`,
    );
}

/**
 * Material del pelaje de una parte (R4): `MeshStandardMaterial` mate, con la tabla por lana compartida y el largo del pelo
 * propio (`uFurLength`, cm). Lo dibuja una `InstancedMesh` con la geometría de la parte: cada instancia es una capa
 * (`gl_InstanceID`), desplazada por la normal. Todas las partes comparten el programa (`FUR_PROGRAM_CACHE_KEY`).
 */
export function createFurMaterial(table: YarnTable, lengthCm = 0): FurMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, side: THREE.DoubleSide }) as FurMaterial;
  const own: FurUniforms = { uFurLength: { value: Number.isFinite(lengthCm) && lengthCm > 0 ? lengthCm : 0 } };
  m.userData = { fur: own };
  m.onBeforeCompile = (shader) => patchFur(shader, table, own);
  m.customProgramCacheKey = () => FUR_PROGRAM_CACHE_KEY;
  m.name = FUR_PROGRAM_CACHE_KEY;
  return m;
}

/** Largo del pelo (cm) para un ancho de punto (cm). */
export const furLengthCm = (stitchWidthCm: number): number => (Number.isFinite(stitchWidthCm) && stitchWidthCm > 0 ? stitchWidthCm * FUR_LENGTH_STITCHES : 0);
