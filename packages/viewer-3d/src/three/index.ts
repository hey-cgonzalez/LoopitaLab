/**
 * `@loopitalab/viewer-3d/three`: backend `three` del visor amigurumi (ADR 0010, secciones 5, 6, 6b y 6c).
 * `three` es dependencia par (con `RoomEnvironment` y los sombreadores de desenfoque de sus `addons`). Sin React: el
 * componente r3f vive en `apps/web`.
 */
export {
  CONTACT_SHADOW_BLUR_TEXELS,
  CONTACT_SHADOW_FLOOR_OFFSET,
  CONTACT_SHADOW_IDLE_TIMEOUT_MS,
  CONTACT_SHADOW_SETTLE_MS,
  CONTACT_SHADOW_OPACITY,
  CONTACT_SHADOW_REACH,
  CONTACT_SHADOW_RESOLUTION,
  CONTACT_SHADOW_SPREAD,
  DEGRADED_PIXEL_RATIO,
  ENVIRONMENT_BLUR_SIGMA,
  ENVIRONMENT_INTENSITY,
  ENVIRONMENT_SIZE,
  FIBER_DEFINITION_RELIEF,
  FIBER_HALO_FRESNEL_POWER,
  FIBER_HALO_RIM,
  FIBER_HALO_SOFTEN,
  FIBER_SHEEN_ROUGHNESS,
  FIBER_SHEEN_SPECULAR,
  FILL_LIGHT_DIRECTION,
  FILL_LIGHT_INTENSITY,
  HIGHLIGHT_EMISSIVE,
  KEY_LIGHT_DIRECTION,
  KEY_LIGHT_INTENSITY,
  LOD_STITCH_BUDGET,
  LOOP_EDGE_SHADE,
  LOOP_EDGE_WIDTH,
  MAX_YARNS,
  PROGRAM_CACHE_KEYS,
  RECOMMENDED_SCENE_STITCHES,
  RELIEF_NORMAL_SCALE,
  RESERVE_GROWTH,
  ROUGHNESS_BASE,
  SCENE_HARD_STITCH_CAP,
  SCENERY_PROGRAM_NAMES,
  SHADOW_MAP_ENABLED,
  SHADOW_MAP_SIZE,
  STITCH_NORMAL_MAP_SIZE,
  TONE_MAPPING,
} from "./constants.ts";
export { ContactShadow } from "./contact-shadow.ts";
export { createBaseMaterial, createFiberMaterial, createYarnTable, writeLooks, type FiberMaterial, type FiberUniforms, type YarnTable } from "./material.ts";
export { createStitchNormalMap, normalsFromHeights, stitchHeightField } from "./normal-map.ts";
export { PartBuffers, type UploadStats } from "./part-buffers.ts";
export { contactShadowLayout, grownCapacity, meshStitches, stitchLocation, vertexRangeOfStitches, viewerMode, viewerPolicy, type ContactShadowLayout, type ViewerMode, type ViewerPolicy } from "./policy.ts";
export {
  createThreeRenderer,
  type AmigurumiRenderer,
  type HighlightTarget,
  type MaterialVariant,
  type PickResult,
  type RendererScene,
  type RendererStats,
  type ThreeRendererOptions,
} from "./renderer.ts";
